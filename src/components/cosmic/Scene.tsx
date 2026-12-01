"use client";

import { Suspense, useMemo, useRef, type MutableRefObject } from "react";
import { Canvas } from "@react-three/fiber";
import { Environment, Lightformer } from "@react-three/drei";
import { Physics } from "@react-three/rapier";
import * as THREE from "three";
import Stage from "./Stage";
import TypeArchitecture from "./TypeArchitecture";
import GroundContact from "./GroundContact";
import Player, { type Mode } from "./Player";
import PointerInput, { type CompassRefs, type Steer } from "./PointerInput";
import CameraRig from "./CameraRig";
import { getLayout, PALETTE, type Theme, type Zone } from "./typography";

export const GRAVITY = { earth: -20, cosmic: -3.5 };
/** Light per mood: bright studio daylight, or a dim cool fill that lets the headlamp's pool of light read. */
const LIGHT = {
  DAY: { sky: "#f4f6fa", ground: "#b9bec6", fill: 0.75, key: 2.3, env: 0.4 },
  NIGHT: { sky: "#aeb8c8", ground: "#0a0c10", fill: 0.35, key: 0.9, env: 0.18 },
};

// overhead studio panels, laid out as a 3×4 skylight grid so the satin letter tops pick up soft mullions
const PANELS = Array.from({ length: 12 }, (_, i) => [((i % 4) - 1.5) * 9, 26, (Math.floor(i / 4) - 1) * 9] as const);
const PANEL_SIZE: [number, number, number] = [7, 7, 1]; // gaps between panels read as mullions in the reflections
// a 4×2 window wall on the far diagonal: what the black tops actually mirror at the low close-up angle
const WINDOWS = Array.from({ length: 8 }, (_, i) => {
  const across = ((i % 4) - 1.5) * 8;
  const up = Math.floor(i / 4) * 8 + 10;
  return [-30 + across * Math.SQRT1_2, up, -30 - across * Math.SQRT1_2] as const;
});

type Props = {
  cosmic: boolean;
  resetKey: number;
  steer: MutableRefObject<Steer>;
  compass: CompassRefs;
  onZone: (zone: Zone) => void;
  onMode: (mode: Mode) => void;
  onFall: () => void;
  theme: Theme;
};

export default function Scene({ cosmic, resetKey, steer, compass, onZone, onMode, onFall, theme }: Props) {
  // the floor is see-through (see Stage), so the background reads as the floor
  const background = PALETTE[theme].floor;
  const light = LIGHT[theme];
  const focus = useRef(new THREE.Vector3(...getLayout().seat.position));
  const lightTarget = useMemo(() => new THREE.Object3D(), []);
  const center = useMemo(() => getLayout().center, []);

  return (
    <Canvas
      shadows="percentage"
      gl={{ toneMapping: THREE.NeutralToneMapping }}
      dpr={[1, 2]}
      camera={{ position: [40, 30, 40], fov: 40, near: 0.1, far: 600 }}
    >
      <color attach="background" args={[background]} />
      {/* near/far follow the camera distance (CameraRig) */}
      <fog attach="fog" args={[background, 60, 200]} />

      <hemisphereLight args={[light.sky, light.ground, light.fill]} />
      <primitive object={lightTarget} position={center} />
      <directionalLight
        castShadow
        target={lightTarget}
        // from the front-left diagonal: shadows fall back-right across the tops, where the camera sees them
        position={[center.x - 45, 80, center.z + 35]}
        intensity={light.key}
        shadow-mapSize={[4096, 4096]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
        shadow-camera-left={-90}
        shadow-camera-right={90}
        shadow-camera-top={90}
        shadow-camera-bottom={-90}
        shadow-camera-far={280}
      />

      {/* local studio environment for the satin letter-top reflections: no HDR download */}
      <Environment resolution={512} frames={1} environmentIntensity={light.env}>
        <color attach="background" args={["#d9d9d9"]} />
        {PANELS.map((p, i) => (
          <Lightformer key={i} form="rect" intensity={3} position={p} rotation-x={Math.PI / 2} scale={PANEL_SIZE} />
        ))}
        {WINDOWS.map((p, i) => (
          <Lightformer key={`w${i}`} form="rect" intensity={1.3} position={p} target={[0, 2, 0]} scale={[6.5, 6.5, 1]} />
        ))}
        <Lightformer form="rect" intensity={1.5} position={[0, 8, -30]} scale={[60, 12, 1]} />
        <Lightformer form="rect" intensity={1} position={[-30, 8, 0]} rotation-y={Math.PI / 2} scale={[60, 12, 1]} />
      </Environment>

      <Suspense fallback={null}>
        <Physics gravity={[0, cosmic ? GRAVITY.cosmic : GRAVITY.earth, 0]}>
          <Stage theme={theme} />
          <TypeArchitecture theme={theme} />
          <Player cosmic={cosmic} resetKey={resetKey} focus={focus} steer={steer} onZone={onZone} onMode={onMode} onFall={onFall} lamp={theme === "NIGHT"} />
        </Physics>
        <GroundContact theme={theme} />
        <CameraRig focus={focus} resetKey={resetKey} />
        <PointerInput steer={steer} focus={focus} compass={compass} />
      </Suspense>
    </Canvas>
  );
}
