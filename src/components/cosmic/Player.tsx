"use client";

import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { Html, useKeyboardControls } from "@react-three/drei";
import { CapsuleCollider, RigidBody, useRapier, type RapierRigidBody } from "@react-three/rapier";
import * as THREE from "three";
import CharacterModel, { type Motion } from "./CharacterModel";
import { getLayout, zoneAt, type Zone } from "./typography";
import type { Steer } from "./PointerInput";

export type Mode = "SEATED" | "EXPLORE" | "HANGING" | "CLIMBING";

const WALK = 4.2;
const RUN = 7.5;
const JUMP = { earth: 8.5, cosmic: 5.2 };
const HALF_HEIGHT = 0.4;
const RADIUS = 0.35;
const FEET = HALF_HEIGHT + RADIUS; // capsule centre → sole
const EDGE_PROBE = 0.5; // how far ahead of the feet we look for a drop
const RESPAWN_DEPTH = 12; // fully faded at this depth below the grid, then back to the seat
// Movement axes match the diagonal camera: W walks away from it, D walks screen-right.
const FORWARD = new THREE.Vector3(-1, 0, -1).normalize();
const RIGHT = new THREE.Vector3(1, 0, -1).normalize();

/** Ledge grab tuning. */
const LEDGE = {
  hangBelow: 0.32, // capsule centre sits this far under the ledge top (hands on the top, body down the face)
  hangOut: 0.22, // and this far out from the edge
  voidDepth: 40, // grab only where nothing is below the ledge within this depth: the base's outer edge over the void
  climbTime: 0.5,
  maxHang: 6, // let go on its own after this many seconds
  cooldown: 0.7, // no re-grab right after letting go
};

/** Wall climbing on the letters: walk into a letter's wall and keep pushing to climb it. */
const CLIMB = {
  speed: 1.7, // metres per second up the wall
  reach: 0.22, // how far past the capsule we look for a wall
  offset: RADIUS + 0.04, // capsule centre's distance from the wall while climbing
  minWall: 0.9, // only walls at least this tall above the feet (anything lower is a step)
  cling: 3, // seconds of holding still on the wall before slipping off
  cooldown: 0.45, // no re-grab right after leaving a wall
};
/**
 * Edge balance: walking up to the base's outer edge over the void stops at the brink instead of stepping straight
 * off. Only there: letter edges and the step between tiers keep the ordinary walk / jump / fall / hang flow.
 */
const BALANCE = {
  probe: 0.5, // look this far ahead of the capsule centre for the drop (toes about 0.15 from the edge)
  hold: 0.7, // seconds of pushing outward before the character steps off
  linger: 1.4, // seconds of teetering with no input before it settles into a normal stand
  cooldown: 0.6, // after stepping off, don't catch the same edge again
};
const JUMP_GAP = 0.2; // seconds between jumps: one clean hop per press, never a chain from the same contact

const damp = (k: number, dt: number) => 1 - Math.exp(-k * dt);
const smooth = (t: number, a: number, b: number) => THREE.MathUtils.smoothstep(t, a, b);

type Hang = {
  edge: THREE.Vector3; // point on the ledge edge, at top height
  out: THREE.Vector3; // horizontal direction away from the ledge
  time: number;
  armed: boolean; // keys held while walking off don't count: climb / let go need a fresh press
  climb: number; // -1 hanging, 0…1 climbing up
  from: THREE.Vector3;
};

type Props = {
  cosmic: boolean;
  resetKey: number; // bumping this returns the character to its seat
  focus: MutableRefObject<THREE.Vector3>; // written every frame for the camera rig
  steer: MutableRefObject<Steer>; // hold-and-drag walking
  onZone: (zone: Zone) => void;
  onMode: (mode: Mode) => void;
  onFall: () => void;
  lamp: boolean; // headlamp on (night mode)
};

export default function Player({ cosmic, resetKey, focus, steer, onZone, onMode, onFall, lamp }: Props) {
  const body = useRef<RapierRigidBody>(null);
  const visual = useRef<THREE.Group>(null);
  const [, getKeys] = useKeyboardControls();
  const { world, rapier } = useRapier();
  const seat = useMemo(() => getLayout().seat, []);
  const ray = useMemo(() => new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }), [rapier]);
  const side = useMemo(() => new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }), [rapier]);
  const climb = useRef<{ n: THREE.Vector3; time: number } | null>(null);
  const climbCooldown = useRef(0);
  const dir = useMemo(() => new THREE.Vector3(), []);
  const jumpHeld = useRef(false);
  const zone = useRef<Zone | null>(null);
  const mode = useRef<Mode>("SEATED");
  const [hint, setHint] = useState<Mode | null>(null);
  const hang = useRef<Hang | null>(null);
  const lastGround = useRef({ valid: false, x: 0, z: 0, top: 0 });
  const grabCooldown = useRef(0);
  // edge balance: `out` points over the drop; `push` = seconds spent pushing that way, `idle` = seconds without input
  const balance = useRef<{ out: THREE.Vector3; push: number; idle: number } | null>(null);
  const balanceCooldown = useRef(0);
  const motion = useRef<Motion>({
    speed: 0,
    runSpeed: RUN,
    grounded: false,
    vy: 0,
    cosmic,
    jumpAge: 9,
    landAge: 9,
    landImpact: 0,
    idleTime: 0,
    atEdge: false,
    hang: false,
    climbing: false,
    climbPhase: 0,
    balance: false,
    vanish: 0,
  });

  const setMode = (next: Mode) => {
    if (mode.current === next) return;
    onMode((mode.current = next));
    setHint(next === "HANGING" || next === "CLIMBING" ? next : null);
  };

  /** Downward ray from (x, y, z); distance to the first surface below, or null. */
  const probe = (x: number, y: number, z: number, length: number) => {
    ray.origin.x = x;
    ray.origin.y = y;
    ray.origin.z = z;
    const hit = world.castRay(ray, length, true, undefined, undefined, undefined, body.current ?? undefined);
    return hit ? hit.timeOfImpact : null;
  };
  const hasTop = (x: number, z: number, top: number) => probe(x, top + 0.3, z, 0.6) !== null;
  /** Is the surface under (x, y, z) one of the letters (rather than the base)? */
  const onLetter = (x: number, y: number, z: number) => {
    ray.origin.x = x;
    ray.origin.y = y;
    ray.origin.z = z;
    const hit = world.castRay(ray, FEET + 0.1, true, undefined, undefined, undefined, body.current ?? undefined);
    return !!(hit && (hit.collider.parent()?.userData as { letter?: boolean } | undefined)?.letter);
  };
  /** Highest surface under (x, z) within 6 m above y: the top of a wall we're climbing. */
  const topAbove = (x: number, z: number, y: number) => {
    const d = probe(x, y + 6, z, 7);
    return d === null ? null : y + 6 - d;
  };
  /** Horizontal ray toward (dx, dz): a climbable letter (one standing against a wall) within `length`, or null. */
  const letterWall = (x: number, y: number, z: number, dx: number, dz: number, length: number) => {
    side.origin.x = x;
    side.origin.y = y;
    side.origin.z = z;
    side.dir.x = dx;
    side.dir.y = 0;
    side.dir.z = dz;
    const hit = world.castRayAndGetNormal(side, length, true, undefined, undefined, undefined, body.current ?? undefined);
    // letters lying on the floor are stepped or jumped onto, never climbed
    if (!hit || !(hit.collider.parent()?.userData as { climbable?: boolean } | undefined)?.climbable) return null;
    return { toi: hit.timeOfImpact, nx: hit.normal.x, ny: hit.normal.y, nz: hit.normal.z };
  };

  /** Bisect between a point on the ledge and a point past it to find the edge. */
  const findEdge = (inX: number, inZ: number, outX: number, outZ: number, top: number) => {
    for (let i = 0; i < 10; i++) {
      const mx = (inX + outX) / 2;
      const mz = (inZ + outZ) / 2;
      if (hasTop(mx, mz, top)) [inX, inZ] = [mx, mz];
      else [outX, outZ] = [mx, mz];
    }
    return new THREE.Vector3((inX + outX) / 2, top, (inZ + outZ) / 2);
  };

  const release = (b: RapierRigidBody) => {
    b.setBodyType(rapier.RigidBodyType.Dynamic, true);
    hang.current = null;
    motion.current.hang = false;
  };

  const endClimb = (b: RapierRigidBody) => {
    b.setBodyType(rapier.RigidBodyType.Dynamic, true);
    climb.current = null;
    motion.current.climbing = false;
    climbCooldown.current = CLIMB.cooldown;
    setMode("EXPLORE");
  };

  /** Back to the seated intro: position, velocity, pose and timers all cleared. */
  const respawn = (b: RapierRigidBody) => {
    if (hang.current) release(b);
    if (climb.current) {
      b.setBodyType(rapier.RigidBodyType.Dynamic, true);
      climb.current = null;
      motion.current.climbing = false;
    }
    const [x, y, z] = seat.position;
    b.setTranslation({ x, y, z }, true);
    b.setLinvel({ x: 0, y: 0, z: 0 }, true);
    if (visual.current) visual.current.rotation.y = seat.yaw;
    lastGround.current.valid = false;
    grabCooldown.current = 0;
    balance.current = null;
    jumpHeld.current = false;
    Object.assign(motion.current, { speed: 0, vy: 0, jumpAge: 9, landAge: 9, idleTime: 0 });
    mode.current = "EXPLORE"; // force the notification below
    setMode("SEATED");
  };

  // seated intro, and every reset (R / button) after it
  useEffect(() => {
    if (body.current) respawn(body.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey, seat]);

  // Entering cosmic gravity lifts the character off the ground a little (not while seated or hanging).
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) return void (firstRender.current = false);
    const b = body.current;
    if (!b || !cosmic || mode.current !== "EXPLORE") return;
    const v = b.linvel();
    b.setLinvel({ x: v.x, y: Math.max(v.y, 2.6), z: v.z }, true);
  }, [cosmic]);

  useFrame((_, delta) => {
    const b = body.current;
    if (!b) return;
    const dt = Math.min(delta, 0.05);
    const { forward, back, left, right, run, jump } = getKeys();
    const s = steer.current;
    const p = b.translation();
    const m = motion.current;
    const jumpPressed = jump && !jumpHeld.current;
    jumpHeld.current = jump;
    grabCooldown.current -= dt;
    climbCooldown.current -= dt;

    focus.current.set(p.x, p.y, p.z);
    const zn = zoneAt(p.x, p.y, p.z);
    if (zn !== zone.current) onZone((zone.current = zn));

    // input direction on the ground (unit length, or zero)
    dir.set(0, 0, 0);
    if (forward) dir.add(FORWARD);
    if (back) dir.sub(FORWARD);
    if (right) dir.add(RIGHT);
    if (left) dir.sub(RIGHT);
    if (dir.lengthSq() === 0 && s.active) dir.set(s.x, 0, s.z); // hold-and-drag when no keys are down
    const moving = dir.lengthSq() > 0;
    if (moving) dir.normalize();

    // ── climbing a letter wall: kinematic, moved up the face while the input pushes into it ──
    const c = climb.current;
    if (c) {
      const toward = moving ? -(dir.x * c.n.x + dir.z * c.n.z) : 0;
      if (jumpPressed) {
        // kick off the wall
        endClimb(b);
        b.setLinvel({ x: c.n.x * 3.5, y: cosmic ? JUMP.cosmic * 0.7 : JUMP.earth * 0.7, z: c.n.z * 3.5 }, true);
        m.jumpAge = 0;
        return;
      }
      if (toward < -0.5) {
        endClimb(b);
        b.setLinvel({ x: c.n.x * 1.5, y: 0, z: c.n.z * 1.5 }, true);
        return;
      }
      const hit = letterWall(p.x, p.y, p.z, -c.n.x, -c.n.z, CLIMB.offset + 0.3);
      if (!hit) {
        endClimb(b); // ran out of wall sideways
        return;
      }
      const wx = p.x - c.n.x * hit.toi;
      const wz = p.z - c.n.z * hit.toi;
      if (Math.abs(hit.ny) < 0.35) c.n.set(hit.nx, 0, hit.nz).normalize();
      const up = toward > 0.3;
      c.time = up ? 0 : c.time + dt;
      if (c.time > CLIMB.cling) {
        endClimb(b);
        return;
      }
      const y = p.y + (up ? CLIMB.speed * dt : 0);
      if (up) m.climbPhase += CLIMB.speed * dt;
      const top = topAbove(wx - c.n.x * 0.15, wz - c.n.z * 0.15, p.y);
      if (top !== null && top - y < LEDGE.hangBelow + 0.05) {
        // hands reach the top: pull up and over, the same move as climbing out of a ledge hang
        climb.current = null;
        m.climbing = false;
        hang.current = { edge: new THREE.Vector3(wx, top, wz), out: c.n.clone(), time: 0, armed: true, climb: 0, from: new THREE.Vector3(p.x, p.y, p.z) };
      } else b.setNextKinematicTranslation({ x: wx + c.n.x * CLIMB.offset, y, z: wz + c.n.z * CLIMB.offset });
      Object.assign(m, { speed: 0, grounded: true, vy: 0, idleTime: 0, atEdge: false, balance: false, cosmic });
      return;
    }

    // ── hanging from a ledge: gravity is paused (kinematic body) until we climb or let go ──
    const h = hang.current;
    if (h) {
      h.time += dt;
      const top = h.edge.y;
      if (!h.armed && !forward && !back && !jump) h.armed = true;
      if (h.climb < 0) {
        if (h.armed && (forward || jumpPressed)) {
          h.climb = 0;
          h.from.set(p.x, p.y, p.z);
        } else if ((h.armed && back) || h.time > LEDGE.maxHang) {
          // let go: step fully clear of the face (the hanging capsule overlaps it) and fall
          const clear = RADIUS - LEDGE.hangOut + 0.08;
          release(b);
          b.setTranslation({ x: p.x + h.out.x * clear, y: p.y, z: p.z + h.out.z * clear }, true);
          b.setLinvel({ x: 0, y: -1, z: 0 }, true);
          grabCooldown.current = LEDGE.cooldown;
          setMode("EXPLORE");
        }
      } else if (h.climb >= 0) {
        // climb: pull up first, then step onto the top
        h.climb = Math.min(h.climb + dt / LEDGE.climbTime, 1);
        const up = smooth(h.climb, 0, 0.6);
        const over = smooth(h.climb, 0.35, 1);
        const target = {
          x: THREE.MathUtils.lerp(h.from.x, h.edge.x - h.out.x * 0.5, over),
          y: THREE.MathUtils.lerp(h.from.y, top + FEET + 0.05, up),
          z: THREE.MathUtils.lerp(h.from.z, h.edge.z - h.out.z * 0.5, over),
        };
        if (h.climb < 1) b.setNextKinematicTranslation(target);
        else {
          // place directly: a kinematic target set this frame would be dropped by the switch back to dynamic
          release(b);
          b.setTranslation(target, true);
          b.setLinvel({ x: 0, y: 0, z: 0 }, true);
          grabCooldown.current = 0.3;
          setMode("EXPLORE");
        }
      }
      if (hang.current) {
        m.hang = h.climb < 0.5;
        Object.assign(m, { speed: 0, grounded: true, vy: 0, idleTime: 0, atEdge: false, balance: false, cosmic });
      }
      return;
    }

    const grounded = probe(p.x, p.y, p.z, FEET + 0.1) !== null;
    if (grounded) lastGround.current = { valid: true, x: p.x, z: p.z, top: p.y - FEET };


    // any move or jump stands the character up from the seat
    if (mode.current === "SEATED" && (moving || jump)) setMode("EXPLORE");
    const seated = mode.current === "SEATED";

    // ── edge balance: walk up to a drop and stop on the brink; steer inward to walk on, keep pushing to step off ──
    balanceCooldown.current -= dt;
    if (!grounded || seated) balance.current = null;
    else if (!balance.current && moving && balanceCooldown.current <= 0) {
      const ax = p.x + dir.x * BALANCE.probe;
      const az = p.z + dir.z * BALANCE.probe;
      // standing on the base, and past the toes there's nothing at all below: a real cliff into the void
      const cliff = probe(ax, p.y, az, FEET + 0.5) === null && probe(ax, p.y - FEET - 0.05, az, LEDGE.voidDepth) === null;
      if (cliff && !onLetter(p.x, p.y, p.z)) balance.current = { out: dir.clone(), push: 0, idle: 0 };
    }
    const bal = balance.current;
    if (bal) {
      const along = moving ? dir.x * bal.out.x + dir.z * bal.out.z : 0;
      if (moving && along < 0.3) balance.current = null; // steered back inward (or along the edge): balance regained
      else if (moving) {
        bal.push += dt;
        bal.idle = 0;
        if (bal.push > BALANCE.hold) {
          // kept leaning out past the limit: let the step happen (ledge grab or fall takes over)
          balance.current = null;
          balanceCooldown.current = BALANCE.cooldown;
        }
      } else if ((bal.idle += dt) > BALANCE.linger) balance.current = null;
    }
    m.balance = balance.current !== null;

    const v = b.linvel();
    if (balance.current) {
      // pinned at the brink: no velocity over the edge
      const o = balance.current.out;
      const over = Math.max(v.x * o.x + v.z * o.z, 0);
      v.x -= o.x * over;
      v.z -= o.z * over;
    }
    const k = damp(grounded ? 14 : 4, dt); // less steering in the air
    let vy = v.y;
    const jumped = !seated && jumpPressed && grounded && m.jumpAge > JUMP_GAP;
    if (jumped) vy = cosmic ? JUMP.cosmic : JUMP.earth;
    if (seated) b.setLinvel({ x: 0, y: Math.min(v.y, 0), z: 0 }, true);
    else {
      const target = moving ? (run ? RUN : WALK) : 0;
      let tx = dir.x * target;
      let tz = dir.z * target;
      if (balance.current) {
        const o = balance.current.out;
        const over = Math.max(tx * o.x + tz * o.z, 0);
        tx -= o.x * over;
        tz -= o.z * over;
      }
      b.setLinvel({ x: v.x + (tx - v.x) * k, y: vy, z: v.z + (tz - v.z) * k }, true);
    }

    // ── pushing into a letter's wall starts a climb ──
    if (!seated && moving && climbCooldown.current <= 0 && visual.current) {
      const hit = letterWall(p.x, p.y, p.z, dir.x, dir.z, RADIUS + CLIMB.reach);
      if (hit && Math.abs(hit.ny) < 0.35 && -(dir.x * hit.nx + dir.z * hit.nz) > 0.6) {
        const n = new THREE.Vector3(hit.nx, 0, hit.nz).normalize();
        const wx = p.x + dir.x * hit.toi;
        const wz = p.z + dir.z * hit.toi;
        const top = topAbove(wx - n.x * 0.15, wz - n.z * 0.15, p.y);
        if (top === null || top - (p.y - FEET) > CLIMB.minWall) {
          b.setBodyType(rapier.RigidBodyType.KinematicPositionBased, true);
          b.setLinvel({ x: 0, y: 0, z: 0 }, true);
          climb.current = { n, time: 0 };
          visual.current.rotation.y = Math.atan2(-n.x, -n.z); // face the wall
          lastGround.current.valid = false;
          m.climbing = true;
          setMode("CLIMBING");
          return;
        }
      }
    }

    // ── ledge grab: falling just past an edge we stood on, or past one right in front of us ──
    if (!seated && !grounded && v.y < -0.5 && grabCooldown.current <= 0 && visual.current) {
      const feet = p.y - FEET;
      const lg = lastGround.current;
      let ledge: { top: number; inX: number; inZ: number } | null = null;
      if (lg.valid && feet < lg.top - 0.1 && feet > lg.top - 1.3 && Math.hypot(p.x - lg.x, p.z - lg.z) < 1.6 && !hasTop(p.x, p.z, lg.top)) {
        ledge = { top: lg.top, inX: lg.x, inZ: lg.z };
      } else {
        const yaw = visual.current.rotation.y;
        const ax = p.x + Math.sin(yaw) * 0.6;
        const az = p.z + Math.cos(yaw) * 0.6;
        const d = probe(ax, feet + 1.4, az, 0.9);
        const top = d === null ? 0 : feet + 1.4 - d;
        if (d !== null && top - feet > 0.7 && !hasTop(p.x, p.z, top)) ledge = { top, inX: ax, inZ: az };
      }
      // only worth grabbing over a real drop: measured from the ledge top, so the check doesn't shrink as we fall
      // only at the base's outer edge: nothing below the ledge but the void (letter gaps and inner steps have base under them)
      if (ledge && probe(p.x, ledge.top - 0.05, p.z, LEDGE.voidDepth) === null) {
        const edge = findEdge(ledge.inX, ledge.inZ, p.x, p.z, ledge.top);
        const out = new THREE.Vector3(p.x - edge.x, 0, p.z - edge.z);
        if (out.lengthSq() < 1e-6) out.set(Math.sin(visual.current.rotation.y), 0, Math.cos(visual.current.rotation.y));
        out.normalize();
        b.setBodyType(rapier.RigidBodyType.KinematicPositionBased, true);
        b.setTranslation({ x: edge.x + out.x * LEDGE.hangOut, y: ledge.top - LEDGE.hangBelow, z: edge.z + out.z * LEDGE.hangOut }, true);
        visual.current.rotation.y = Math.atan2(-out.x, -out.z); // face the wall
        hang.current = { edge, out, time: 0, armed: false, climb: -1, from: new THREE.Vector3() };
        lastGround.current.valid = false;
        m.hang = true;
        setMode("HANGING");
        return;
      }
    }

    // animation bookkeeping (reads physics, never writes it)
    const speed = Math.hypot(v.x, v.z);
    m.jumpAge += dt;
    m.landAge += dt;
    if (jumped) m.jumpAge = 0;
    if (grounded && !m.grounded && m.vy < -3) {
      m.landAge = 0;
      m.landImpact = -m.vy;
    }
    Object.assign(m, { speed, grounded, vy: v.y, cosmic });

    if (moving && visual.current) {
      const target = Math.atan2(dir.x, dir.z);
      const cur = visual.current.rotation.y;
      const diff = Math.atan2(Math.sin(target - cur), Math.cos(target - cur));
      visual.current.rotation.y = cur + diff * damp(12, dt);
    }

    if (seated) {
      // hold the settled sit pose
      m.idleTime = 99;
      m.atEdge = true;
    } else {
      // standing still: is there a drop just in front of the feet? (drives the sit-on-the-edge idle)
      const still = grounded && !moving && speed < 0.3;
      m.idleTime = still ? m.idleTime + dt : 0;
      if (still && visual.current) {
        const yaw = visual.current.rotation.y;
        m.atEdge = probe(p.x + Math.sin(yaw) * EDGE_PROBE, p.y, p.z + Math.cos(yaw) * EDGE_PROBE, FEET + 0.5) === null;
      } else m.atEdge = false;
    }

    // falling through the grid: shrink and fade out, then reappear seated on the letter
    if (p.y < 0) m.vanish = Math.min(-p.y / RESPAWN_DEPTH, 1);
    else m.vanish = THREE.MathUtils.damp(m.vanish, 0, 6, dt);
    if (p.y < -RESPAWN_DEPTH) {
      respawn(b);
      m.vanish = 1; // fades back in over the next frames
      onFall();
    }

  });

  return (
    <RigidBody
      ref={body}
      colliders={false}
      position={seat.position}
      enabledRotations={[false, false, false]}
      canSleep={false}
      ccd
    >
      <CapsuleCollider args={[HALF_HEIGHT, RADIUS]} friction={0} />
      {/* model's origin is at its feet; the collider's is at its center */}
      <group ref={visual} position={[0, -FEET, 0]}>
        <CharacterModel motion={motion} lamp={lamp} />
      </group>
      {hint && (
        <Html position={[0, -1.1, 0]} center zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
          <p className="whitespace-nowrap border-b border-[color:var(--ink)] pb-1 font-[family-name:var(--font-geist-mono)] text-[11px] uppercase tracking-[0.18em] text-[color:var(--ink)]">
            {hint === "HANGING" ? (
              <>
                W / Space <span className="text-[color:var(--ink-sub)]">Climb</span> · S <span className="text-[color:var(--ink-sub)]">Let go</span>
              </>
            ) : (
              <>
                Hold W <span className="text-[color:var(--ink-sub)]">Climb</span> · Space <span className="text-[color:var(--ink-sub)]">Jump off</span> · S{" "}
                <span className="text-[color:var(--ink-sub)]">Let go</span>
              </>
            )}
          </p>
        </Html>
      )}
    </RigidBody>
  );
}
