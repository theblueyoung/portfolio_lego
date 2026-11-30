import type { Zone } from "./typography";
import type { Mode } from "./Player";

const ROWS: { keys: string[]; label: string }[] = [
  { keys: ["Drag"], label: "Hold to walk" },
  { keys: ["W", "A", "S", "D", "/", "↑", "←", "↓", "→"], label: "Walk" },
  { keys: ["⇧ Shift"], label: "Hold to run" },
  { keys: ["Space"], label: "Jump · Grab" },
  { keys: ["G"], label: "Gravity" },
  { keys: ["Scroll"], label: "Zoom" },
];

const MODE_LABEL: Record<Mode, string> = { SEATED: "Seated", EXPLORE: "Explore", HANGING: "Hanging" };
const AXIS: Record<Zone, string> = { PLAN: "X", SECTION: "Z", ELEVATION: "Y", FLOOR: "—" };
const mono = "font-[family-name:var(--font-geist-mono)] text-[11px] uppercase tracking-[0.18em]";

type Props = { cosmic: boolean; zone: Zone; mode: Mode; caption: string | null; onReset: () => void };

export default function Hud({ cosmic, zone, mode, caption, onReset }: Props) {
  return (
    <div className={`pointer-events-none absolute inset-0 select-none text-neutral-100 ${mono}`}>
      <p className="absolute left-7 top-6 text-neutral-400">01 — Yooyoung Jeon</p>

      <dl className="absolute right-8 top-7 grid grid-cols-[auto_auto] gap-x-5 gap-y-2.5 text-right" aria-live="polite">
        <dt className="text-neutral-400">Mode</dt>
        <dd>{MODE_LABEL[mode]}</dd>
        <dt className="text-neutral-400">Axis</dt>
        <dd className="tabular-nums">
          {zone} <span className="ml-1 text-neutral-400">{AXIS[zone]}</span>
        </dd>
        <dt className="text-neutral-400">Gravity</dt>
        <dd className="border-b border-neutral-100 pb-1 tabular-nums">
          G −Y <span className="ml-1">{cosmic ? "3.5" : "20"}</span>
          <span className="ml-2 text-neutral-400">{cosmic ? "Cosmic" : "Earth"}</span>
        </dd>
      </dl>

      <div className="absolute bottom-10 left-10 w-[min(320px,calc(100vw-5rem))]">
        <ul className="border-t border-neutral-100">
          {ROWS.map(({ keys, label }) => (
            <li key={label} className="flex items-center justify-between border-b border-white/15 py-3">
              <span className="flex gap-2">
                {keys.map((k) =>
                  k === "/" ? (
                    <span key={k} className="text-neutral-400">
                      /
                    </span>
                  ) : (
                    <kbd key={k} className="border-b border-current pb-0.5 font-[inherit]">
                      {k}
                    </kbd>
                  )
                )}
              </span>
              <span className="text-neutral-400">{label}</span>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={onReset}
          className="pointer-events-auto mt-4 flex w-full items-center justify-between py-1 text-left uppercase tracking-[inherit] text-neutral-100 transition-opacity hover:opacity-60 focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-neutral-100"
        >
          <span className="border-b border-neutral-100 pb-0.5">Reset / Sit mode</span>
          <kbd className="border-b border-current pb-0.5 font-[inherit] text-neutral-400">R</kbd>
        </button>
      </div>

      {/* one-line narration after dropping off the type */}
      <div
        aria-live="polite"
        className={`absolute inset-x-0 bottom-12 flex flex-col items-center gap-4 px-6 text-center transition-opacity duration-700 ${caption ? "opacity-100" : "opacity-0"}`}
      >
        <span className="h-px w-8 bg-neutral-100" />
        <p className="max-w-[40ch] font-serif text-[22px] normal-case italic leading-snug tracking-normal text-neutral-100 text-balance">
          {caption}
        </p>
      </div>
    </div>
  );
}
