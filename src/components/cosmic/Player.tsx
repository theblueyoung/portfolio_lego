"use client";

import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { Html, useKeyboardControls } from "@react-three/drei";
import { CapsuleCollider, RigidBody, useRapier, type RapierRigidBody } from "@react-three/rapier";
import * as THREE from "three";
import CharacterModel, { type Motion } from "./CharacterModel";
import { getLayout, zoneAt, type Zone } from "./typography";
import type { Steer } from "./PointerInput";

export type Mode = "SEATED" | "EXPLORE" | "HANGING";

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
};

export default function Player({ cosmic, resetKey, focus, steer, onZone, onMode, onFall }: Props) {
  const body = useRef<RapierRigidBody>(null);
  const visual = useRef<THREE.Group>(null);
  const [, getKeys] = useKeyboardControls();
  const { world, rapier } = useRapier();
  const seat = useMemo(() => getLayout().seat, []);
  const ray = useMemo(() => new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }), [rapier]);
  const dir = useMemo(() => new THREE.Vector3(), []);
  const jumpHeld = useRef(false);
  const zone = useRef<Zone | null>(null);
  const mode = useRef<Mode>("SEATED");
  const [hangHint, setHangHint] = useState(false);
  const hang = useRef<Hang | null>(null);
  const lastGround = useRef({ valid: false, x: 0, z: 0, top: 0 });
  const grabCooldown = useRef(0);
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
    vanish: 0,
  });

  const setMode = (next: Mode) => {
    if (mode.current === next) return;
    onMode((mode.current = next));
    setHangHint(next === "HANGING");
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

  /** Back to the seated intro: position, velocity, pose and timers all cleared. */
  const respawn = (b: RapierRigidBody) => {
    if (hang.current) release(b);
    const [x, y, z] = seat.position;
    b.setTranslation({ x, y, z }, true);
    b.setLinvel({ x: 0, y: 0, z: 0 }, true);
    if (visual.current) visual.current.rotation.y = seat.yaw;
    lastGround.current.valid = false;
    grabCooldown.current = 0;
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

    focus.current.set(p.x, p.y, p.z);
    const zn = zoneAt(p.x, p.y, p.z);
    if (zn !== zone.current) onZone((zone.current = zn));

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
        Object.assign(m, { speed: 0, grounded: true, vy: 0, idleTime: 0, atEdge: false, cosmic });
      }
      return;
    }

    const grounded = probe(p.x, p.y, p.z, FEET + 0.1) !== null;
    if (grounded) lastGround.current = { valid: true, x: p.x, z: p.z, top: p.y - FEET };

    dir.set(0, 0, 0);
    if (forward) dir.add(FORWARD);
    if (back) dir.sub(FORWARD);
    if (right) dir.add(RIGHT);
    if (left) dir.sub(RIGHT);
    if (dir.lengthSq() === 0 && s.active) dir.set(s.x, 0, s.z); // hold-and-drag when no keys are down
    const moving = dir.lengthSq() > 0;
    if (moving) dir.normalize().multiplyScalar(run ? RUN : WALK);

    // any move or jump stands the character up from the seat
    if (mode.current === "SEATED" && (moving || jump)) setMode("EXPLORE");
    const seated = mode.current === "SEATED";

    const v = b.linvel();
    const k = damp(grounded ? 14 : 4, dt); // less steering in the air
    let vy = v.y;
    const jumped = !seated && jumpPressed && grounded;
    if (jumped) vy = cosmic ? JUMP.cosmic : JUMP.earth;
    if (seated) b.setLinvel({ x: 0, y: Math.min(v.y, 0), z: 0 }, true);
    else b.setLinvel({ x: v.x + (dir.x - v.x) * k, y: vy, z: v.z + (dir.z - v.z) * k }, true);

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
        <CharacterModel motion={motion} />
      </group>
      {hangHint && (
        <Html position={[0, -1.1, 0]} center zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
          <p className="whitespace-nowrap border-b border-neutral-900 pb-1 font-[family-name:var(--font-geist-mono)] text-[11px] uppercase tracking-[0.18em] text-neutral-900">
            W / Space <span className="text-neutral-500">Climb</span> · S <span className="text-neutral-500">Let go</span>
          </p>
        </Html>
      )}
    </RigidBody>
  );
}
