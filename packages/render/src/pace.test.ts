import { describe, expect, it } from 'vitest';
import {
  BoxGeometry,
  DirectionalLight,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
  Box3,
} from 'three';
import { Pace, Watch, sharpest } from './pace.js';
import { outlineFrom, tent } from './sunlight.js';

const frames = (pace: Pace, n: number, dt: number | ((density: number) => number)) => {
  let changes = 0;
  for (let i = 0; i < n; i++) {
    changes += +pace.judge(typeof dt === 'number' ? dt : dt(pace.density));
  }
  return changes;
};

describe('how finely to draw', () => {
  it('uses every dot of a phone and of a 4K screen', () => {
    expect(sharpest(3, 393, 852)).toBe(3);
    expect(sharpest(2, 1920, 1080)).toBe(2);
    expect(sharpest(1, 3840, 2160)).toBe(1);
    expect(sharpest(4, 360, 800)).toBe(3);
    // an 8K wall is not worth a stalled machine
    expect(7680 * 4320 * sharpest(1, 7680, 4320) ** 2).toBeCloseTo(1.5e7, 0);
  });

  it('climbs to the full density on a fast machine, and stays there', () => {
    const pace = new Pace(3);
    expect(pace.density).toBe(2);
    frames(pace, 600, 1 / 60);
    expect(pace.density).toBe(3);
    expect(frames(pace, 600, 1 / 60)).toBe(0);
  });

  it('settles on a slow machine instead of swinging', () => {
    // a chip that can just fill 1.6 dots to a pixel sixty times a second
    const pace = new Pace(3);
    const chip = (density: number) => Math.max(1 / 60, (density / 1.6) ** 2 / 60);
    frames(pace, 900, chip);
    const settled = pace.density;
    expect(chip(settled)).toBeLessThan(1 / 40);
    expect(settled).toBeGreaterThan(1);
    // twenty seconds hold one careful second try at most: up, and down again
    expect(frames(pace, 1200, chip)).toBeLessThanOrEqual(2);
  });

  it('never goes below a readable picture, and takes no lesson from a pause', () => {
    const pace = new Pace(2);
    frames(pace, 50, 1 / 60);
    pace.judge(9);
    expect(pace.density).toBe(2);
    frames(pace, 500, 1 / 5);
    expect(pace.density).toBeCloseTo(0.9, 9);
  });
});

describe('when to draw', () => {
  const stage = () => {
    const scene = new Scene();
    const camera = new PerspectiveCamera();
    const sun = new DirectionalLight();
    const box = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
    scene.add(sun, box);
    const watch = new Watch(scene, camera);
    watch.changed();
    return { scene, camera, sun, box, watch };
  };

  it('rests when nothing has changed', () => {
    const { watch } = stage();
    expect(watch.changed()).toBe(false);
  });

  it.each<[string, (s: ReturnType<typeof stage>) => void]>([
    ['the camera', (s) => s.camera.position.setX(1)],
    ['the field of view', (s) => { s.camera.fov = 20; s.camera.updateProjectionMatrix(); }],
    ['the sun', (s) => s.sun.position.setX(3)],
    ['the sun’s colour', (s) => s.sun.color.set(0xff0000)],
    ['a place', (s) => s.box.position.setZ(0.01)],
    ['a shape', (s) => { s.box.geometry.getAttribute('position').needsUpdate = true; }],
    ['how much of it is drawn', (s) => s.box.geometry.setDrawRange(0, 6)],
    ['a colour', (s) => s.box.material.color.set(0x00ff00)],
    ['a fade', (s) => { s.box.material.opacity = 0.5; }],
    ['something hidden', (s) => { s.box.visible = false; }],
    ['something new', (s) => s.scene.add(new Mesh(new BoxGeometry(), new MeshBasicMaterial()))],
  ])('notices %s, once', (_what, change) => {
    const s = stage();
    change(s);
    expect(s.watch.changed()).toBe(true);
    expect(s.watch.changed()).toBe(false);
  });

  it('notices what it is told about, and a drift too slow to see in one frame', () => {
    const { watch, box } = stage();
    expect(watch.changed([1])).toBe(true);
    expect(watch.changed([1])).toBe(false);
    let drawn = 0;
    for (let i = 0; i < 100; i++) {
      box.position.x += 2e-6;
      drawn += +watch.changed([1]);
    }
    expect(drawn).toBeGreaterThan(10);
    expect(drawn).toBeLessThan(40);
  });
});

describe('the sun’s shadow', () => {
  it('blends seven texels in four looks, evenly wherever the edge falls', () => {
    // each look is a blend of two neighbouring texels; spread out again, the
    // shares must follow the tent and always add up to one
    for (let s = 0; s < 1; s += 0.05) {
      const texels = new Map<number, number>();
      tent.places(s).forEach((at, i) => {
        const share = tent.shares(s)[i]!;
        const low = Math.floor(at);
        const part = at - low;
        // a look may not lean on texels outside the four pairs it stands for
        expect(low).toBeGreaterThanOrEqual(-3);
        expect(low).toBeLessThanOrEqual(3);
        texels.set(low, (texels.get(low) ?? 0) + share * (1 - part));
        texels.set(low + 1, (texels.get(low + 1) ?? 0) + share * part);
      });
      const sum = [...texels.values()].reduce((a, b) => a + b, 0);
      expect(sum).toBeCloseTo(1, 12);
      const centre = [...texels].reduce((a, [k, v]) => a + k * v, 0);
      // the blend sits on the sample point, so an edge moves as smoothly as the sun
      expect(centre).toBeCloseTo(s, 1);
    }
  });

  it('covers the building and nothing else, from any side', () => {
    const box = new Box3(new Vector3(-12, -12, 0), new Vector3(12, 12, 34));
    const target = new Vector3(0, 0, 18);
    for (let a = 0; a < 360; a += 30) {
      const way = new Vector3(Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180), -0.16);
      const sun = target.clone().addScaledVector(way.normalize(), 85);
      const f = outlineFrom(box, sun, target, new Vector3(0, 1, 0));
      const area = (f.right - f.left) * (f.top - f.bottom);
      expect(area).toBeGreaterThan(24 * 34);
      // the fixed field it replaces was 52 by 60
      expect(area).toBeLessThan((52 * 60) / 1.5);
    }
  });
});
