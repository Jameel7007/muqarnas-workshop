import type { BufferGeometry, Material, Mesh } from 'three';
import { takhtPlateFull, type Plan } from '@muqarnas/plan';
import { enumerateAssignments, liftVault, type LiftedTriangle } from '@muqarnas/lift';
import {
  bakeVertexAO,
  decodeBakedReading,
  makeVaultMesh,
  toDisplayGeometry,
  vaultToGeometry,
  withPaintAttribute,
} from '@muqarnas/render';
import { RisingVaultRig } from '@muqarnas/scenes';
import {
  BAKED_FILES,
  FACES_FILE,
  LIFT_OPTS,
  PLATE_SYMMETRIES,
  PREBAKE_PARAMS,
  READING_KEYS,
  RECIPE_HASH,
  faceRows,
  pickReadings,
  type FacesFile,
  type ReadingKey,
} from './recipe.js';

/**
 * The four vaults, fetched as they are needed. The story wants the first two
 * at once; the explorer asks for the others only when somebody picks them.
 *
 * Every file carries the recipe hash it was baked with. If one is missing or
 * stale the vault is computed here instead: slower, never wrong.
 */

export interface Vault {
  readonly key: ReadingKey;
  readonly mesh: Mesh;
  readonly rig: RisingVaultRig;
  readonly tris: readonly LiftedTriangle[];
}

/** What a plan element does in one reading of the drawing. */
export interface Part {
  readonly cell: boolean;
  readonly tier: number;
}

export interface CellTable {
  /** Index into plan.placed for a tapped cell. */
  placedOf(key: ReadingKey, cell: number): number | undefined;
  /** The cell a plan element became, for lighting it up in the vault. */
  cellOf(key: ReadingKey, placed: number): number | undefined;
  part(key: ReadingKey, placed: number): Part | undefined;
  tiers(key: ReadingKey): number;
  /** Plan elements whose job or height is not the same in two readings. */
  different(a: ReadingKey, b: ReadingKey): ReadonlySet<number>;
}

export const VAULT_NAME: Record<ReadingKey, string> = {
  a: 'Vault 1',
  b: 'Vault 2',
  c: 'Vault 3',
  d: 'Vault 4',
};

export function makeCellTable(file: FacesFile): CellTable {
  const byPlaced = {} as Record<ReadingKey, Map<number, { cell: number; part: Part }>>;
  for (const key of READING_KEYS) {
    byPlaced[key] = new Map(
      file.readings[key].faces.map(([placed, isCell, tier], cell) => [
        placed,
        { cell, part: { cell: isCell === 1, tier } },
      ]),
    );
  }
  return {
    placedOf: (key, cell) => file.readings[key].faces[cell]?.[0],
    cellOf: (key, placed) => byPlaced[key].get(placed)?.cell,
    part: (key, placed) => byPlaced[key].get(placed)?.part,
    tiers: (key) => file.readings[key].tiers,
    different(a, b) {
      const out = new Set<number>();
      for (const [placed, { part }] of byPlaced[a]) {
        const there = byPlaced[b].get(placed)?.part;
        if (!there || there.cell !== part.cell || there.tier !== part.tier) out.add(placed);
      }
      return out;
    },
  };
}

export function createVaults(material: Material, onMesh: (mesh: Mesh) => void) {
  const plan: Plan = takhtPlateFull();
  const loading = new Map<ReadingKey, Promise<Vault>>();

  let solved: ReturnType<typeof pickReadings> | null = null;
  const solve = () =>
    (solved ??= pickReadings(
      enumerateAssignments(plan, { maxFreeOrbits: 20, symmetries: PLATE_SYMMETRIES }).solutions,
    ));

  // paint first: it parts the double walls a hair along their normals, and
  // the rig must snapshot the parted positions
  const finish = (key: ReadingKey, welded: BufferGeometry, tris: readonly LiftedTriangle[]) => {
    const display = toDisplayGeometry(welded);
    withPaintAttribute(display, tris);
    const rig = new RisingVaultRig(display, tris);
    const mesh = makeVaultMesh(display, material);
    mesh.visible = false;
    onMesh(mesh);
    return { key, mesh, rig, tris };
  };

  const fetchBaked = async (key: ReadingKey) => {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}${BAKED_FILES[key]}`);
      return res.ok ? decodeBakedReading(await res.arrayBuffer(), RECIPE_HASH) : null;
    } catch {
      return null;
    }
  };

  const load = (key: ReadingKey): Promise<Vault> => {
    let vault = loading.get(key);
    if (!vault) {
      vault = (async () => {
        const baked = await fetchBaked(key);
        if (baked) return finish(key, baked.welded, baked.tris);
        const lifted = liftVault(plan, solve()[key].faces, LIFT_OPTS);
        const welded = vaultToGeometry(lifted);
        await bakeVertexAO(welded, PREBAKE_PARAMS.ao);
        return finish(key, welded, lifted.tris);
      })();
      loading.set(key, vault);
    }
    return vault;
  };

  let table: Promise<CellTable> | null = null;
  const cells = (): Promise<CellTable> =>
    (table ??= (async () => {
      try {
        const res = await fetch(`${import.meta.env.BASE_URL}${FACES_FILE}`);
        const file = (await res.json()) as FacesFile;
        if (res.ok && file.hash === RECIPE_HASH) return makeCellTable(file);
      } catch {
        // fall through and work it out here
      }
      const picked = solve();
      const row = (key: ReadingKey) => {
        const faces = faceRows(picked[key]);
        return { faces, tiers: Math.max(...faces.map((f) => f[2])) };
      };
      const readings = { a: row('a'), b: row('b'), c: row('c'), d: row('d') };
      return makeCellTable({ hash: RECIPE_HASH, readings });
    })());

  return { plan, load, cells };
}

export type Vaults = ReturnType<typeof createVaults>;
