"use client";

import { useMemo } from "react";
import { RigidBody } from "@react-three/rapier";
import * as THREE from "three";
import { getLayout, TONE } from "./typography";

export default function TypeArchitecture() {
  const { blocks } = useMemo(getLayout, []);
  // [caps, sides]: bright satin faces carrying the text, matte slate extrusion
  const materials = useMemo(
    () => [
      new THREE.MeshPhysicalMaterial({
        color: TONE.letterTop,
        roughness: 0.35,
        metalness: 0,
        clearcoat: 0.6,
        clearcoatRoughness: 0.2,
        envMapIntensity: 0.8,
      }),
      new THREE.MeshStandardMaterial({ color: TONE.letterSide, roughness: 0.85 }),
    ],
    []
  );

  return (
    <>
      {blocks.map(({ zone, glyphs, position, rotation }) => (
        // one trimesh per letter follows the real outline, so counters (A, O, D) and the widened gaps stay open
        <RigidBody key={zone} type="fixed" colliders="trimesh" position={position} rotation={rotation}>
          {glyphs.map(({ geometry, offset }, i) => (
            <mesh key={i} geometry={geometry} material={materials} position-x={offset} castShadow receiveShadow />
          ))}
        </RigidBody>
      ))}
    </>
  );
}
