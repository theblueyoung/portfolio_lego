"use client";

import { useEffect, useMemo } from "react";
import { Edges } from "@react-three/drei";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import * as THREE from "three";
import { getLayout, PALETTE, type Theme } from "./typography";

/** Cap finish per mood: glossy black that mirrors the studio by day, soft satin white at night. */
const CAP = {
  DAY: { roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.6 },
  NIGHT: { roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.2, envMapIntensity: 0.8 },
};

export default function TypeArchitecture({ theme }: { theme: Theme }) {
  const { blocks } = useMemo(getLayout, []);
  // [caps, walls]: one colour family per mood, so a letter reads as one solid piece
  const materials = useMemo(() => [new THREE.MeshPhysicalMaterial({ metalness: 0 }), new THREE.MeshStandardMaterial({ roughness: 0.85 })] as const, []);

  useEffect(() => {
    const [cap, wall] = materials;
    cap.color.set(PALETTE[theme].letterTop);
    Object.assign(cap, CAP[theme]);
    wall.color.set(PALETTE[theme].letterSide);
  }, [materials, theme]);

  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);

  return (
    <>
      {blocks.map(({ zone, glyphs, position, rotation, depth, solids, climbable }) => (
        <RigidBody key={zone} type="fixed" colliders={false} position={position} rotation={rotation} userData={{ letter: true, climbable }}>
          {glyphs.map(({ geometry, offset }, i) => (
            <mesh key={i} geometry={geometry} material={materials as unknown as THREE.Material[]} position-x={offset} castShadow receiveShadow>
              {/* only real corners: the steps along curved walls stay smooth */}
              <Edges threshold={35} color={PALETTE[theme].letterEdge} />
            </mesh>
          ))}
          {/* solid boxes for the whole line: counters, notches and letter gaps sealed, word spaces open */}
          {solids.map((b, k) => (
            <CuboidCollider key={k} args={[b.hx, b.hy, depth / 2]} position={[b.x, b.y, depth / 2]} />
          ))}
        </RigidBody>
      ))}
    </>
  );
}
