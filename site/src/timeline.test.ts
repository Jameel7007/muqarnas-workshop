import { describe, expect, it } from 'vitest';
import { READING_SPEED, SETTLE, cueAt, cueSeconds, speedAt, storySeconds } from './timeline.js';

const screen = 800;
const act = { top: 1000, height: 2400, cues: [0, 0.5], words: [24, 60] };

describe('the story clock', () => {
  it('shows the last caption whose moment has come', () => {
    expect(cueAt([0, 0.3, 0.7], 0)).toBe(0);
    expect(cueAt([0, 0.3, 0.7], 0.3)).toBe(1);
    expect(cueAt([0, 0.3, 0.7], 0.99)).toBe(2);
  });

  it('never gives a caption less time than it takes to read', () => {
    act.words.forEach((words, cue) => {
      expect(cueSeconds(act, cue, screen)).toBeGreaterThanOrEqual(words / READING_SPEED + SETTLE);
    });
  });

  it('plays exactly as long as the captions ask for', () => {
    const seconds = storySeconds([act], screen);
    // walk the act at its own speed and time it
    let y = act.top;
    let t = 0;
    while (y < act.top + act.height) {
      y += speedAt([act], y, screen) * 0.01;
      t += 0.01;
    }
    expect(t).toBeCloseTo(seconds, 0);
  });

  it('keeps moving between chapters', () => {
    expect(speedAt([act], 0, screen)).toBeGreaterThan(0);
  });
});
