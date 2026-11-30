"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { KeyboardControls } from "@react-three/drei";
import Scene from "./Scene";
import Hud from "./Hud";
import Compass from "./Compass";
import { createSteer, type CompassRefs } from "./PointerInput";
import type { Mode } from "./Player";
import type { Zone } from "./typography";

const KEY_MAP = [
  { name: "forward", keys: ["KeyW", "ArrowUp"] },
  { name: "back", keys: ["KeyS", "ArrowDown"] },
  { name: "left", keys: ["KeyA", "ArrowLeft"] },
  { name: "right", keys: ["KeyD", "ArrowRight"] },
  { name: "run", keys: ["ShiftLeft", "ShiftRight"] },
  { name: "jump", keys: ["Space"] },
];

const FALL_CAPTION = "Past the last edge there is only the grid. Back to the seat, ready to walk again.";
const CAPTION_MS = 5200;

export default function Experience() {
  const [cosmic, setCosmic] = useState(false);
  const [zone, setZone] = useState<Zone | null>(null); // null until the physics world and player are up
  const [mode, setMode] = useState<Mode>("SEATED");
  const [resetKey, setResetKey] = useState(0);
  const [caption, setCaption] = useState<string | null>(null);
  const captionTimer = useRef<ReturnType<typeof setTimeout>>();
  const steer = useRef(createSteer());
  const compassRoot = useRef<HTMLDivElement>(null);
  const compassLetter = useRef<HTMLSpanElement>(null);
  const compass = useMemo<CompassRefs>(() => ({ root: compassRoot, letter: compassLetter }), []);

  const reset = useCallback(() => {
    setResetKey((k) => k + 1);
    setCaption(null);
  }, []);

  const onFall = useCallback(() => {
    setCaption(FALL_CAPTION);
    clearTimeout(captionTimer.current);
    captionTimer.current = setTimeout(() => setCaption(null), CAPTION_MS);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "KeyG" && !e.repeat) setCosmic((c) => !c);
      if (e.code === "KeyR" && !e.repeat) reset();
      // keep Space / arrows from scrolling the page
      if (e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      clearTimeout(captionTimer.current);
    };
  }, [reset]);

  return (
    <main className="fixed inset-0 overflow-hidden bg-[#0a0c10]">
      <KeyboardControls map={KEY_MAP}>
        <Scene
          cosmic={cosmic}
          resetKey={resetKey}
          steer={steer}
          compass={compass}
          onZone={setZone}
          onMode={setMode}
          onFall={onFall}
        />
      </KeyboardControls>
      <Hud cosmic={cosmic} zone={zone ?? "PLAN"} mode={mode} caption={caption} onReset={reset} />
      <Compass refs={compass} hint={mode === "SEATED"} />
      <p
        aria-hidden={zone !== null}
        className={`pointer-events-none absolute inset-0 grid place-items-center font-[family-name:var(--font-geist-mono)] text-[11px] uppercase tracking-[0.18em] text-neutral-500 transition-opacity duration-500 ${zone ? "opacity-0" : "opacity-100"}`}
      >
        Building the space
      </p>
    </main>
  );
}
