"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { KeyboardControls } from "@react-three/drei";
import Scene from "./Scene";
import Hud, { type ThemePref } from "./Hud";
import Compass from "./Compass";
import { createSteer, type CompassRefs } from "./PointerInput";
import type { Mode } from "./Player";
import { PALETTE, themeAt, type Theme, type Zone } from "./typography";

const KEY_MAP = [
  { name: "forward", keys: ["KeyW", "ArrowUp"] },
  { name: "back", keys: ["KeyS", "ArrowDown"] },
  { name: "left", keys: ["KeyA", "ArrowLeft"] },
  { name: "right", keys: ["KeyD", "ArrowRight"] },
  { name: "run", keys: ["ShiftLeft", "ShiftRight"] },
  { name: "jump", keys: ["Space"] },
];

const FALL_CAPTION =
  "Past the last edge there is only the grid. Back to the seat, ready to walk again.";
const CAPTION_MS = 5200;
const CLOCK_MS = 60_000; // re-check the local time once a minute

/** HUD ink per mood, read by the HUD, labels and compass through CSS variables. */
const INK: Record<Theme, CSSProperties> = {
  DAY: {
    "--ink": "#171a1f",
    "--ink-sub": "#6b717c",
    "--ink-line": "rgba(23,26,31,0.14)",
    "--panel": "rgba(244,246,250,0.8)",
  } as CSSProperties,
  NIGHT: {
    "--ink": "#f2f4f8",
    "--ink-sub": "#9aa2b0",
    "--ink-line": "rgba(242,244,248,0.14)",
    "--panel": "rgba(10,12,16,0.72)",
  } as CSSProperties,
};

const localHour = () => {
  const d = new Date();
  return d.getHours() + d.getMinutes() / 60;
};

export default function Experience() {
  const [cosmic, setCosmic] = useState(false);
  const [zone, setZone] = useState<Zone | null>(null); // null until the physics world and player are up
  const [mode, setMode] = useState<Mode>("SEATED");
  const [resetKey, setResetKey] = useState(0);
  const [caption, setCaption] = useState<string | null>(null);
  const [clockTheme, setClockTheme] = useState<Theme | null>(null); // unknown until mounted (no local time on the server)
  const [pref, setPref] = useState<ThemePref>("AUTO"); // AUTO follows the clock; DAY / NIGHT pin a mood
  const captionTimer = useRef<ReturnType<typeof setTimeout>>();
  const steer = useRef(createSteer());
  const compassRoot = useRef<HTMLDivElement>(null);
  const compassLetter = useRef<HTMLSpanElement>(null);
  const compass = useMemo<CompassRefs>(
    () => ({ root: compassRoot, letter: compassLetter }),
    [],
  );

  const theme: Theme = pref === "AUTO" ? (clockTheme ?? "NIGHT") : pref;

  useEffect(() => {
    const tick = () => setClockTheme(themeAt(localHour()));
    tick();
    const id = setInterval(tick, CLOCK_MS);
    return () => clearInterval(id);
  }, []);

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
    <main
      // the football cursor (Compass) replaces the system pointer everywhere on mouse devices
      className="fixed inset-0 overflow-hidden transition-colors duration-500 [@media(pointer:fine)]:cursor-none [@media(pointer:fine)]:[&_*]:cursor-none"
      style={{ ...INK[theme], background: PALETTE[theme].floor }}
    >
      <KeyboardControls map={KEY_MAP}>
        {clockTheme && (
          <Scene
            cosmic={cosmic}
            resetKey={resetKey}
            steer={steer}
            compass={compass}
            onZone={setZone}
            onMode={setMode}
            onFall={onFall}
            theme={theme}
          />
        )}
      </KeyboardControls>
      <Hud
        caption={caption}
        pref={pref}
        onPref={setPref}
        onReset={reset}
      />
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
