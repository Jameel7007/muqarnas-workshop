import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { nearestToward, tierColour } from './plan-map.js';
import { FACES_FILE, READING_KEYS, type FacesFile } from './recipe.js';
import { makeCellTable } from './vaults.js';

describe('moving through the drawing with arrow keys', () => {
  const grid = [
    [0, 0],
    [1, 0],
    [2, 0],
    [0, 1],
    [1, 1],
  ] as const;

  it('steps to the neighbour in that direction', () => {
    expect(nearestToward(grid, 0, [1, 0])).toBe(1);
    expect(nearestToward(grid, 1, [1, 0])).toBe(2);
    expect(nearestToward(grid, 1, [0, 1])).toBe(4);
    expect(nearestToward(grid, 4, [-1, 0])).toBe(3);
  });

  it('stays put at the edge', () => {
    expect(nearestToward(grid, 2, [1, 0])).toBe(2);
  });
});

describe('the height colours', () => {
  it('get darker with every tier', () => {
    const light = (c: string) =>
      c
        .match(/\d+/g)!
        .map(Number)
        .reduce((a, b) => a + b, 0);
    for (let tier = 2; tier <= 17; tier++) {
      expect(light(tierColour(tier, 17))).toBeLessThan(light(tierColour(tier - 1, 17)));
    }
  });
});

describe('the table behind a tapped cell', () => {
  const file = JSON.parse(
    readFileSync(fileURLToPath(new URL(`../public/${FACES_FILE}`, import.meta.url)), 'utf8'),
  ) as FacesFile;
  const table = makeCellTable(file);

  it('finds the drawing piece for a cell and the cell for a piece', () => {
    for (const key of READING_KEYS) {
      for (let cell = 0; cell < 632; cell++) {
        const placed = table.placedOf(key, cell)!;
        expect(table.cellOf(key, placed)).toBe(cell);
      }
    }
  });

  it('counts the same differences from either side, and none with itself', () => {
    for (const a of READING_KEYS) {
      expect(table.different(a, a).size).toBe(0);
      for (const b of READING_KEYS) {
        expect(table.different(a, b).size).toBe(table.different(b, a).size);
        if (a !== b) expect(table.different(a, b).size).toBeGreaterThan(100);
      }
    }
  });
});
