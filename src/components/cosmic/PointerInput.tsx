"use client";

import { useEffect, useMemo, type MutableRefObject, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";

/** Shared, mutable pointer state: written here, read by Player every frame. */
export type Steer = {
  over: boolean; // pointer is over the canvas
  down: boolean; // primary button held
  active: boolean; // held far enough from the character to mean "walk there"
  x: number; // normalized walk direction on the ground
  z: number;
};
export const createSteer = (): Steer => ({ over: false, down: false, active: false, x: 0, z: 0 });

export type CompassRefs = { root: RefObject<HTMLDivElement>; letter: RefObject<HTMLSpanElement> };

const DEADZONE = 0.6; // metres around the character where a held pointer doesn't walk
// world compass: N = -z (into the scene), E = +x
const CARDINALS = ["N", "E", "S", "W"];

export default function PointerInput({
  steer,
  focus,
  compass,
}: {
  steer: MutableRefObject<Steer>;
  focus: MutableRefObject<THREE.Vector3>;
  compass: CompassRefs;
}) {
  const { gl, camera } = useThree();
  const tmp = useMemo(
    () => ({ ndc: new THREE.Vector2(), ray: new THREE.Raycaster(), plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit: new THREE.Vector3() }),
    []
  );

  useEffect(() => {
    const el = gl.domElement;
    const s = steer.current;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      tmp.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      s.over = true;
      const root = compass.root.current;
      if (root) root.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
    };
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      move(e);
      s.down = true;
      el.setPointerCapture(e.pointerId);
    };
    // clear `active` immediately: Player reads it before this component's next frame
    const up = () => {
      s.down = false;
      s.active = false;
    };
    const leave = () => {
      s.over = false;
      up();
    };
    el.style.cursor = "none"; // the cube compass replaces the system cursor over the scene
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.style.cursor = "";
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("pointerleave", leave);
    };
  }, [gl, steer, compass, tmp]);

  useFrame(() => {
    const s = steer.current;
    const root = compass.root.current;
    if (root) root.style.opacity = s.over ? "1" : "0";
    if (!s.over) return void (s.active = false);

    // project the pointer onto the ground plane at the character's feet
    tmp.plane.constant = -(focus.current.y - 0.75);
    tmp.ray.setFromCamera(tmp.ndc, camera);
    if (!tmp.ray.ray.intersectPlane(tmp.plane, tmp.hit)) return void (s.active = false);
    const dx = tmp.hit.x - focus.current.x;
    const dz = tmp.hit.z - focus.current.z;
    const dist = Math.hypot(dx, dz);

    const bearing = (Math.atan2(dx, -dz) + Math.PI * 2) % (Math.PI * 2);
    const letter = compass.letter.current;
    const cardinal = CARDINALS[Math.round(bearing / (Math.PI / 2)) % 4];
    if (letter && letter.textContent !== cardinal) letter.textContent = cardinal;

    s.active = s.down && dist > DEADZONE;
    if (s.active) {
      s.x = dx / dist;
      s.z = dz / dist;
    }
  });

  return null;
}
