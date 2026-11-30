import type { CompassRefs } from "./PointerInput";

/**
 * Pointer-following wireframe cube. The letter inside is the bearing from the character to the pointer
 * (N / E / S / W), so holding and dragging shows where the character will head. Position and letter are
 * written directly by PointerInput through refs, so moving the mouse never re-renders React.
 * Drawn in white with difference blending: it reads light on the dark floor and dark on the white letter tops.
 */
export default function Compass({ refs, hint }: { refs: CompassRefs; hint: boolean }) {
  return (
    <div
      ref={refs.root}
      aria-hidden
      className="pointer-events-none fixed left-0 top-0 z-20 opacity-0 mix-blend-difference transition-opacity duration-200"
      style={{ willChange: "transform" }}
    >
      <div className="relative -translate-x-1/2 -translate-y-1/2">
        <svg width="44" height="44" viewBox="0 0 44 44" fill="none" stroke="#fff" strokeWidth="1.2" strokeLinejoin="round">
          <path d="M22 3 39 12.5v19L22 41 5 31.5v-19Z" />
          <path d="M22 22 5 12.5M22 22l17-9.5" />
          <path d="M22 22v19" />
          <path d="M22 22V3M22 22 5 31.5M22 22l17 9.5" strokeDasharray="2 2.5" strokeWidth="0.8" />
        </svg>
        <span
          ref={refs.letter}
          className="absolute inset-0 grid place-items-center pt-0.5 font-[family-name:var(--font-geist-sans)] text-[13px] font-black leading-none text-white"
        >
          N
        </span>
      </div>
      <p
        className={`absolute left-6 top-5 whitespace-nowrap border-b border-white pb-1.5 font-[family-name:var(--font-geist-mono)] text-[11px] uppercase tracking-[0.2em] text-white transition-opacity duration-300 ${hint ? "opacity-100" : "opacity-0"}`}
      >
        Hold and drag to walk
      </p>
    </div>
  );
}
