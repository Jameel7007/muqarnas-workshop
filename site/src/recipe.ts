import { Iso, type Pt } from '@muqarnas/plan';
import type { TierSolution } from '@muqarnas/lift';
import { hashParams } from '@muqarnas/render';

/**
 * The one recipe for every reading — shared verbatim by the live site,
 * the prebake build script, and the fixture test, so all three always
 * mean the same vault. Every knob that shapes the baked output is in
 * PREBAKE_PARAMS, and its hash is embedded in the assets: change a knob
 * and stale files reject themselves.
 */

export const PREBAKE_PARAMS = {
  lift: { arcSegments: 4, rampSegments: 2, openCentreRadius: 4.3 },
  ao: { rays: 40, maxDistance: 7, seed: 1427 },
  // graphReach targets for the two the story stages; c and d are the
  // solver's remaining pair, in the order it returns them
  readings: { a: 17, b: 18, c: 16, d: 16 },
} as const;

export const RECIPE_HASH = hashParams(PREBAKE_PARAMS);

export const READING_KEYS = ['a', 'b', 'c', 'd'] as const;
export type ReadingKey = (typeof READING_KEYS)[number];

export const BAKED_FILES: Record<ReadingKey, string> = {
  a: 'baked/reading-a.bin',
  b: 'baked/reading-b.bin',
  c: 'baked/reading-c.bin',
  d: 'baked/reading-d.bin',
};

/** What each cell of each reading is: the explorer's index from vault to plan. */
export const FACES_FILE = 'baked/faces.json';

/** One row per solved face: [index into plan.placed, 1 = cell / 0 = connector, tier]. */
export type FaceRow = readonly [placed: number, cell: 0 | 1, tier: number];

export interface FacesFile {
  readonly hash: number;
  readonly readings: Record<ReadingKey, { readonly tiers: number; readonly faces: readonly FaceRow[] }>;
}

export function faceRows(solution: TierSolution): FaceRow[] {
  return solution.faces.map((f) => [f.placedIndex, f.type === 'cell' ? 1 : 0, f.tier]);
}

export const PLATE_SYMMETRIES = [0, 2, 4, 6].flatMap((k) => [
  Iso.rotation(k),
  Iso.reflection(2).then(Iso.rotation(k)),
]);

export const openCentre = (a: Pt, b: Pt): boolean => {
  const [ax, ay] = a.toNumbers();
  const [bx, by] = b.toNumbers();
  const r = PREBAKE_PARAMS.lift.openCentreRadius;
  return !(Math.hypot(ax, ay) < r && Math.hypot(bx, by) < r);
};

export const LIFT_OPTS = {
  arcSegments: PREBAKE_PARAMS.lift.arcSegments,
  rampSegments: PREBAKE_PARAMS.lift.rampSegments,
  closeBoundary: openCentre,
};

export function pickReadings(
  solutions: readonly TierSolution[],
): Record<ReadingKey, TierSolution> {
  const { readings } = PREBAKE_PARAMS;
  const a = solutions.find((s) => s.graphReach === readings.a) ?? solutions[0]!;
  const b =
    solutions.find((s) => s.graphReach === readings.b) ?? solutions.find((s) => s !== a) ?? a;
  const rest = solutions.filter((s) => s !== a && s !== b);
  return { a, b, c: rest[0] ?? a, d: rest[1] ?? b };
}
