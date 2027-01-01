import { Box3, LinearFilter, Matrix4, Vector3, type DepthTexture, type DirectionalLight, type Object3D } from 'three';
import type { Mesh } from 'three';
import { Fn, float, floor, reference, renderGroup, smoothstep, texture, vec2 } from 'three/tsl';

/**
 * Shadow edges that hold up on a 4K screen.
 *
 * Two things decide how a shadow edge looks up close: how many shadow texels
 * there are to a unit of plaster, and how evenly the filter blends them. The
 * sun's map is therefore fitted to the building on stage, not to a fixed
 * field, and read through a tent seven texels wide. Three's own soft filter is
 * one texel wide, so its edge climbs in steps; its wide one takes seventeen
 * far-apart samples, so its edge comes in bands.
 */

// The seven-texel tent in sixteen looks: each look lands between four texels
// at the one place where the hardware's own blend gives all four their exact
// share. The weights are those of Ignacio Castaño's filter for The Witness.
export const tent = {
  /** Shares of the four looks along one axis, for a place s (0..1) in its texel. They add up to 1. */
  shares: (s: number) => [(6 - 5 * s) / 52, (28 - 11 * s) / 52, (17 + 11 * s) / 52, (1 + 5 * s) / 52] as const,
  /** Where each look lands, in texels from the middle one. */
  places: (s: number) =>
    [
      (4 * s - 5) / (5 * s - 6) - 3,
      (4 * s - 16) / (11 * s - 28) - 1,
      (7 * s + 5) / (11 * s + 17) + 1,
      s / (5 * s + 1) + 3,
    ] as const,
};

/* eslint-disable @typescript-eslint/no-explicit-any -- three's own types stop short of shadow filters */
export const softShadowFilter = Fn(({ depthTexture, shadowCoord, shadow }: any) => {
  // the blend between four texels is the texture unit's job
  const depth = depthTexture as DepthTexture;
  depth.magFilter = LinearFilter;
  depth.minFilter = LinearFilter;

  const size: any = (reference as any)('mapSize', 'vec2', shadow).setGroup(renderGroup);
  const at = shadowCoord.xy.mul(size).toVar();
  const base = floor(at.add(0.5)).toVar();
  const s = at.add(0.5).sub(base).toVar();
  const corner = base.sub(0.5);

  // the same sums as `tent`, for both axes at once
  const w = [s.mul(-5).add(6), s.mul(-11).add(28), s.mul(11).add(17), s.mul(5).add(1)].map((n) => n.toVar());
  const o = [
    s.mul(4).sub(5).div(w[0].negate()).sub(3),
    s.mul(4).sub(16).div(w[1].negate()).sub(1),
    s.mul(7).add(5).div(w[2]).add(1),
    s.div(w[3]).add(3),
  ].map((n) => n.toVar());

  const sum = float(0).toVar();
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < 4; i++) {
      const uv = corner.add(vec2(o[i].x, o[j].y)).div(size);
      sum.addAssign((texture(depthTexture, uv) as any).compare(shadowCoord.z).mul(w[i].x).mul(w[j].y));
    }
  }
  // a single lit texel, where two triangles of unlike length meet, is worth a
  // twentieth at most; it is not daylight
  return smoothstep(0.1, 0.9, sum.div(52 * 52));
});
/* eslint-enable @typescript-eslint/no-explicit-any */

/** A shadow falls inside the outline of what throws it, so the map needs to cover no more than that. */
export function outlineFrom(box: Box3, sun: Vector3, target: Vector3, up: Vector3) {
  const view = new Matrix4().lookAt(sun, target, up).setPosition(sun).invert();
  const seen = new Box3();
  const corner = new Vector3();
  for (let i = 0; i < 8; i++) {
    corner.set(
      i & 1 ? box.max.x : box.min.x,
      i & 2 ? box.max.y : box.min.y,
      i & 4 ? box.max.z : box.min.z,
    );
    seen.expandByPoint(corner.applyMatrix4(view));
  }
  return { left: seen.min.x, right: seen.max.x, bottom: seen.min.y, top: seen.max.y };
}

/** Keeps the sun's shadow map fitted to everything on stage that throws a shadow. */
export function createSunFit(scene: Object3D, sun: DirectionalLight) {
  const boxes = new WeakMap<object, { version: number; box: Box3 }>();
  const all = new Box3();
  const one = new Box3();
  return () => {
    all.makeEmpty();
    scene.traverseVisible((object) => {
      const mesh = object as Mesh;
      if (!mesh.isMesh || !mesh.castShadow) return;
      const position = mesh.geometry.getAttribute('position') as { version?: number } | undefined;
      if (!position) return;
      const version = position.version ?? 0;
      let known = boxes.get(mesh.geometry);
      if (!known || known.version !== version) {
        mesh.geometry.computeBoundingBox();
        known = { version, box: mesh.geometry.boundingBox!.clone() };
        boxes.set(mesh.geometry, known);
      }
      if (!known.box.isEmpty()) all.union(one.copy(known.box).applyMatrix4(mesh.matrixWorld));
    });
    if (all.isEmpty()) return;
    const c = sun.shadow.camera;
    const fit = outlineFrom(all, sun.position, sun.target.position, c.up);
    // room for the tent at the rim, and whole steps so that a vault that is
    // still growing does not make its own shadow crawl
    const step = (v: number, way: 1 | -1) => (way > 0 ? Math.ceil(v * 2 + 0.3) : Math.floor(v * 2 - 0.3)) / 2;
    const next = { left: step(fit.left, -1), right: step(fit.right, 1), bottom: step(fit.bottom, -1), top: step(fit.top, 1) };
    if (next.left === c.left && next.right === c.right && next.bottom === c.bottom && next.top === c.top) return;
    Object.assign(c, next);
    c.updateProjectionMatrix();
  };
}
