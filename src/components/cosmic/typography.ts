import * as THREE from "three";
import { FontLoader, type FontData } from "three/examples/jsm/loaders/FontLoader.js";
import { TextGeometry } from "three/examples/jsm/geometries/TextGeometry.js";
// Both fonts are SIL OFL, converted to typeface JSON with only the glyphs used here (see fonts/LICENSE-*.txt).
// Adding a new character to the text means re-running the conversion for that font.
import antonJson from "./fonts/anton_regular.typeface.json";
import hangulJson from "./fonts/blackhansans_subset.typeface.json";

type V3 = [number, number, number];
export type Zone = "PLAN" | "SECTION" | "ELEVATION" | "FLOOR";

/** Two-tier base under the text. There is no floor below it: stepping off the outer edge drops into the void. */
const TIER = 1.6;
export const PLINTH_TOP = 3.0;
const PILLAR_FACE_X = -2.4; // the corner pillar's front face; section + elevation text stand on this plane
const BACK_X = -7;
/** Room around the type, scaled up so the character never disappears behind a letter in the diagonal view. */
const SPACING = 1.3; // glyph advance multiplier inside a word: letters sit close and read as one solid piece
const WORD_SPACING = 4.7; // spaces open up more, so the gap between words stays as wide as before
const PLAN_START = 3; // first plan letter, x
const PLAN_HALF = { lower: 9, upper: 6.8 }; // tier half-widths across the plan (z)
const SECTION_START = 10; // section text ends this far along +z, clear of the plan base
const SECTION_FRONT = { lower: 6.6, upper: 4 }; // tier extent toward +x in front of the standing letters
const PILLAR_Z = { min: -6, max: PLAN_HALF.upper };

/**
 * Dark value scale: every level reads apart from the one it sits on.
 * floor < lower tier < upper tier < letter sides, plus grey hairline edges and bright letter tops that carry the text.
 */
export const TONE = {
  floor: "#0a0c10",
  grid: "#262b35",
  baseLower: "#13161c",
  baseUpper: "#191d25",
  wall: "#161a21",
  edge: "#383f4c",
  letterSide: "#222732",
  letterTop: "#f2f4f8",
};
/** Heights of the surfaces things rest on (contact shadows are laid on each). */
export const LEVELS = { floor: 0, lowerTier: TIER, upperTier: PLINTH_TOP };

const FONTS = { anton: antonJson, hangul: hangulJson };

/**
 * One block per drawing axis. `read` is the reading direction, `up` the glyph-up direction;
 * the letter's charcoal face points along read × up. `anchor(w, h)` places the text's local origin.
 */
const SPECS: {
  zone: Exclude<Zone, "FLOOR">;
  text: string;
  font: keyof typeof FONTS;
  size: number;
  depth: number;
  read: V3;
  up: V3;
  anchor: (w: number, h: number) => V3;
}[] = [
  // main sentence: lies flat on the plan base, reads along +x, charcoal face up
  { zone: "PLAN", text: "UX UI AND INTERACTION", font: "anton", size: 3.4, depth: 1.6, read: [1, 0, 0], up: [0, 0, -1], anchor: (_w, h) => [PLAN_START, PLINTH_TOP, h / 2] },
  // crossing sentence: stands on the section base, reads toward the corner (-z)
  { zone: "SECTION", text: "무궁화 삼천리", font: "hangul", size: 3.8, depth: 1.4, read: [0, 0, -1], up: [0, 1, 0], anchor: (w) => [PILLAR_FACE_X, PLINTH_TOP, SECTION_START + w] },
  // name: climbs the corner pillar, reads upward
  {
    zone: "ELEVATION",
    text: "YOOYOUNG JEON",
    font: "anton",
    size: 3.4,
    depth: 1.4,
    read: [0, 1, 0],
    up: [0, 0, 1],
    anchor: (_w, h) => [PILLAR_FACE_X, PLINTH_TOP + 1.5, (PILLAR_Z.min + PILLAR_Z.max) / 2 - h / 2],
  },
];

/** The intro seat: front edge of this character on the plan text. */
const SEAT = { char: "E", occurrence: 1 };

/** One letter: its own geometry and collider, offset along the reading direction inside its block. */
export type Glyph = { geometry: THREE.BufferGeometry; offset: number };
export type TextBlock = {
  zone: Zone;
  glyphs: Glyph[];
  position: THREE.Vector3;
  rotation: THREE.Euler;
  width: number; // along the reading direction
  height: number; // glyph height
};
export type Box = { min: V3; max: V3; tone: string };
export type Layout = {
  blocks: TextBlock[];
  plinths: Box[];
  labels: { zone: Zone; axis: string; position: V3 }[];
  center: THREE.Vector3; // middle of the whole structure, used by the wide camera
  extent: { min: V3; max: V3 }; // plan footprint of the whole base
  seat: { position: V3; yaw: number }; // capsule centre + facing for the seated intro
};

let cache: Layout | null = null;

/** Built once; letters, base, seat and labels all share the measured text sizes. */
export function getLayout(): Layout {
  if (cache) return cache;
  const loader = new FontLoader();
  const fonts = {
    anton: loader.parse(FONTS.anton as unknown as FontData),
    hangul: loader.parse(FONTS.hangul as unknown as FontData),
  };

  const measured = SPECS.map((spec) => {
    const font = fonts[spec.font];
    const scale = spec.size / font.data.resolution;
    // lay letters out one by one so spacing is ours to set (TextGeometry has no letter-spacing)
    const glyphs: (Glyph & { center: number })[] = [];
    const bounds = new THREE.Box3();
    let advance = 0;
    for (const ch of spec.text) {
      const data = font.data.glyphs[ch];
      if (ch.trim()) {
        // groups: 0 = caps (charcoal faces), 1 = extruded sides
        const geometry = new TextGeometry(ch, { font, size: spec.size, depth: spec.depth, curveSegments: 6, bevelEnabled: false });
        geometry.computeBoundingBox();
        const b = geometry.boundingBox!;
        bounds.expandByPoint(new THREE.Vector3(advance + b.min.x, b.min.y, 0)).expandByPoint(new THREE.Vector3(advance + b.max.x, b.max.y, 0));
        glyphs.push({ geometry, offset: advance, center: advance + ((data.x_min + data.x_max) / 2) * scale });
      }
      advance += data.ha * scale * (ch.trim() ? SPACING : WORD_SPACING);
    }
    // shift so the block's local origin is its bottom-left corner
    for (const g of glyphs) {
      g.geometry.translate(0, -bounds.min.y, 0);
      g.offset -= bounds.min.x;
      g.center -= bounds.min.x;
    }
    const width = bounds.max.x - bounds.min.x;
    const height = bounds.max.y - bounds.min.y;

    const r = new THREE.Vector3(...spec.read);
    const u = new THREE.Vector3(...spec.up);
    const basis = new THREE.Matrix4().makeBasis(r, u, new THREE.Vector3().crossVectors(r, u));
    const block: TextBlock = {
      zone: spec.zone,
      glyphs,
      position: new THREE.Vector3(...spec.anchor(width, height)),
      rotation: new THREE.Euler().setFromRotationMatrix(basis),
      width,
      height,
    };
    return { spec, glyphs, baseline: bounds.min.y, block };
  });
  const blocks = measured.map((m) => m.block);
  const [plan, section, elevation] = blocks;
  const planEnd = PLAN_START + plan.width;
  const sectionEnd = SECTION_START + section.width;
  const elevationTop = elevation.position.y + elevation.width;

  const plinths: Box[] = [
    // plan: two stepped tiers running along +x
    { min: [BACK_X, 0, -PLAN_HALF.lower], max: [planEnd + 7, TIER, PLAN_HALF.lower], tone: TONE.baseLower },
    { min: [BACK_X, TIER, -PLAN_HALF.upper], max: [planEnd + 5.5, PLINTH_TOP, PLAN_HALF.upper], tone: TONE.baseUpper },
    // section: two tiers along +z, plus a backing panel behind the standing letters
    { min: [BACK_X, 0, PLAN_HALF.lower], max: [SECTION_FRONT.lower, TIER, sectionEnd + 5.5], tone: TONE.baseLower },
    { min: [BACK_X, TIER, PLAN_HALF.upper], max: [SECTION_FRONT.upper, PLINTH_TOP, sectionEnd + 4], tone: TONE.baseUpper },
    { min: [BACK_X, PLINTH_TOP, PLAN_HALF.upper], max: [PILLAR_FACE_X, PLINTH_TOP + section.height + 1.2, sectionEnd + 4], tone: TONE.wall },
    // corner pillar carrying the elevation text
    { min: [BACK_X, PLINTH_TOP, PILLAR_Z.min], max: [PILLAR_FACE_X, elevationTop + 3, PILLAR_Z.max], tone: TONE.wall },
  ];

  const labels: Layout["labels"] = [
    { zone: "PLAN", axis: "X", position: [planEnd + 7, 0.6, PLAN_HALF.lower] },
    { zone: "SECTION", axis: "Z", position: [BACK_X, PLINTH_TOP + section.height + 1.2, sectionEnd + 4] },
    { zone: "ELEVATION", axis: "Y", position: [PILLAR_FACE_X, elevation.position.y + elevation.width * 0.7, PILLAR_Z.min] },
  ];

  const bounds = new THREE.Box3();
  for (const p of plinths) bounds.expandByPoint(new THREE.Vector3(...p.min)).expandByPoint(new THREE.Vector3(...p.max));
  const center = bounds.getCenter(new THREE.Vector3()).setY(elevationTop * 0.32);

  // seat: on top of the chosen plan letter, just inside its front (+z) edge, facing out over the drop
  const planText = measured[0].spec.text.replace(/\s/g, "");
  let index = -1;
  for (let n = 0; n < SEAT.occurrence; n++) index = planText.indexOf(SEAT.char, index + 1);
  const seatX = plan.position.x + measured[0].glyphs[index].center;
  const frontEdgeZ = plan.position.z + measured[0].baseline; // glyph baseline → world z (up is -z)
  const seat = { position: [seatX, PLINTH_TOP + measured[0].spec.depth + 0.8, frontEdgeZ - 0.3] as V3, yaw: 0 };

  const extent = { min: bounds.min.toArray() as V3, max: bounds.max.toArray() as V3 };
  cache = { blocks, plinths, labels, center, extent, seat };
  return cache;
}

/** Which part of the structure a point is over (for the HUD). */
export function zoneAt(x: number, y: number, z: number): Zone {
  if (x < PILLAR_FACE_X + 0.5 && z < PILLAR_Z.max && y > PLINTH_TOP + 1) return "ELEVATION";
  if (y < 0.95) return "FLOOR"; // below the lower tier: off the structure
  if (z > PLAN_HALF.lower && x < SECTION_FRONT.lower + 1) return "SECTION";
  if (Math.abs(z) <= PLAN_HALF.lower) return "PLAN";
  return "FLOOR";
}
