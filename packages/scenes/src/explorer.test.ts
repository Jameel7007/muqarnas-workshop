import { describe, expect, it } from 'vitest';
import { BufferGeometry, Float32BufferAttribute, PerspectiveCamera, Vector3 } from 'three';
import { explorerLight, nearestCell, poseFor, slicePlane, tierLevel } from './explorer.js';

const cameraFor = (w: number, h: number, fov: number, safe = { x: 1, y: 1 }) => {
  const camera = new PerspectiveCamera(fov, w / h, 0.1, 500);
  camera.up.set(0, 0, 1);
  camera.userData.safe = safe;
  return camera;
};

describe('explorer views', () => {
  it('keeps the walls outside the picture when you stand beneath', () => {
    for (const camera of [
      cameraFor(1440, 810, 44),
      cameraFor(390, 664, 78, { x: 1, y: 0.55 }),
      cameraFor(1280, 720, 52, { x: 0.72, y: 0.9 }),
    ]) {
      const { position, target } = poseFor('beneath', camera);
      expect(position.z).toBeLessThan(0);
      expect(target.z).toBeGreaterThan(0);
      const safe = camera.userData.safe as { x: number; y: number };
      const tan = Math.tan((camera.fov * Math.PI) / 360);
      // the widest thing in frame, where the walls begin, is inside the walls
      expect(-position.z * tan * (2 - safe.y)).toBeLessThan(11.95);
      expect(-position.z * tan * camera.aspect * (2 - safe.x)).toBeLessThan(11.95);
    }
  });

  it('steps back from outside when panels take more of the screen', () => {
    const free = poseFor('outside', cameraFor(1280, 720, 44));
    const crowded = poseFor('outside', cameraFor(1280, 720, 44, { x: 1, y: 0.5 }));
    expect(crowded.position.distanceTo(crowded.target)).toBeGreaterThan(
      free.position.distanceTo(free.target),
    );
  });

  it('looks steeply down over the tiers from above', () => {
    const { position, target } = poseFor('above', cameraFor(1280, 720, 44));
    const down = position.clone().sub(target).normalize();
    expect(down.z).toBeGreaterThan(0.85);
  });
});

describe('the slice', () => {
  it('is closed at zero and passes through the crown at halfway', () => {
    expect(slicePlane(0, new Vector3(30, 0, 10))).toBeNull();
    const half = slicePlane(0.5, new Vector3(30, 0, 10))!;
    expect(half.distanceToPoint(new Vector3(0, 0, 20))).toBeCloseTo(0, 6);
  });

  it("cuts from the visitor's own side", () => {
    for (const viewer of [
      new Vector3(40, 3, 9),
      new Vector3(-40, 3, 9),
      new Vector3(2, 40, 9),
      new Vector3(2, -40, 9),
    ]) {
      const plane = slicePlane(0.5, viewer)!;
      expect(plane.distanceToPoint(viewer)).toBeLessThan(0);
      expect(plane.distanceToPoint(viewer.clone().negate())).toBeGreaterThan(0);
    }
  });
});

describe('tiers and light', () => {
  it('raises whole tiers in order', () => {
    const at3 = tierLevel(3);
    expect([1, 2, 3, 4, 17].map(at3)).toEqual([1, 1, 1, 0, 0]);
    expect(tierLevel(2.25)(3)).toBeCloseTo(0.25);
    expect(tierLevel(0)(1)).toBe(0);
  });

  it('puts the sun where the slider says, always below the horizon', () => {
    for (const view of ['beneath', 'outside', 'above'] as const) {
      const state = explorerLight(view, 200);
      expect(state.sun.azimuthDeg).toBe(200);
      expect(state.sun.elevationDeg).toBeLessThan(0);
    }
  });
});

describe('tapping between cells', () => {
  it('means the nearest cell, never a joint', () => {
    const geometry = new BufferGeometry();
    const tri = (x: number) => [x, 0, 0, x + 0.1, 0, 0, x, 0.1, 0];
    geometry.setAttribute(
      'position',
      new Float32BufferAttribute([...tri(0), ...tri(5), ...tri(2)], 3),
    );
    const vault = { rig: { geometry }, tris: [{ cell: 4 }, { cell: 9 }, { cell: -1 }] };
    expect(nearestCell(vault as never, new Vector3(2, 0, 0))).toBe(4);
    expect(nearestCell(vault as never, new Vector3(4, 0, 0))).toBe(9);
  });
});
