import * as THREE from "three";
import { FontLoader, type FontData } from "three/examples/jsm/loaders/FontLoader.js";
import { TextGeometry } from "three/examples/jsm/geometries/TextGeometry.js";
// Anton (SIL OFL, see fonts/LICENSE-anton-OFL.txt), converted to typeface JSON: A–Z, digits and basic punctuation.
import antonJson from "./fonts/anton_regular.typeface.json";

type V3 = [number, number, number];
export type Zone = "PLAN" | "SECTION" | "ELEVATION" | "FLOOR";

/** Two-tier base under the text. There is no floor below it: stepping off the outer edge drops into the void. */
const TIER = 1.6;
export const PLINTH_TOP = 3.0;
const PILLAR_FACE_X = -2.4; // the corner pillar's front face; section + elevation text stand on this plane
const BACK_X = -7;
/** Room around the type, scaled up so the character never disappears behind a letter in the diagonal view. */
/**
 * Letters are set edge to edge with a fixed clear gap, so every pair of neighbours leaves a corridor the
 * character (0.7 wide) can walk through; spaces between words open wider.
 */
const LETTER_GAP = 1.2;
const WORD_GAP = 3.4;
const PLAN_START = 3; // first plan letter, x
const PLAN_HALF = { lower: 9, upper: 6.8 }; // tier half-widths across the plan (z)
const SECTION_START = 10; // section text ends this far along +z, clear of the plan base
const SECTION_FRONT = { lower: 6.6, upper: 4 }; // tier extent toward +x in front of the standing letters
const PILLAR_Z = { min: -6, max: PLAN_HALF.upper };
/** How tall the flat letters stand: one plain jump (peak ≈1.8) clears it with room to land. */
export const LETTER_HEIGHT = 1.4;
/** Cap height of all three lines: big enough to read at the widest view. */
const TYPE_SIZE = 3.9;

export type Theme = "DAY" | "NIGHT";
export type Surface = "baseLower" | "baseUpper" | "wall";

/**
 * Two moods for the same architecture. Each level reads apart from the one it sits on, and the letters are
 * tone-on-tone: a top and a wall from one colour family, split by a fine edge line.
 */
export const PALETTE: Record<
  Theme,
  { floor: string; grid: string; edge: string; letterTop: string; letterSide: string; letterEdge: string } & Record<Surface, string>
> = {
  DAY: {
    floor: "#e3e6eb",
    grid: "#b0b7c0",
    baseLower: "#d8dce2",
    baseUpper: "#eaecef",
    wall: "#e0e3e8",
    edge: "#7a828c",
    letterTop: "#111317",
    letterSide: "#a5acb7", // light-to-mid grey: clearly off the pale floor and the black tops, never heavy
    letterEdge: "#7b8390",
  },
  NIGHT: {
    floor: "#0a0c10",
    grid: "#262b35",
    baseLower: "#13161c",
    baseUpper: "#191d25",
    wall: "#161a21",
    edge: "#383f4c",
    letterTop: "#f4f6fa",
    letterSide: "#c2c9d4",
    letterEdge: "#8e96a4",
  },
};

/** Local time decides the mood: 06:00–18:00 is day, the rest is night. */
export const themeAt = (hour: number): Theme => (hour >= 6 && hour < 18 ? "DAY" : "NIGHT");
/** Heights of the surfaces things rest on (contact shadows are laid on each). */
export const LEVELS = { floor: 0, lowerTier: TIER, upperTier: PLINTH_TOP };

const FONTS = { anton: antonJson };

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
  // lies flat on the plan base, reads along +x, cap face up
  { zone: "PLAN", text: "CRAFTING INTERACTION", font: "anton", size: TYPE_SIZE, depth: LETTER_HEIGHT, read: [1, 0, 0], up: [0, 0, -1], anchor: (_w, h) => [PLAN_START, PLINTH_TOP, h / 2] },
  // crossing sentence: stands on the section base, reads toward the corner (-z)
  { zone: "SECTION", text: "OBSERVING HUMANS", font: "anton", size: TYPE_SIZE, depth: 1.4, read: [0, 0, -1], up: [0, 1, 0], anchor: (w) => [PILLAR_FACE_X, PLINTH_TOP, SECTION_START + w] },
  // name: climbs the corner pillar, reads upward
  {
    zone: "ELEVATION",
    text: "YOOYOUNG JEON",
    font: "anton",
    size: TYPE_SIZE,
    depth: 1.4,
    read: [0, 1, 0],
    up: [0, 0, 1],
    anchor: (_w, h) => [PILLAR_FACE_X, PLINTH_TOP + 1.5, (PILLAR_Z.min + PILLAR_Z.max) / 2 - h / 2],
  },
];

/** The intro seat: front edge of this character on the plan text. */
const SEAT = { char: "E", occurrence: 1 };

/** One letter: its own geometry and collider, offset along the reading direction inside its block. */
export type Glyph = { geometry: THREE.BufferGeometry; offset: number; outlines: THREE.Vector2[][] };
/** A collider box in the glyph's local frame: centre and half extents, extruded through the letter's depth. */
export type Solid = { x: number; y: number; hx: number; hy: number };
export type TextBlock = {
  zone: Zone;
  glyphs: Glyph[];
  position: THREE.Vector3;
  rotation: THREE.Euler;
  width: number; // along the reading direction
  height: number; // glyph height
  depth: number; // extrusion
  solids: Solid[]; // collider boxes for the whole line, in the block's local frame
  climbable: boolean; // letters standing against a wall can be climbed; ones lying on the floor cannot
};
export type Box = { min: V3; max: V3; surface: Surface };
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
  };

  const measured = SPECS.map((spec) => {
    const font = fonts[spec.font];
    // lay letters out one by one so spacing is ours to set (TextGeometry has no letter-spacing)
    const glyphs: (Glyph & { center: number })[] = [];
    const bounds = new THREE.Box3();
    let cursor = 0; // where the next letter's left edge goes
    for (const ch of spec.text) {
      if (!ch.trim()) {
        cursor += WORD_GAP - LETTER_GAP;
        continue;
      }
      // groups: 0 = caps (charcoal faces), 1 = extruded sides
      const geometry = new TextGeometry(ch, { font, size: spec.size, depth: spec.depth, curveSegments: 6, bevelEnabled: false });
      geometry.computeBoundingBox();
      const b = geometry.boundingBox!;
      const offset = cursor - b.min.x;
      bounds.expandByPoint(new THREE.Vector3(offset + b.min.x, b.min.y, 0)).expandByPoint(new THREE.Vector3(offset + b.max.x, b.max.y, 0));
      glyphs.push({ geometry, offset, center: offset + (b.min.x + b.max.x) / 2, outlines: font.generateShapes(ch, spec.size).map((shape) => shape.getPoints(8)) });
      cursor = offset + b.max.x + LETTER_GAP;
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
      depth: spec.depth,
      // sealed letter by letter: holes inside a letter close up, the corridors between letters stay open
      solids: glyphs.flatMap((g) => solidsFor(g.outlines.map((poly) => poly.map((pt) => new THREE.Vector2(pt.x + g.offset, pt.y - bounds.min.y))))),
      climbable: spec.zone !== "PLAN",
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
    { min: [BACK_X, 0, -PLAN_HALF.lower], max: [planEnd + 7, TIER, PLAN_HALF.lower], surface: "baseLower" },
    { min: [BACK_X, TIER, -PLAN_HALF.upper], max: [planEnd + 5.5, PLINTH_TOP, PLAN_HALF.upper], surface: "baseUpper" },
    // section: two tiers along +z, plus a backing panel behind the standing letters
    { min: [BACK_X, 0, PLAN_HALF.lower], max: [SECTION_FRONT.lower, TIER, sectionEnd + 5.5], surface: "baseLower" },
    { min: [BACK_X, TIER, PLAN_HALF.upper], max: [SECTION_FRONT.upper, PLINTH_TOP, sectionEnd + 4], surface: "baseUpper" },
    { min: [BACK_X, PLINTH_TOP, PLAN_HALF.upper], max: [PILLAR_FACE_X, PLINTH_TOP + section.height + 1.2, sectionEnd + 4], surface: "wall" },
    // corner pillar carrying the elevation text
    { min: [BACK_X, PLINTH_TOP, PILLAR_Z.min], max: [PILLAR_FACE_X, elevationTop + 3, PILLAR_Z.max], surface: "wall" },
  ];

  const labels: Layout["labels"] = [
    { zone: "PLAN", axis: "X", position: [planEnd + 7, 0.6, PLAN_HALF.lower] },
    { zone: "SECTION", axis: "Z", position: [BACK_X, PLINTH_TOP + section.height + 1.2, sectionEnd + 4] },
    { zone: "ELEVATION", axis: "Y", position: [PILLAR_FACE_X, elevation.position.y + elevation.width * 0.7, PILLAR_Z.min] },
  ];

  const bounds = new THREE.Box3();
  for (const p of plinths) bounds.expandByPoint(new THREE.Vector3(...p.min)).expandByPoint(new THREE.Vector3(...p.max));
  const center = bounds.getCenter(new THREE.Vector3()).setY(elevationTop * 0.56);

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

const CELL = 0.2; // collider grid: fine enough that the boxes hug each letter's outline
const SEAL = 3; // cells (0.6 m): gaps and notches narrower than twice this are filled in

/**
 * Solid cuboids for one letter. The outline is sampled on a grid, then closed (grown and shrunk back by SEAL
 * cells) so counters and narrow notches (O, A, R, D, the arms of E…) become solid — nothing the character could
 * drop into and get wedged in. The filled cells are merged into as few rectangles as possible.
 */
function solidsFor(outlines: THREE.Vector2[][]): Solid[] {
  const pts = outlines.flat();
  const minX = Math.min(...pts.map((p) => p.x)) - SEAL * CELL;
  const minY = Math.min(...pts.map((p) => p.y)) - SEAL * CELL;
  const nx = Math.ceil((Math.max(...pts.map((p) => p.x)) + SEAL * CELL - minX) / CELL);
  const ny = Math.ceil((Math.max(...pts.map((p) => p.y)) + SEAL * CELL - minY) / CELL);
  // even-odd over every contour: holes stay holes here, closing fills them
  const inside = (x: number, y: number) => {
    let hit = false;
    for (const poly of outlines) {
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i];
        const b = poly[j];
        if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
      }
    }
    return hit;
  };
  let grid = Array.from({ length: ny }, (_, j) => Array.from({ length: nx }, (_, i) => inside(minX + (i + 0.5) * CELL, minY + (j + 0.5) * CELL)));
  const morph = (src: boolean[][], grow: boolean) =>
    src.map((row, j) =>
      row.map((_, i) => {
        for (let dj = -SEAL; dj <= SEAL; dj++)
          for (let di = -SEAL; di <= SEAL; di++) {
            const v = src[j + dj]?.[i + di] ?? false;
            if (grow ? v : !v) return grow;
          }
        return !grow;
      })
    );
  grid = morph(morph(grid, true), false);

  // greedy rectangles: grow right along the row, then up while the whole span stays filled
  const solids: Solid[] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (!grid[j][i]) continue;
      let w = 1;
      while (i + w < nx && grid[j][i + w]) w++;
      let h = 1;
      while (j + h < ny && grid[j + h].slice(i, i + w).every(Boolean)) h++;
      for (let y = j; y < j + h; y++) for (let x = i; x < i + w; x++) grid[y][x] = false;
      solids.push({ x: minX + (i + w / 2) * CELL, y: minY + (j + h / 2) * CELL, hx: (w * CELL) / 2, hy: (h * CELL) / 2 });
    }
  }
  return solids;
}

/** Which part of the structure a point is over (for the HUD). */
export function zoneAt(x: number, y: number, z: number): Zone {
  if (x < PILLAR_FACE_X + 0.5 && z < PILLAR_Z.max && y > PLINTH_TOP + 1) return "ELEVATION";
  if (y < 0.95) return "FLOOR"; // below the lower tier: off the structure
  if (z > PLAN_HALF.lower && x < SECTION_FRONT.lower + 1) return "SECTION";
  if (Math.abs(z) <= PLAN_HALF.lower) return "PLAN";
  return "FLOOR";
}
