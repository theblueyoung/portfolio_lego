"use client";

import { useLayoutEffect, useRef, type MutableRefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

/** Per-frame state written by Player and read by the model. A .glb swap only needs to read the same fields. */
export type Motion = {
  speed: number; // horizontal m/s
  runSpeed: number;
  grounded: boolean;
  vy: number;
  cosmic: boolean;
  jumpAge: number; // seconds since last jump
  landAge: number; // seconds since last landing
  landImpact: number; // downward speed at landing
  idleTime: number; // seconds standing still on the ground
  atEdge: boolean; // a drop right in front of the feet
  hang: boolean; // gripping a ledge with both hands
  climbing: boolean; // scaling a letter wall
  climbPhase: number; // metres climbed: drives the hand-over-hand cycle
  balance: boolean; // teetering on the brink of a drop: small, tense balancing
  vanish: number; // 0 visible … 1 gone (falling into the void below the grid)
};

const SETTLE_DELAY = 2.2; // seconds of stillness before sitting / resting

const COLOR = {
  ivory: "#fbf7ef",
  cream: "#efe4d2",
  cobalt: "#2f4cad",
  ink: "#1b2448",
  skin: "#f7e6d8",
  blush: "#f3b9b4",
  gold: "#e8d2a2",
  glow: "#ffe7a8",
  lamp: "#2a2e36",
  beam: "#fff2d6",
};

/** Forehead lamp: a real spotlight aimed ahead of the gaze and down, so it lights the type in front of the character. */
const LAMP = { position: [0, 0.31, 0.27] as const, aim: [0, -2.2, 3.2] as const, intensity: 26 };

const HIP_Y = 0.34;
const { damp } = THREE.MathUtils;

type Pivot = MutableRefObject<THREE.Group>;

export default function CharacterModel({ motion, lamp: lampOn = false }: { motion: MutableRefObject<Motion>; lamp?: boolean }) {
  const root = useRef<THREE.Group>(null!);
  const hips = useRef<THREE.Group>(null!);
  const torso = useRef<THREE.Group>(null!);
  const head = useRef<THREE.Group>(null!);
  const armL = useRef<THREE.Group>(null!);
  const armR = useRef<THREE.Group>(null!);
  const legL = useRef<THREE.Group>(null!);
  const legR = useRef<THREE.Group>(null!);
  // second joints: elbows and knees bend inside the shoulder / hip pivots
  const elbowL = useRef<THREE.Group>(null!);
  const elbowR = useRef<THREE.Group>(null!);
  const kneeL = useRef<THREE.Group>(null!);
  const kneeR = useRef<THREE.Group>(null!);
  const pom = useRef<THREE.Mesh>(null!);
  const lamp = useRef<THREE.Group>(null!);
  const beam = useRef<THREE.SpotLight>(null!);
  const beamTarget = useRef<THREE.Object3D>(null!);
  const fill = useRef<THREE.PointLight>(null!);
  const lens = useRef<THREE.MeshStandardMaterial>(null!);
  const state = useRef({ phase: 0, walk: 0, air: 0, cosmicAir: 0, sit: 0, rest: 0, hang: 0, climb: 0, balance: 0 });
  const materials = useRef<THREE.Material[]>([]);
  const shownAlpha = useRef(1);

  useLayoutEffect(() => {
    const mats: THREE.Material[] = [];
    root.current.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      // the pompom and the lamp itself must not block the beam that starts inside them
      let inLamp = false;
      o.traverseAncestors((a) => (inLamp ||= a === lamp.current));
      if (mesh !== pom.current && !inLamp) mesh.castShadow = true;
      mats.push(mesh.material as THREE.Material);
    });
    materials.current = mats;
    beam.current.target = beamTarget.current;
  }, []);

  useFrame(({ clock }, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = clock.elapsedTime;
    const m = motion.current;
    const s = state.current;

    // smoothed blend weights: idle ↔ walk/run ↔ airborne (earth or cosmic)
    s.walk = damp(s.walk, m.grounded ? Math.min(m.speed / 2, 1) : 0, 10, dt);
    s.air = damp(s.air, m.grounded ? 0 : 1, 9, dt);
    s.cosmicAir = damp(s.cosmicAir, m.grounded || !m.cosmic ? 0 : 1, 4, dt);
    const earthAir = Math.max(s.air - s.cosmicAir, 0);
    const idle = (1 - s.walk) * (1 - s.air);
    const stride = Math.min(m.speed / m.runSpeed, 1);

    // stride frequency follows speed so feet don't skate
    s.phase += dt * (3 + m.speed * 1.35) * s.walk;
    const sw = Math.sin(s.phase);
    const swing = (0.45 + 0.45 * stride) * s.walk;
    const breathe = Math.sin(t * 2.2);
    const drift = Math.sin(t * 1.5);

    const ease = (g: Pivot, axis: "x" | "y" | "z", v: number, l = 14) =>
      (g.current.rotation[axis] = damp(g.current.rotation[axis], v, l, dt));
    const mix = (a: number, b: number, w: number) => a + (b - a) * w;

    // settled idles: sit on a letter's edge, or catch a breath and look around
    const settled = m.idleTime > SETTLE_DELAY;
    s.sit = damp(s.sit, settled && m.atEdge ? 1 : 0, settled ? 2.5 : 10, dt);
    s.rest = damp(s.rest, settled && !m.atEdge ? 1 : 0, settled ? 1.5 : 10, dt);
    const sit = s.sit;
    const kick = Math.sin(t * 1.7);
    const breath = breathe * (1 + 1.6 * s.rest);

    // ledge hang: arms up in a V gripping the edge (clear of the big head), body hanging with a slow pendulum sway
    s.hang = damp(s.hang, m.hang ? 1 : 0, m.hang ? 16 : 7, dt);
    const hg = s.hang;
    const swing2 = Math.sin(t * 1.6);
    // wall climb: hand over hand, the opposite knee drawn up with each reach
    s.climb = damp(s.climb, m.climbing ? 1 : 0, m.climbing ? 14 : 8, dt);
    const cl = s.climb;
    const cp = m.climbPhase * 5.5;
    const reachL = Math.sin(cp);
    const reachR = -reachL;
    // base pose → sit → hang → climb, in that order of priority
    const pose = (base: number, sitV: number, hangV: number, climbV = hangV) => mix(mix(mix(base, sitV, sit), hangV, hg), climbV, cl);
    const bentL = Math.max(0, -Math.cos(s.phase)); // the leg swinging through bends its knee
    const bentR = Math.max(0, Math.cos(s.phase));

    // balancing on the brink: arms out to the sides making small quick corrections, weight on one leg while the
    // other floats back with a bent knee, torso swaying a little over the support foot (hang/climb win over it)
    s.balance = damp(s.balance, m.balance && !m.hang && !m.climbing ? 1 : 0, m.balance ? 10 : 6, dt);
    const fl = s.balance;
    const panic = (v: number, balanceV: number) => mix(v, balanceV, fl);
    const quick = 16 + 8 * fl;
    // two uneven tremors per arm: small amplitude, never in sync
    const nL = 0.6 * Math.sin(t * 9.3) + 0.4 * Math.sin(t * 15.1 + 1.3);
    const nR = 0.6 * Math.sin(t * 8.7 + 2) + 0.4 * Math.sin(t * 16.3 + 0.4);
    const sway = Math.sin(t * 3.1) + 0.35 * Math.sin(t * 7.7 + 0.5); // slow lean over the support foot

    // hips (thighs): stride, tuck in the air, right angle when seated, alternate high steps on the wall
    const armRaise = earthAir * (m.vy > 0 ? -2.3 : -1.3);
    ease(legL, "x", panic(pose(sw * swing - earthAir * (m.vy > 0 ? 0.9 : 0.5) + s.cosmicAir * (0.3 * drift - 0.3), -1.45 + 0.08 * kick, 0.1 + 0.12 * swing2, -0.75 - 0.55 * Math.max(reachR, 0)), 0.38 + 0.08 * sway), 16);
    ease(legR, "x", panic(pose(-sw * swing - earthAir * (m.vy > 0 ? 0.4 : 0.3) + s.cosmicAir * (-0.3 * drift - 0.2), -1.45 - 0.08 * kick, -0.05 + 0.12 * swing2, -0.75 - 0.55 * Math.max(reachL, 0)), -0.04), 16);
    // the free leg also drifts out to the side as a counterweight
    ease(legL, "z", fl * (0.14 + 0.05 * sway), 10);
    // knees: bend on the swing-through, fold in the air, hang at 90° over an edge, kick a little, push off the wall
    ease(kneeL, "x", panic(pose(0.12 + 0.9 * bentL * swing + earthAir * (m.vy > 0 ? 1.2 : 0.5) + s.cosmicAir * (0.6 + 0.2 * drift), 1.5 + 0.28 * kick, 0.45 + 0.1 * swing2, 1.0 + 0.7 * Math.max(reachR, 0)), 0.7 + 0.12 * nL), 18);
    ease(kneeR, "x", panic(pose(0.12 + 0.9 * bentR * swing + earthAir * (m.vy > 0 ? 0.6 : 0.35) + s.cosmicAir * (0.5 - 0.2 * drift), 1.5 - 0.28 * kick, 0.3 - 0.1 * swing2, 1.0 + 0.7 * Math.max(reachL, 0)), 0.1 + 0.05 * sway), 18);

    // shoulders: counter-swing, raise for jumps, rest on the seat, reach up for the ledge, alternate up the wall
    ease(armL, "x", panic(pose(-sw * swing * 0.9 + armRaise + s.cosmicAir * 0.35 * Math.sin(t * 1.2 + 1), 0.45, -2.85, -2.3 - 0.55 * Math.max(reachL, 0)), -0.35 + 0.12 * nL), quick);
    ease(armR, "x", panic(pose(sw * swing * 0.9 + armRaise + s.cosmicAir * 0.35 * Math.sin(t * 1.2), 0.45, -2.85, -2.3 - 0.55 * Math.max(reachR, 0)), -0.25 + 0.12 * nR), quick);
    ease(armL, "z", panic(pose(0.08 + idle * 0.03 * breath + earthAir * 0.3 + s.cosmicAir * (1 + 0.3 * Math.sin(t * 1.3)), 0.3, 0.45, 0.35), 1.15 + 0.1 * nR - 0.12 * sway), quick);
    ease(armR, "z", panic(pose(-0.08 - idle * 0.03 * breath - earthAir * 0.3 - s.cosmicAir * (1 + 0.3 * Math.sin(t * 1.3 + 0.8)), -0.3, -0.45, -0.35), -1.15 - 0.1 * nL - 0.12 * sway), quick);
    // elbows: a relaxed bend that deepens with stride, nearly straight when hanging, folded on the pulling arm
    ease(elbowL, "x", panic(pose(-0.25 - 0.45 * stride * s.walk - earthAir * 0.5 - s.cosmicAir * 0.3, -0.35, -0.3 - 0.08 * swing2, -0.25 - 1.1 * Math.max(reachR, 0)), -0.35 - 0.12 * Math.abs(nL)), quick + 2);
    ease(elbowR, "x", panic(pose(-0.25 - 0.45 * stride * s.walk - earthAir * 0.5 - s.cosmicAir * 0.3, -0.35, -0.3 + 0.08 * swing2, -0.25 - 1.1 * Math.max(reachL, 0)), -0.35 - 0.12 * Math.abs(nR)), quick + 2);
    // the chibi's short arms stretch a little to reach the ledge top
    const reach = 1 + 0.4 * hg + 0.25 * cl;
    armL.current.scale.y = reach;
    armR.current.scale.y = reach;

    ease(torso, "x", panic(pose(0.22 * stride * s.walk + earthAir * (m.vy > 0 ? -0.08 : 0.1) + s.cosmicAir * 0.15 * Math.sin(t * 0.9), -0.1, 0.06, 0.18), -0.08), 10);
    ease(torso, "y", sw * 0.12 * s.walk, 10);
    ease(torso, "z", panic(mix(mix(s.cosmicAir * 0.14 * Math.sin(t * 1.1), 0.05 * Math.sin(t * 1.6 + 0.6), hg), 0.12 * reachL, cl), 0.07 * sway), 8 + 4 * fl);
    // sitting: look down at the drop; resting: glance around; hanging: look up at the hands
    ease(head, "x", panic(pose(-0.12 * stride * s.walk + idle * 0.03 * breath, 0.2 + 0.05 * Math.sin(t * 0.7), -0.25, -0.35), 0.32 + 0.03 * Math.sin(t * 6.1)), 10);
    ease(head, "y", mix(s.rest * 0.5 * Math.sin(t * 0.55) + sit * 0.3 * Math.sin(t * 0.35), 0, hg), 4);
    ease(head, "z", s.cosmicAir * 0.12 * Math.sin(t * 0.8 + 0.5) + sit * 0.06 * Math.sin(t * 0.9), 6);

    hips.current.position.y = HIP_Y + Math.abs(Math.cos(s.phase)) * 0.045 * s.walk + idle * 0.008 * breath;
    torso.current.scale.y = 1 + idle * 0.018 * breath;
    // drop the seat onto the surface and slide it toward the edge so the legs hang over
    // (on the wall: lean in so hands and knees touch it)
    root.current.position.set(0, -0.3 * sit, 0.28 * sit + 0.08 * cl);

    // squash on takeoff/landing, stretch on the way up (volume-preserving)
    const j = m.jumpAge;
    const jumpSq = j < 0.07 ? -0.15 * Math.sin((j / 0.07) * Math.PI) : j < 0.3 ? 0.1 * Math.sin(((j - 0.07) / 0.23) * Math.PI) : 0;
    const landSq = m.landAge < 0.5 ? -Math.exp(-m.landAge * 10) * Math.min(m.landImpact / 12, 1) * 0.25 : 0;
    const sy = 1 + jumpSq + landSq;
    const shrink = 1 - 0.65 * m.vanish;
    root.current.scale.set(shrink / Math.sqrt(sy), shrink * sy, shrink / Math.sqrt(sy));

    // fade every part together; only touch materials when the value actually changes
    const alpha = Math.round((1 - m.vanish) * 100) / 100;
    if (alpha !== shownAlpha.current) {
      const toggled = (alpha < 1) !== (shownAlpha.current < 1);
      for (const mat of materials.current) {
        // the blush is always slightly transparent; keep its own base opacity
        const base = mat.userData.baseOpacity ?? (mat.userData.baseOpacity = mat.opacity);
        mat.opacity = base * alpha;
        if (toggled) {
          mat.transparent = alpha < 1 || base < 1;
          mat.needsUpdate = true;
        }
      }
      shownAlpha.current = alpha;
    }

    pom.current.scale.setScalar(1 + 0.12 * Math.sin(t * 2.6));
    // the headlamp is a night thing; by day the studio light is enough
    beam.current.intensity = lampOn ? LAMP.intensity * (1 - m.vanish) : 0;
    fill.current.intensity = (lampOn ? 1.2 : 0) * (1 - m.vanish);
    lens.current.emissiveIntensity = lampOn ? 3 : 0;
  });

  const mat = (color: string, roughness = 0.55) => <meshStandardMaterial color={color} roughness={roughness} />;

  return (
    <group ref={root}>
      <group ref={hips} position={[0, HIP_Y, 0]}>
        {/* legs: hip pivot → thigh → knee pivot → shin and shoe */}
        {[
          [legL, kneeL],
          [legR, kneeR],
        ].map(([leg, knee], i) => (
          <group key={i} ref={leg} position={[i ? -0.085 : 0.085, 0, 0]}>
            <mesh position={[0, -0.075, 0]}>
              <capsuleGeometry args={[0.06, 0.06, 6, 12]} />
              {mat(COLOR.cream)}
            </mesh>
            <group ref={knee} position={[0, -0.15, 0]}>
              <mesh position={[0, -0.05, 0]}>
                <capsuleGeometry args={[0.055, 0.06, 6, 12]} />
                {mat(COLOR.cream)}
              </mesh>
              <mesh position={[0, -0.14, 0.03]} scale={[1, 0.75, 1.4]}>
                <sphereGeometry args={[0.07, 16, 12]} />
                {mat(COLOR.cobalt, 0.4)}
              </mesh>
            </group>
          </group>
        ))}

        <group ref={torso}>
          {/* coat */}
          <mesh position={[0, 0.14, 0]}>
            <cylinderGeometry args={[0.12, 0.18, 0.32, 24]} />
            {mat(COLOR.ivory, 0.6)}
          </mesh>
          <mesh position={[0, 0.3, 0]} scale={[1.25, 0.8, 1]}>
            <sphereGeometry args={[0.125, 20, 14]} />
            {mat(COLOR.ivory, 0.6)}
          </mesh>
          <mesh position={[0, 0.04, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.165, 0.022, 8, 28]} />
            {mat(COLOR.gold, 0.35)}
          </mesh>
          {/* star brooch */}
          <mesh position={[0, 0.19, 0.145]}>
            <octahedronGeometry args={[0.03]} />
            <meshBasicMaterial color={COLOR.glow} toneMapped={false} />
          </mesh>
          {/* scarf */}
          <mesh position={[0, 0.37, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.1, 0.038, 10, 24]} />
            {mat(COLOR.cobalt, 0.7)}
          </mesh>
          <mesh position={[0.06, 0.28, -0.11]} rotation={[0.35, 0, 0.15]}>
            <boxGeometry args={[0.06, 0.16, 0.025]} />
            {mat(COLOR.cobalt, 0.7)}
          </mesh>

          {/* arms: shoulder pivot → upper arm → elbow pivot → forearm and hand */}
          {[
            [armL, elbowL],
            [armR, elbowR],
          ].map(([arm, elbow], i) => (
            <group key={i} ref={arm} position={[i ? -0.17 : 0.17, 0.33, 0]}>
              <mesh position={[0, -0.055, 0]}>
                <capsuleGeometry args={[0.045, 0.05, 6, 12]} />
                {mat(COLOR.ivory, 0.6)}
              </mesh>
              <group ref={elbow} position={[0, -0.115, 0]}>
                <mesh position={[0, -0.045, 0]}>
                  <capsuleGeometry args={[0.042, 0.05, 6, 12]} />
                  {mat(COLOR.ivory, 0.6)}
                </mesh>
                <mesh position={[0, -0.125, 0]}>
                  <sphereGeometry args={[0.05, 12, 10]} />
                  {mat(COLOR.skin)}
                </mesh>
              </group>
            </group>
          ))}

          <group ref={head} position={[0, 0.4, 0]}>
            <mesh position={[0, 0.24, 0]}>
              <sphereGeometry args={[0.26, 32, 24]} />
              {mat(COLOR.skin, 0.65)}
            </mesh>
            {[1, -1].map((x) => (
              <group key={x}>
                <mesh position={[0.085 * x, 0.22, 0.245]} scale={[1, 1.4, 0.6]}>
                  <sphereGeometry args={[0.026, 10, 8]} />
                  <meshStandardMaterial color={COLOR.ink} roughness={0.2} />
                </mesh>
                <mesh position={[0.14 * x, 0.17, 0.205]} scale={[1, 0.6, 0.3]}>
                  <sphereGeometry args={[0.035, 10, 8]} />
                  <meshBasicMaterial color={COLOR.blush} transparent opacity={0.7} />
                </mesh>
              </group>
            ))}
            <mesh position={[0, 0.15, 0.24]}>
              <sphereGeometry args={[0.012, 8, 6]} />
              <meshStandardMaterial color={COLOR.ink} />
            </mesh>

            {/* headlamp on the cap brim: small housing, glowing lens, and the beam it throws */}
            <group ref={lamp} position={LAMP.position} rotation-x={0.35}>
              <mesh>
                <boxGeometry args={[0.1, 0.06, 0.05]} />
                {mat(COLOR.lamp, 0.4)}
              </mesh>
              <mesh position={[0, 0, 0.027]} rotation-x={Math.PI / 2}>
                <cylinderGeometry args={[0.022, 0.022, 0.006, 20]} />
                <meshStandardMaterial ref={lens} color={COLOR.beam} emissive={COLOR.beam} emissiveIntensity={3} toneMapped={false} />
              </mesh>
            </group>
            <spotLight
              ref={beam}
              position={[LAMP.position[0], LAMP.position[1], LAMP.position[2] + 0.06]}
              color={COLOR.beam}
              angle={0.5}
              penumbra={0.65}
              distance={18}
              decay={1.4}
              castShadow
              shadow-mapSize={[1024, 1024]}
              shadow-bias={-0.0005}
              shadow-camera-near={0.1}
            />
            <object3D ref={beamTarget} position={LAMP.aim} />
            {/* faint shadowless fill so the character never sinks into the dark floor */}
            <pointLight ref={fill} position={[0.4, 0.6, 0.9]} color="#c9d3e6" intensity={1.2} distance={2.4} decay={1.5} />

            {/* knit cap with a glowing pompom */}
            <group position={[0, 0.26, -0.01]} rotation={[-0.18, 0, 0.06]}>
              <mesh>
                <sphereGeometry args={[0.275, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />
                {mat(COLOR.cream, 0.9)}
              </mesh>
              <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
                <torusGeometry args={[0.27, 0.035, 10, 40]} />
                {mat(COLOR.cobalt, 0.8)}
              </mesh>
              <mesh ref={pom} position={[0, 0.3, 0]}>
                <sphereGeometry args={[0.06, 16, 12]} />
                <meshBasicMaterial color={COLOR.glow} toneMapped={false} />
              </mesh>
            </group>
          </group>
        </group>
      </group>
    </group>
  );
}
