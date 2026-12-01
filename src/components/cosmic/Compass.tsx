"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import type { CompassRefs } from "./PointerInput";

const SIZE = 40; // twice the system arrow, so the seams read
const C = SIZE / 2;
const R = SIZE / 2 - 1.5;
/** Rolling: rad/s added per pixel of mouse travel, per-frame damping (at 60 fps), and the spin cap. */
const ROLL = { gain: 0.9, friction: 0.955, max: 48 };
/** Idle: every 3 s of stillness the ball gets a hard kick and tumbles about two turns, drifting a few px. */
const IDLE = { every: 3000, kick: 34, drift: 6, driftTime: 900 };

/**
 * A real football: the 60 corners of a truncated icosahedron, joined wherever two corners are one edge apart.
 * Those 90 edges are exactly the seams around the 12 pentagons and 20 hexagons.
 */
const { vertices, edges } = (() => {
  const phi = (1 + Math.sqrt(5)) / 2;
  const seeds = [
    [0, 1, 3 * phi],
    [1, 2 + phi, 2 * phi],
    [phi, 2, 2 * phi + 1],
  ];
  const seen = new Set<string>();
  const pts: THREE.Vector3[] = [];
  for (const [a, b, c] of seeds)
    for (const [p, q, r] of [
      [a, b, c],
      [b, c, a],
      [c, a, b],
    ])
      for (const sx of [1, -1])
        for (const sy of [1, -1])
          for (const sz of [1, -1]) {
            const v = new THREE.Vector3(p * sx, q * sy, r * sz);
            const key = v
              .toArray()
              .map((n) => n.toFixed(3))
              .join();
            if (!seen.has(key)) {
              seen.add(key);
              pts.push(v);
            }
          }
  const scale = 1 / pts[0].length();
  pts.forEach((p) => p.multiplyScalar(scale));
  const edgeLen = 2 * scale;
  const pairs: [number, number][] = [];
  for (let i = 0; i < pts.length; i++)
    for (let j = i + 1; j < pts.length; j++) if (Math.abs(pts[i].distanceTo(pts[j]) - edgeLen) < 1e-3) pairs.push([i, j]);
  return { vertices: pts, edges: pairs };
})();

/**
 * Pointer cursor: a wireframe football that tumbles in 3D. Mouse travel rolls it like a ball pushed across a
 * table (fast, coasting to a stop); every 3 s of stillness it kicks off into a quick tumble of its own. Seams on
 * the near side are drawn solid and the far side faint, so it reads as a sphere. The letter beside it is the
 * bearing from the character to the pointer (N / E / S / W) while dragging to walk. Drawn white with difference
 * blending, so it reads on both floors and both letter tops. Hidden on touch screens.
 */
export default function Compass({ refs, hint }: { refs: CompassRefs; hint: boolean }) {
  const near = useRef<SVGPathElement>(null);
  const far = useRef<SVGPathElement>(null);

  useEffect(() => {
    if (!window.matchMedia("(pointer: fine)").matches) return;
    const root = refs.root.current;
    const letter = refs.letter.current;
    if (!root) return;
    let x = -100;
    let y = -100;
    let lastMove = performance.now();
    let lastKick = -Infinity;
    let last = performance.now();
    let raf = 0;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, 0.6, 0));
    const omega = new THREE.Vector3(); // angular velocity in rad/s, screen axes: x right, y up, z toward the viewer
    const step = new THREE.Quaternion();
    const axis = new THREE.Vector3();
    const v = new THREE.Vector3();
    const projected = vertices.map(() => new THREE.Vector3());

    const draw = () => {
      vertices.forEach((p, i) => projected[i].copy(p).applyQuaternion(q));
      let front = "";
      let back = "";
      for (const [i, j] of edges) {
        const a = projected[i];
        const b = projected[j];
        const seg = `M${(C + a.x * R).toFixed(1)} ${(C - a.y * R).toFixed(1)}L${(C + b.x * R).toFixed(1)} ${(C - b.y * R).toFixed(1)}`;
        if (a.z + b.z > 0) front += seg;
        else back += seg;
      }
      near.current?.setAttribute("d", front);
      far.current?.setAttribute("d", back);
    };

    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      if (now - lastMove > IDLE.every && now - lastKick > IDLE.every) {
        // idle tumble: mostly a forward roll, with a little twist so every kick looks different
        lastKick = now;
        const a = Math.random() * Math.PI * 2;
        omega.add(v.set(Math.cos(a), Math.sin(a), (Math.random() - 0.5) * 0.6).normalize().multiplyScalar(IDLE.kick));
      }
      const speed = omega.length();
      if (speed > 1e-3) {
        step.setFromAxisAngle(axis.copy(omega).divideScalar(speed), speed * dt);
        q.premultiply(step);
        omega.multiplyScalar(Math.pow(ROLL.friction, dt * 60));
        draw();
      }
      const kickAge = now - lastKick;
      const dx = kickAge < IDLE.driftTime ? IDLE.drift * Math.sin((Math.PI * kickAge) / IDLE.driftTime) : 0;
      root.style.transform = `translate3d(${x + dx}px, ${y}px, 0)`;
      raf = requestAnimationFrame(tick);
    };
    draw();
    raf = requestAnimationFrame(tick);

    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const dx = e.clientX - x;
      const dy = e.clientY - y;
      const first = x < 0;
      x = e.clientX;
      y = e.clientY;
      if (!first && (dx || dy)) {
        // pushed across a table facing the viewer: the axis is (view direction × travel), so the near face leads
        omega.add(v.set(dy, dx, 0).multiplyScalar(ROLL.gain));
        if (omega.length() > ROLL.max) omega.setLength(ROLL.max);
        lastMove = performance.now();
        lastKick = -Infinity;
      }
      root.style.opacity = "1";
      if (letter) letter.style.opacity = e.buttons & 1 ? "1" : "0";
    };
    const hide = () => (root.style.opacity = "0");
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerdown", move);
    window.addEventListener("pointerup", move);
    document.documentElement.addEventListener("pointerleave", hide);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", move);
      window.removeEventListener("pointerup", move);
      document.documentElement.removeEventListener("pointerleave", hide);
    };
  }, [refs]);

  return (
    <div
      ref={refs.root}
      aria-hidden
      className="pointer-events-none fixed left-0 top-0 z-50 opacity-0 mix-blend-difference transition-opacity duration-200"
      style={{ willChange: "transform" }}
    >
      <div className="relative -translate-x-1/2 -translate-y-1/2">
        <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} fill="none" stroke="#fff" strokeLinecap="round">
          <circle cx={C} cy={C} r={R} strokeWidth="1.4" />
          <path ref={far} strokeWidth="0.7" strokeOpacity="0.28" />
          <path ref={near} strokeWidth="1.1" />
        </svg>
        <span
          ref={refs.letter}
          className="absolute left-[calc(100%+4px)] top-1/2 -translate-y-1/2 font-[family-name:var(--font-geist-mono)] text-[11px] font-medium leading-none text-white opacity-0 transition-opacity duration-150"
        >
          N
        </span>
      </div>
      <p
        className={`absolute left-6 top-6 whitespace-nowrap border-b border-white pb-1.5 font-[family-name:var(--font-geist-mono)] text-[11px] uppercase tracking-[0.2em] text-white transition-opacity duration-300 ${hint ? "opacity-100" : "opacity-0"}`}
      >
        Hold and drag to walk
      </p>
    </div>
  );
}
