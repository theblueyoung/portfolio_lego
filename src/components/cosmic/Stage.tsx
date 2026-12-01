"use client";

import { useMemo } from "react";
import { Edges, Grid, Html } from "@react-three/drei";
import { RigidBody } from "@react-three/rapier";
import * as THREE from "three";
import { getLayout, PALETTE, type Theme } from "./typography";

// crisp checkerboard-style cells so depth and spacing read at every zoom
const GRID = { cellSize: 4, cellThickness: 1, sectionSize: 0, fadeStrength: 1, side: THREE.DoubleSide } as const;
/** By day the walls glow a little in the floor tone so the back-lit one does not go grey; at night they stay dark. */
const WALL_GLOW = { DAY: 0.55, NIGHT: 0 };
const SHADOW = { DAY: 0.12, NIGHT: 0.45 };
const WALL = { x: -16, z: -16, height: 90, span: 260 };

export default function Stage({ theme }: { theme: Theme }) {
  const { plinths, labels } = useMemo(getLayout, []);
  const tone = PALETTE[theme];
  const grid = { ...GRID, cellColor: tone.grid };
  const toneMats = useMemo(() => {
    const cache = new Map<string, THREE.MeshStandardMaterial>();
    return (color: string) => {
      if (!cache.has(color)) cache.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
      return cache.get(color)!;
    };
  }, []);

  return (
    <>
      {/* the grid "floor" has no collider and only catches shadows: the background is the floor tone,
          so a character stepping off the base falls straight through it into the void */}
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[600, 600]} />
        <shadowMaterial transparent opacity={SHADOW[theme]} depthWrite={false} />
      </mesh>
      <Grid position={[0, 0.01, 0]} infiniteGrid followCamera fadeDistance={180} {...grid} />

      {/* two back walls meeting behind the corner pillar */}
      <mesh position={[WALL.x, WALL.height / 2, WALL.span / 2 - 40]} rotation-y={Math.PI / 2} receiveShadow>
        <planeGeometry args={[WALL.span, WALL.height]} />
        <meshStandardMaterial color={tone.floor} emissive={tone.floor} emissiveIntensity={WALL_GLOW[theme]} roughness={1} />
      </mesh>
      <Grid
        position={[WALL.x + 0.02, WALL.height / 2, WALL.span / 2 - 40]}
        rotation={[0, 0, Math.PI / 2]}
        args={[WALL.height, WALL.span]}
        fadeDistance={220}
        {...grid}
      />
      <mesh position={[WALL.span / 2 - 40, WALL.height / 2, WALL.z]} receiveShadow>
        <planeGeometry args={[WALL.span, WALL.height]} />
        <meshStandardMaterial color={tone.floor} emissive={tone.floor} emissiveIntensity={WALL_GLOW[theme]} roughness={1} />
      </mesh>
      <Grid
        position={[WALL.span / 2 - 40, WALL.height / 2, WALL.z + 0.02]}
        rotation={[Math.PI / 2, 0, 0]}
        args={[WALL.span, WALL.height]}
        fadeDistance={220}
        {...grid}
      />

      {/* plinths and the corner pillar: matte architecture in the mood's greys under the text */}
      {plinths.map(({ min, max, surface }, i) => {
        const size: [number, number, number] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
        const center: [number, number, number] = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
        return (
          <RigidBody key={i} type="fixed" colliders="cuboid" position={center}>
            <mesh material={toneMats(tone[surface])} castShadow receiveShadow>
              <boxGeometry args={size} />
              {/* hairline joints, like the panel seams on a model */}
              <Edges color={tone.edge} lineWidth={1} />
            </mesh>
          </RigidBody>
        );
      })}

      {/* drawing-set labels with a short leader line */}
      {labels.map(({ zone, axis, position }) => (
        <Html key={zone} position={position} zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
          <div className="flex -translate-y-full items-end gap-2 whitespace-nowrap font-[family-name:var(--font-geist-mono)] text-[11px] uppercase tracking-[0.18em] text-[color:var(--ink)]">
            <span className="relative block h-6 w-10">
              <span className="absolute bottom-0 left-0 size-1 -translate-x-1/2 translate-y-1/2 rounded-full bg-[color:var(--ink)]" />
              <span className="absolute bottom-0 left-0 h-px w-12 origin-bottom-left -rotate-[28deg] bg-[color:var(--ink)]" />
            </span>
            <span>
              {zone} <span className="ml-1 text-[color:var(--ink-sub)]">{axis}</span>
            </span>
          </div>
        </Html>
      ))}
    </>
  );
}
