import { describe, expect, it } from 'vitest';
import { drawOn, inkLines } from './ink.js';

describe('drawn ink', () => {
  it('is a strip for every stroke: two corners at each end, each knowing the other end', () => {
    const lines = inkLines([0, 0, 0, 1, 0, 0]);
    const { position, toward, side } = lines.geometry.attributes as Record<string, { array: Float32Array }>;
    expect([...position!.array]).toEqual([0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0]);
    expect([...toward!.array]).toEqual([1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
    // seen from either end, a corner keeps to its own side of the stroke
    const sideways = [0, 1, 2, 3].map(
      (i) => Math.sign(toward!.array[i * 3]! - position!.array[i * 3]!) * side!.array[i]!,
    );
    expect(sideways).toEqual([1, -1, 1, -1]);
    expect([...lines.geometry.getIndex()!.array]).toEqual([0, 1, 2, 2, 1, 3]);
  });

  it('subdivides long strokes without a gap, and reveals whole strips', () => {
    const lines = inkLines([0, 0, 0, 1, 0, 0], 0.85, { maxSegmentLength: 0.25 });
    expect(lines.ends.length / 6).toBe(4);
    for (let i = 1; i < 4; i++) {
      expect([...lines.ends.slice(i * 6, i * 6 + 3)]).toEqual([...lines.ends.slice(i * 6 - 3, i * 6)]);
    }
    drawOn(lines, 0.5);
    expect(lines.geometry.drawRange.count).toBe(2 * 6);
    drawOn(lines, 2);
    expect(lines.geometry.drawRange.count).toBe(4 * 6);
  });

  it('can be used again: the same strokes, faded on their own', () => {
    const lines = inkLines([0, 0, 0, 1, 0, 0], 0.5);
    const copy = lines.again();
    expect(copy.geometry).toBe(lines.geometry);
    copy.material.opacity = 0.2;
    expect(lines.material.opacity).toBe(0.5);
  });
});
