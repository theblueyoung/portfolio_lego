import { useEffect, useState } from "react";
import type { Theme } from "./typography";

export type ThemePref = "AUTO" | Theme;

const ROWS: { keys: string[]; label: string }[] = [
  { keys: ["Drag"], label: "Hold to walk" },
  { keys: ["W", "A", "S", "D", "/", "↑", "←", "↓", "→"], label: "Walk · Climb" },
  { keys: ["⇧ Shift"], label: "Hold to run" },
  { keys: ["Space"], label: "Jump · Grab" },
  { keys: ["G"], label: "Gravity" },
  { keys: ["Scroll"], label: "Zoom" },
];

const PREFS: { value: ThemePref; label: string }[] = [
  { value: "AUTO", label: "Auto" },
  { value: "DAY", label: "Day" },
  { value: "NIGHT", label: "Night" },
];
const mono = "font-[family-name:var(--font-geist-mono)] text-[11px] uppercase tracking-[0.18em]";
const sub = "text-[color:var(--ink-sub)]";
// a quiet plate behind each HUD block: letters and floor change under it, the text contrast does not
const panel = "border border-[color:var(--ink-line)] bg-[color:var(--panel)] backdrop-blur-md";
const focus = "focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--ink)]";

type Props = {
  caption: string | null;
  pref: ThemePref;
  onPref: (pref: ThemePref) => void;
  onReset: () => void;
};

export default function Hud({ caption, pref, onPref, onReset }: Props) {
  // fade in right away on the seated intro, not only once the camera pulls back
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(id);
  }, []);
  const enter = `transition-[opacity,transform] duration-700 ease-out ${shown ? "opacity-100 translate-y-0" : "opacity-0 translate-y-1"}`;

  return (
    <div className={`pointer-events-none absolute inset-0 select-none text-[color:var(--ink)] ${mono}`}>
      <p className={`absolute left-7 top-6 ${sub}`}>01 — Yooyoung Jeon</p>

      {/* just the mood switch, pinned to the window corner */}
      <div className={`fixed right-5 top-5 px-2 py-1.5 text-[10px] tracking-[0.16em] ${panel} ${enter}`}>
        {/* Auto follows local time (06–18 day); Day / Night pin a mood. Three words, nothing else. */}
        <div role="radiogroup" aria-label="Time of day" className="pointer-events-auto flex">
          {PREFS.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={pref === value}
              onClick={() => onPref(value)}
              className={`px-2.5 py-1 uppercase tracking-[inherit] transition-[color,opacity] duration-150 active:opacity-60 ${focus} ${
                pref === value ? "text-[color:var(--ink)] underline decoration-1 underline-offset-[6px]" : `${sub} hover:text-[color:var(--ink)]`
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* pinned to the bottom-left corner of the window, never part of the 3D view: zooming the scene can't move it.
          About 280px tall so RESET stays on screen; windows under 640px tall switch to two columns (≈170px). */}
      <div
        className={`fixed bottom-5 left-5 w-[min(360px,calc(100vw-2.5rem))] px-4 pb-2 text-[12px] tracking-[0.16em] delay-150 [@media(max-height:640px)]:w-[min(680px,calc(100vw-2.5rem))] ${panel} ${enter}`}
      >
        <ul className="[@media(max-height:640px)]:grid [@media(max-height:640px)]:grid-cols-2 [@media(max-height:640px)]:gap-x-6">
          {ROWS.map(({ keys, label }) => (
            <li key={label} className="flex items-center justify-between gap-3 whitespace-nowrap border-b border-[color:var(--ink-line)] py-[9px]">
              <span className="flex gap-1.5">
                {keys.map((k) =>
                  k === "/" ? (
                    <span key={k} className={sub}>
                      /
                    </span>
                  ) : (
                    <kbd key={k} className="border-b border-current pb-0.5 font-[inherit]">
                      {k}
                    </kbd>
                  )
                )}
              </span>
              <span className={sub}>{label}</span>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={onReset}
          className={`pointer-events-auto mt-1 flex w-full items-center justify-between py-1 text-left uppercase tracking-[inherit] transition-opacity hover:opacity-60 ${focus}`}
        >
          <span className="border-b border-[color:var(--ink)] pb-0.5">Reset / Sit mode</span>
          <kbd className={`border-b border-current pb-0.5 font-[inherit] ${sub}`}>R</kbd>
        </button>
      </div>

      {/* one-line narration after dropping off the type */}
      <div
        aria-live="polite"
        className={`absolute inset-x-0 bottom-12 flex flex-col items-center gap-4 px-6 text-center transition-opacity duration-700 ${caption ? "opacity-100" : "opacity-0"}`}
      >
        <span className="h-px w-8 bg-[color:var(--ink)]" />
        <p className="max-w-[40ch] font-serif text-[22px] normal-case italic leading-snug tracking-normal text-[color:var(--ink)] text-balance">
          {caption}
        </p>
      </div>
    </div>
  );
}
