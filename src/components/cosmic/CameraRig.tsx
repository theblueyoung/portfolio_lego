"use client";

import { useEffect, useMemo, useRef, type MutableRefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { getLayout } from "./typography";

/**
 * Distances tuned to the reference framings:
 * min = close-up on the seated character and the letter edge, max = the whole three-axis structure.
 */
export const CAMERA = { minDistance: 9, startDistance: 12.5, maxDistance: 134 };
const PITCH = { close: 27, far: 48 }; // degrees above the horizon, steeper as we pull back so the flat line reads face-on
const YAW = 45;
// wide view: frame the structure a little up and to the right, so the guide panel in the bottom-left corner
// doesn't sit on the start of OBSERVING HUMANS
const WIDE_SHIFT = new THREE.Vector3(2, 0, 8); // fixed diagonal: looking from +x+z toward the corner (drag is reserved for walking)
const { degToRad, clamp, damp, smoothstep } = THREE.MathUtils;

/**
 * `resetKey` changes on every R / Reset: the camera then jumps straight back to the intro framing (start distance,
 * close-up pitch, fixed yaw, on the seated character) instead of drifting there from wherever it was.
 */
export default function CameraRig({ focus, resetKey }: { focus: MutableRefObject<THREE.Vector3>; resetKey: number }) {
  const { camera, gl } = useThree();
  const center = useMemo(() => getLayout().center.clone().add(WIDE_SHIFT), []);
  const view = useRef({ distance: CAMERA.startDistance, goal: CAMERA.startDistance });
  const tmp = useMemo(() => ({ target: new THREE.Vector3(), look: new THREE.Vector3().copy(focus.current), pos: new THREE.Vector3() }), [focus]);
  const snap = useRef(2); // frames left to place the camera exactly (two, so the player has moved the focus first)

  useEffect(() => {
    view.current.distance = view.current.goal = CAMERA.startDistance;
    snap.current = 2;
  }, [resetKey]);

  useEffect(() => {
    const v = view.current;
    const el = gl.domElement;
    const onWheel = (e: WheelEvent) => {
      v.goal = clamp(v.goal * Math.exp(e.deltaY * 0.0012), CAMERA.minDistance, CAMERA.maxDistance);
    };
    el.addEventListener("wheel", onWheel, { passive: true });
    return () => el.removeEventListener("wheel", onWheel);
  }, [gl]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const v = view.current;
    v.distance = damp(v.distance, v.goal, 5, dt);

    // 0 at the close-up, 1 at the widest view
    const zoom = (v.distance - CAMERA.minDistance) / (CAMERA.maxDistance - CAMERA.minDistance);
    const toStructure = smoothstep(zoom, 0.45, 1); // wide views frame the whole sentence instead of the character
    tmp.target.copy(focus.current).setY(focus.current.y + 0.4 + 1.2 * zoom).lerp(center, toStructure);
    if (snap.current > 0) {
      snap.current--;
      tmp.look.copy(tmp.target);
    } else tmp.look.lerp(tmp.target, 1 - Math.exp(-6 * dt));

    const yaw = degToRad(YAW);
    const pitch = degToRad(PITCH.close + (PITCH.far - PITCH.close) * Math.min(zoom * 1.6, 1));
    tmp.pos.set(Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)).multiplyScalar(v.distance).add(tmp.look);
    camera.position.copy(tmp.pos);
    camera.lookAt(tmp.look);

    const fog = state.scene.fog as THREE.Fog | null;
    if (fog) {
      // light haze only far behind the subject, so near blocks keep their contrast
      fog.near = v.distance + 70;
      fog.far = v.distance + 280;
    }
  });

  return null;
}
