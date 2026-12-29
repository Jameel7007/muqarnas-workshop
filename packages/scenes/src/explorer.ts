import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  Plane,
  Raycaster,
  Vector2,
  Vector3,
  type PerspectiveCamera,
} from 'three';
import type { LiftedTriangle } from '@muqarnas/lift';
import { LIGHTING, type LightingState, type VaultStage } from '@muqarnas/render';
import { prefersReducedMotion } from './motion.js';
import type { RisingVaultRig } from './rig.js';
import { gsap } from './scroll.js';

/**
 * THE EXPLORER — the vault as an instrument.
 *
 * The story shows the building once, from the outside of time. Here the
 * visitor holds it: stand beneath it, raise it one tier at a time, cut it
 * open, walk the sun around it, set two readings of the same drawing next
 * to each other, and touch any cell to find it in the plan.
 *
 * This module owns the three-dimensional half only. It knows nothing about
 * panels or words; the site draws those and calls in.
 */

export type ExplorerView = 'beneath' | 'outside' | 'above';

export interface ExplorerVault {
  readonly mesh: Mesh;
  readonly rig: RisingVaultRig;
  readonly tris: readonly LiftedTriangle[];
}

export interface Pick {
  /** Index of the touched cell, the row of the baked cell table. */
  readonly cell: number;
  /** 0 for the main vault, 1 for the one it is compared with. */
  readonly side: 0 | 1;
}

/** Half the width of the vault's square base, in modules. */
const BASE_HALF = 11.95;
/** The middle of the building, which every outside view turns around. */
const MIDDLE = new Vector3(0, 0, 15);
const RADIUS = 23;

export interface Pose {
  readonly position: Vector3;
  readonly target: Vector3;
}

/**
 * Where to stand for a view, given what the camera can see.
 *
 * Beneath, the cells must overflow the frame: the camera goes up into the
 * opening until the widest edge of the picture is still inside the walls,
 * so a tall phone never shows the outside of the building by accident.
 * From outside and above, the whole building fits the part of the canvas
 * that no panel covers.
 */
export function poseFor(view: ExplorerView, camera: PerspectiveCamera): Pose {
  const safe = (camera.userData.safe as { x: number; y: number } | undefined) ?? { x: 1, y: 1 };
  const tan = Math.tan((camera.fov * Math.PI) / 360);
  if (view === 'beneath') {
    // the view offset slides the picture, so the far edge sees further out
    const reach = Math.max(tan * (2 - safe.y), tan * camera.aspect * (2 - safe.x));
    const distance = Math.min(16, (BASE_HALF * 0.96) / reach);
    return {
      position: new Vector3(0.4, -1.6, -distance),
      target: new Vector3(0, 0, 9),
    };
  }
  const half = Math.min(Math.atan(tan * safe.y), Math.atan(tan * camera.aspect * safe.x));
  // from above the vault tapers away from the eye, so it can come closer
  const distance = ((view === 'above' ? 0.8 : 1) * RADIUS) / Math.sin(half);
  const azimuth = (218 * Math.PI) / 180;
  const elevation = ((view === 'above' ? 62 : 9) * Math.PI) / 180;
  const direction = new Vector3(
    Math.cos(elevation) * Math.cos(azimuth),
    Math.cos(elevation) * Math.sin(azimuth),
    Math.sin(elevation),
  );
  return {
    position: direction.multiplyScalar(distance).add(MIDDLE),
    target: MIDDLE.clone(),
  };
}

/**
 * The cut, for a slider from 0 (closed) to 1 (nothing left). The
 * plane is square to the walls and faces whichever side the visitor is on;
 * halfway along it passes exactly through the middle of the crown.
 */
export function slicePlane(fraction: number, viewer: Vector3): Plane | null {
  if (fraction <= 0.004) return null;
  const alongX = Math.abs(viewer.x) > Math.abs(viewer.y);
  const normal = alongX
    ? new Vector3(viewer.x > 0 ? -1 : 1, 0, 0)
    : new Vector3(0, viewer.y > 0 ? -1 : 1, 0);
  const reach = BASE_HALF + 0.4;
  const at = -reach + Math.min(1, fraction) * 2 * reach;
  return new Plane(normal, -at);
}

/** Tier progress for a whole-number slider that may be mid-tween. */
export function tierLevel(level: number): (tier: number) => number {
  return (tier) => Math.min(1, Math.max(0, level - tier + 1));
}

/** The light for a view: low and raking inside, open and even outside. */
export function explorerLight(view: ExplorerView, sunDeg: number): LightingState {
  const base =
    view === 'beneath'
      ? {
          // the rake again, but whiter and fuller: its honey colour turns the
          // turquoise glaze olive, and here the glaze is what you came to see
          ...LIGHTING.rake,
          exposure: LIGHTING.rake.exposure + 0.22,
          hemisphere: { sky: 0x3d4f7c, ground: 0xefe6d6, intensity: 1.15 },
          sun: { ...LIGHTING.rake.sun, color: 0xffe3bd, intensity: 4.1 },
          fill: { color: 0x9fb6dc, intensity: 0.55 },
        }
      : {
          // from outside the walls carry the picture, so they get more of
          // the ground's bounce; the sun still comes from below the horizon
          ...LIGHTING.rake,
          exposure: LIGHTING.rake.exposure + 0.2,
          hemisphere:
            view === 'above'
              ? { sky: 0x8fa3d6, ground: 0xf0dcbd, intensity: 1.9 }
              : { sky: 0x4a5f92, ground: 0xf0dcbd, intensity: 1.3 },
          sun: { ...LIGHTING.rake.sun, color: 0xffd6a3, intensity: 4.2, elevationDeg: -9 },
          fill: { color: 0x9fb6dc, intensity: 0.6 },
        };
  return { ...base, sun: { ...base.sun, azimuthDeg: sunDeg } };
}

/** The cell with the surface nearest a point, or null in an empty vault. */
export function nearestCell(vault: ExplorerVault, point: Vector3): number | null {
  const at = vault.rig.geometry.getAttribute('position').array as Float32Array;
  let best: number | null = null;
  let bestDistance = Infinity;
  vault.tris.forEach((tri, i) => {
    if (tri.cell < 0) return;
    const o = i * 9;
    const mid = (k: number) => (at[o + k]! + at[o + 3 + k]! + at[o + 6 + k]!) / 3;
    const d = (mid(0) - point.x) ** 2 + (mid(1) - point.y) ** 2 + (mid(2) - point.z) ** 2;
    if (d < bestDistance) {
      bestDistance = d;
      best = tri.cell;
    }
  });
  return best;
}

/** A gilded copy of some of a vault's cells, laid over the plaster. */
class Marks {
  readonly mesh: Mesh;
  private triangles: number[] = [];

  constructor(color: number, opacity: number, order: number) {
    const material = new MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      side: DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new Mesh(new BufferGeometry(), material);
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
  }

  set(vault: ExplorerVault | null, cells: ReadonlySet<number>): void {
    this.triangles = [];
    if (vault && cells.size > 0) {
      vault.tris.forEach((t, i) => {
        if (t.role !== 'wall' && cells.has(t.cell)) this.triangles.push(i);
      });
    }
    this.mesh.visible = this.triangles.length > 0;
    if (!vault || this.triangles.length === 0) return;
    this.mesh.geometry.dispose();
    this.mesh.geometry = new BufferGeometry();
    this.mesh.geometry.setAttribute(
      'position',
      new BufferAttribute(new Float32Array(this.triangles.length * 9), 3),
    );
    // the material is unlit, but three's node builder asks for normals anyway
    this.mesh.geometry.setAttribute(
      'normal',
      new BufferAttribute(new Float32Array(this.triangles.length * 9), 3),
    );
    this.follow(vault);
  }

  /** Copy the cells' current corners; the rig moves them as tiers rise. */
  follow(vault: ExplorerVault): void {
    if (this.triangles.length === 0) return;
    const from = vault.rig.geometry.getAttribute('position').array as Float32Array;
    const to = this.mesh.geometry.getAttribute('position') as BufferAttribute;
    const out = to.array as Float32Array;
    this.triangles.forEach((t, i) => out.set(from.subarray(t * 9, t * 9 + 9), i * 9));
    to.needsUpdate = true;
  }
}

export interface ExplorerController {
  open(vault: ExplorerVault): void;
  close(): void;
  /** Swap the building: the old one sinks into the drawing, the new one rises. */
  setVault(vault: ExplorerVault): void;
  /** Set a second reading beside the first, or null for one vault. */
  setCompare(vault: ExplorerVault | null): void;
  setView(view: ExplorerView): void;
  setTiers(tiers: number): void;
  /** Lay the vault flat, then raise it from the first tier to the last. */
  build(): void;
  setSlice(fraction: number): void;
  setSun(degrees: number): void;
  /** Gild one touched cell, and wash the cells that differ between readings. */
  setMarks(marks: {
    selected: readonly [ReadonlySet<number>, ReadonlySet<number>];
    different: readonly [ReadonlySet<number>, ReadonlySet<number>];
  }): void;
  /** What is under a point, in CSS pixels from the canvas's top left. */
  pick(x: number, y: number): Pick | null;
  /** Reframe after the panels or the window change size. */
  resize(): void;
}

const GOLD = 0xffb72e;
const EMPTY: ReadonlySet<number> = new Set();

export function createExplorer(stage: VaultStage): ExplorerController {
  let isOpen = false;
  let main: ExplorerVault | null = null;
  let other: ExplorerVault | null = null;
  let view: ExplorerView = 'beneath';
  let moved = false;
  let slice = 0;
  let sunDeg = 35;
  const level = { value: 0 };
  let wantedLevel = 0;

  const selected = [new Marks(GOLD, 0.88, 4), new Marks(GOLD, 0.88, 4)] as const;
  const different = [new Marks(GOLD, 0.34, 3), new Marks(GOLD, 0.34, 3)] as const;
  const markGroup = new Group();
  markGroup.add(...selected.map((m) => m.mesh), ...different.map((m) => m.mesh));
  stage.sliceable.add(markGroup);

  const { controls, camera } = stage;
  controls.enablePan = false;
  controls.minPolarAngle = 0.03;
  controls.maxPolarAngle = Math.PI - 0.03;
  // which way the visitor is facing the building, so a cut opens toward them
  const facing = new Vector3(0, -1, 0);
  controls.addEventListener('start', () => {
    if (isOpen) moved = true;
  });
  controls.addEventListener('end', () => {
    if (isOpen) facing.copy(camera.position);
  });

  const duration = (seconds: number) => (prefersReducedMotion() ? 0 : seconds);

  const applyLevel = () => {
    for (const [i, vault] of [main, other].entries()) {
      if (!vault) continue;
      vault.rig.update(tierLevel(level.value));
      selected[i]!.follow(vault);
      different[i]!.follow(vault);
    }
  };
  const levelTo = (value: number, seconds: number, then?: () => void) => {
    gsap.killTweensOf(level);
    gsap.to(level, {
      value,
      duration: duration(seconds),
      ease: 'power2.inOut',
      onUpdate: applyLevel,
      onComplete: () => {
        level.value = value;
        applyLevel();
        then?.();
      },
    });
  };

  const applyLight = () => stage.applyLighting(explorerLight(view, sunDeg));

  // the camera walks around the building, never through it: angles and
  // distance are blended, not the straight line between two positions
  const walk = { t: 1 };
  const goTo = (pose: Pose, seconds: number) => {
    gsap.killTweensOf(walk);
    facing.copy(pose.position);
    const from = camera.position.clone().sub(controls.target);
    const to = pose.position.clone().sub(pose.target);
    const targetFrom = controls.target.clone();
    const polar = (v: Vector3) => Math.acos(Math.min(1, Math.max(-1, v.z / (v.length() || 1))));
    const a0 = Math.atan2(from.y, from.x);
    const turn = ((Math.atan2(to.y, to.x) - a0 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
    const p0 = polar(from);
    const p1 = polar(to);
    const r0 = from.length();
    const r1 = to.length();
    const place = (t: number) => {
      const r = r0 + (r1 - r0) * t;
      const p = p0 + (p1 - p0) * t;
      const a = a0 + turn * t;
      controls.target.lerpVectors(targetFrom, pose.target, t);
      camera.position
        .set(Math.sin(p) * Math.cos(a), Math.sin(p) * Math.sin(a), Math.cos(p))
        .multiplyScalar(r)
        .add(controls.target);
      controls.update();
    };
    const seconds_ = duration(seconds);
    if (seconds_ === 0) {
      place(1);
      return;
    }
    controls.enabled = false;
    walk.t = 0;
    gsap.to(walk, {
      t: 1,
      duration: seconds_,
      ease: 'power2.inOut',
      onUpdate: () => place(walk.t),
      onComplete: () => {
        controls.enabled = isOpen;
      },
    });
  };

  const applySplit = () => {
    if (main) main.mesh.visible = true;
    if (!main || !other) {
      stage.setSplit(null);
      return;
    }
    other.mesh.visible = true;
    stage.setSplit({
      first: [main.mesh, selected[0].mesh, different[0].mesh],
      second: [other.mesh, selected[1].mesh, different[1].mesh],
    });
  };

  // the side is chosen when the slider moves, then stays with the building:
  // turning the vault afterwards shows the cut from new angles
  let cut: Plane | null = null;
  const applySlice = () => {
    cut = slicePlane(slice, facing);
    stage.setSlice(cut);
  };

  const raycaster = new Raycaster();
  const pointer = new Vector2();

  return {
    open(vault) {
      isOpen = true;
      main = vault;
      other = null;
      moved = false;
      slice = 0;
      wantedLevel = vault.rig.maxTier;
      level.value = wantedLevel;
      applySplit();
      applyLevel();
      applySlice();
      applyLight();
      controls.enabled = true;
      controls.enableZoom = true;
      controls.minDistance = 4;
      controls.maxDistance = 220;
      goTo(poseFor(view, camera), 0);
      controls.domElement!.style.touchAction = 'none';
    },

    close() {
      isOpen = false;
      gsap.killTweensOf([level, walk]);
      for (const m of [...selected, ...different]) m.set(null, EMPTY);
      slice = 0;
      cut = null;
      stage.setSlice(null);
      other = null;
      stage.setSplit(null);
      controls.enabled = false;
      controls.domElement!.style.touchAction = 'pan-y';
      main = null;
    },

    setVault(vault) {
      if (vault === main) return;
      const previous = main;
      const arrive = () => {
        if (previous) previous.mesh.visible = false;
        main = vault;
        applySplit();
        applyLevel();
      };
      if (other || !previous) {
        arrive();
        return;
      }
      // the same swap the story makes: at height zero both ARE the drawing
      levelTo(0, 0.75, () => {
        arrive();
        levelTo(wantedLevel, 1.25);
      });
    },

    setCompare(vault) {
      if (other && other !== main) other.mesh.visible = false;
      other = vault;
      applySplit();
      applyLevel();
      if (!moved) goTo(poseFor(view, camera), 0);
    },

    setView(next) {
      view = next;
      moved = false;
      applyLight();
      goTo(poseFor(view, camera), 1.3);
    },

    setTiers(tiers) {
      wantedLevel = tiers;
      levelTo(tiers, Math.min(2.6, 0.3 + 0.12 * Math.abs(tiers - level.value)));
    },

    build() {
      wantedLevel = Math.max(main?.rig.maxTier ?? 0, other?.rig.maxTier ?? 0);
      levelTo(0, 0.7, () => levelTo(wantedLevel, 4.2));
    },

    setSlice(fraction) {
      slice = fraction;
      applySlice();
    },

    setSun(degrees) {
      sunDeg = degrees;
      applyLight();
    },

    setMarks(marks) {
      selected[0].set(main, marks.selected[0]);
      selected[1].set(other, marks.selected[1]);
      different[0].set(main, marks.different[0]);
      different[1].set(other, marks.different[1]);
      applySplit();
    },

    pick(x, y) {
      const regions = stage.regions();
      const index = regions.findIndex(
        (r) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height,
      );
      const region = regions[index];
      const vault = index === 1 ? other : main;
      if (!region || !vault) return null;
      pointer.set(
        ((x - region.x) / region.width) * 2 - 1,
        1 - ((y - region.y) / region.height) * 2,
      );
      raycaster.setFromCamera(pointer, camera);
      for (const hit of raycaster.intersectObject(vault.mesh, false)) {
        if (cut && cut.distanceToPoint(hit.point) < 0) continue; // cut away
        const tri = hit.faceIndex == null ? undefined : vault.tris[hit.faceIndex];
        if (!tri) return null;
        // most of what you see beneath is joint and wall, which belong to no
        // cell; a tap there means the nearest cell, as a finger would
        const cell = tri.cell >= 0 ? tri.cell : nearestCell(vault, hit.point);
        return cell === null ? null : { cell, side: index === 1 ? 1 : 0 };
      }
      return null;
    },

    resize() {
      // a visitor who has not moved keeps a well-framed picture; one who
      // has keeps the exact place they chose
      if (isOpen && !moved && !gsap.isTweening(walk)) goTo(poseFor(view, camera), 0);
    },
  };
}
