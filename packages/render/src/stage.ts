import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { LIGHTING, sunOffset, type LightingState } from './lighting.js';
import { Pace, Watch, sharpest } from './pace.js';
import { createSunFit, softShadowFilter } from './sunlight.js';

/**
 * The stage: renderer, camera, and the mount point for the lighting
 * language (see lighting.ts — the language itself is locked there).
 *
 * The default view of a muqarnas is from below and close — the camera
 * stands under the vault looking up, not orbiting a museum object.
 * Z is up throughout, in modules.
 *
 * The canvas is transparent. The sky behind the vault is the page's own CSS,
 * so it is exactly one colour everywhere and the exposure ramps that the
 * lighting plays on plaster can never tint it.
 */

/** Pixels of the canvas that interface panels cover, per side. */
export interface StageInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/** Two sets of objects shown next to each other through one shared camera. */
export interface StageSplit {
  readonly first: readonly THREE.Object3D[];
  readonly second: readonly THREE.Object3D[];
}

/** One rendered region of the canvas, in CSS pixels from the top left. */
export interface StageRegion {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface VaultStage {
  readonly renderer: THREE.WebGPURenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  setGeometry(geometry: THREE.BufferGeometry, material: THREE.Material): void;
  setView(preset: 'beneath' | 'profile'): void;
  /** Apply a state of the lighting language (or an interpolation of two). */
  applyLighting(state: LightingState): void;
  /**
   * Copy the next rendered frame into `target` (same-task with the render,
   * which is the only moment a WebGPU canvas can be read). `onDone` fires
   * once the pixels are in place.
   */
  captureFrame(target: HTMLCanvasElement, onDone?: () => void): void;
  /** Reapply responsive scene framing after the projection has changed. */
  onResize(listener: () => void): () => void;
  /**
   * Tell the camera which edges are covered by panels. The picture is then
   * centred in, and framed for, the part of the canvas that stays visible.
   */
  setInsets(insets: Partial<StageInsets>): void;
  /** Show two vaults next to each other, or pass null for one full view. */
  setSplit(split: StageSplit | null): void;
  /** The regions being rendered: one, or two while split. */
  regions(): readonly StageRegion[];
  /** Everything added here can be cut open by `setSlice`. */
  readonly sliceable: THREE.Group;
  /** Cut away everything on the viewer's side of a plane; null closes it. */
  setSlice(plane: THREE.Plane | null): void;
  /** 'webgpu' or 'webgl2' after init */
  readonly backend: string;
  dispose(): void;
}

export interface VaultStageOptions {
  /** Skip WebGPU. For a second try after its device was lost. */
  readonly forceWebGL?: boolean;
  /** The graphics device has gone; nothing will be drawn from now on. */
  readonly onLost?: () => void;
}

export async function createVaultStage(
  container: HTMLElement,
  { forceWebGL = false, onLost }: VaultStageOptions = {},
): Promise<VaultStage> {
  const renderer = new THREE.WebGPURenderer({ antialias: true, alpha: true, forceWebGL });
  const report = renderer.onDeviceLost.bind(renderer);
  renderer.onDeviceLost = (info) => {
    report(info);
    onLost?.();
  };
  await renderer.init();
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);
  renderer.domElement.style.display = 'block';
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(44, 1, 0.1, 500);
  camera.up.set(0, 0, 1);

  // the three instruments of the language: courtyard hemisphere, raking
  // key, faint opposite fill — parameters come only from LightingState
  const hemi = new THREE.HemisphereLight();
  hemi.position.set(0, 0, 1);
  scene.add(hemi);

  const LIGHT_TARGET = new THREE.Vector3(0, 0, 18);
  const SUN_DISTANCE = 85;
  const sun = new THREE.DirectionalLight();
  sun.target.position.copy(LIGHT_TARGET);
  sun.castShadow = true;
  // close-up scenes live a hand's width from the plaster: a fine map over a
  // frustum fitted to the built field, blurred enough that terminators read
  // as penumbra rather than texel staircases
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 220;
  // the tent reaches three and a half texels to each side, a third of a
  // tenth of a module: that far off the surface, plaster cannot shade itself
  sun.shadow.bias = -0.0001;
  sun.shadow.normalBias = 0.04;
  (sun.shadow as unknown as { filterNode: unknown }).filterNode = softShadowFilter;
  const fitSun = createSunFit(scene, sun);
  scene.add(sun);
  scene.add(sun.target);

  const fill = new THREE.DirectionalLight();
  fill.target.position.copy(LIGHT_TARGET);
  scene.add(fill);
  scene.add(fill.target);

  const applyLighting = (state: LightingState) => {
    renderer.toneMappingExposure = state.exposure;
    hemi.color.set(state.hemisphere.sky);
    hemi.groundColor.set(state.hemisphere.ground);
    hemi.intensity = state.hemisphere.intensity;
    sun.color.set(state.sun.color);
    sun.intensity = state.sun.intensity;
    const [ox, oy, oz] = sunOffset(state.sun);
    sun.position
      .copy(LIGHT_TARGET)
      .add(new THREE.Vector3(ox * SUN_DISTANCE, oy * SUN_DISTANCE, oz * SUN_DISTANCE));
    fill.color.set(state.fill.color);
    fill.intensity = state.fill.intensity;
    const [fx, fy, fz] = sunOffset({
      ...state.sun,
      azimuthDeg: state.sun.azimuthDeg + 180,
      elevationDeg: -state.sun.elevationDeg - 20,
    });
    fill.position
      .copy(LIGHT_TARGET)
      .add(new THREE.Vector3(fx * SUN_DISTANCE, fy * SUN_DISTANCE, fz * SUN_DISTANCE));
  };
  applyLighting(LIGHTING.rake);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  const DAMPING = 0.08; // at sixty frames a second
  controls.dampingFactor = DAMPING;

  const group = new THREE.Group();
  scene.add(group);

  // a cut vault still casts its whole shadow: slicing shows you the inside
  // of the building, it does not change the light that falls in it
  const sliceable = new THREE.ClippingGroup();
  sliceable.clipShadows = false;
  sliceable.enabled = false;
  scene.add(sliceable);

  const setView = (preset: 'beneath' | 'profile') => {
    if (preset === 'beneath') {
      camera.position.set(4, -11, -17);
      controls.target.set(0, 0, 20);
    } else {
      camera.position.set(42, -44, 20);
      controls.target.set(0, 0, 14);
    }
    controls.update();
  };
  setView('beneath');

  // Scenes are framed for a wide stage. On narrower windows the vertical fov
  // widens so the HORIZONTAL field stays what the framing assumed, and
  // compositions shrink instead of falling off the sides. "The stage" here
  // means the part of the canvas no panel covers: `safe` hands that fraction
  // to the framing helpers in @muqarnas/scenes, and the view offset slides
  // the picture's centre into the middle of it.
  const BASE_FOV = 44;
  const BASE_ASPECT = 16 / 9;
  const MAX_FOV = 78;
  const resizeListeners = new Set<() => void>();
  let insets: StageInsets = { top: 0, right: 0, bottom: 0, left: 0 };
  let split: StageSplit | null = null;
  let regions: StageRegion[] = [];

  // how many dots to a CSS pixel: all the screen has at rest, and what the
  // machine can keep up with while things move
  let full = 1;
  let device = 0;
  let density = 0;
  const pace = new Pace(sharpest(window.devicePixelRatio, innerWidth, innerHeight));
  const setDensity = (next: number) => {
    if (next === density) return;
    density = next;
    renderer.setPixelRatio(next);
  };

  const layout = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w === 0 || h === 0) return;
    device = window.devicePixelRatio;
    full = sharpest(device, w, h);
    pace.reset(full);
    setDensity(resting ? full : Math.min(pace.density, full));
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    const freeW = Math.max(80, w - insets.left - insets.right);
    const freeH = Math.max(80, h - insets.top - insets.bottom);

    if (split) {
      const beside = freeW >= freeH;
      const rw = beside ? freeW / 2 : freeW;
      const rh = beside ? freeH : freeH / 2;
      regions = [
        { x: insets.left, y: insets.top, width: rw, height: rh },
        {
          x: insets.left + (beside ? rw : 0),
          y: insets.top + (beside ? 0 : rh),
          width: rw,
          height: rh,
        },
      ];
      camera.clearViewOffset();
      camera.aspect = rw / rh;
      camera.fov = framedFov(camera.aspect);
      camera.userData.safe = { x: 1, y: 1 };
    } else {
      regions = [{ x: 0, y: 0, width: w, height: h }];
      const sx = freeW / w;
      const sy = freeH / h;
      camera.aspect = w / h;
      const free = Math.tan((framedFov(freeW / freeH) * Math.PI) / 360);
      camera.fov = Math.min((2 * Math.atan(free / sy) * 180) / Math.PI, MAX_FOV);
      camera.userData.safe = { x: sx, y: sy };
      const dx = (insets.right - insets.left) / 2;
      const dy = (insets.bottom - insets.top) / 2;
      if (dx === 0 && dy === 0) camera.clearViewOffset();
      else camera.setViewOffset(w, h, dx, dy, w, h);
    }
    camera.updateProjectionMatrix();
    for (const listener of resizeListeners) listener();
  };

  const framedFov = (aspect: number) => {
    if (aspect >= BASE_ASPECT) return BASE_FOV;
    const half = Math.tan((BASE_FOV * Math.PI) / 360) * (BASE_ASPECT / aspect);
    return Math.min((2 * Math.atan(half) * 180) / Math.PI, MAX_FOV);
  };

  let resting = false;
  const observer = new ResizeObserver(layout);
  observer.observe(container);
  layout();

  const renderSplit = (pair: StageSplit) => {
    const canvasH = container.clientHeight;
    renderer.setScissorTest(true);
    const sides = [pair.first, pair.second];
    const hidden = [...pair.first, ...pair.second].filter((o) => o.visible);
    sides.forEach((side, i) => {
      for (const o of hidden) o.visible = side.includes(o);
      const r = regions[i]!;
      renderer.setViewport(r.x, r.y, r.width, r.height);
      renderer.setScissor(r.x, r.y, r.width, r.height);
      // three r180 refreshes a shadow map once per animation frame, so the
      // second vault would wear the first one's shadows. Stepping the node
      // frame between the two passes lets each building cast its own.
      if (i > 0) {
        (
          renderer as unknown as { _nodes?: { nodeFrame?: { update?: () => void } } }
        )._nodes?.nodeFrame?.update?.();
      }
      renderer.render(scene, camera);
    });
    for (const o of hidden) o.visible = true;
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, container.clientWidth, canvasH);
  };

  const pendingCaptures: Array<{ target: HTMLCanvasElement; onDone?: () => void }> = [];
  const watch = new Watch(scene, camera);
  const decides = () => [
    renderer.toneMappingExposure,
    +sliceable.enabled,
    ...sliceable.clippingPlanes.flatMap((p) => [p.normal.x, p.normal.y, p.normal.z, p.constant]),
    ...regions.flatMap((r) => [r.x, r.y, r.width, r.height]),
    ...(split ? [...split.first, 0, ...split.second].map((o) => (typeof o === 'number' ? -1 : o.id)) : []),
  ];
  const STILL = 0.25; // seconds without a change before the page is at rest
  let quiet = 0;
  let owed = 3;
  let before = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = (now - before) / 1000;
    before = now;
    if (window.devicePixelRatio !== device) layout();
    // the glide after a turn lasts as long on a slow phone as on a fast screen
    controls.dampingFactor = 1 - (1 - DAMPING) ** Math.min(60, Math.max(0.1, dt * 60));
    controls.update();
    fitSun();

    if (watch.changed(decides()) || pendingCaptures.length > 0) {
      quiet = 0;
      // the shadow map and freshly compiled materials can lag a frame
      owed = 2;
      if (resting) {
        resting = false;
        pace.wake();
        setDensity(Math.min(pace.density, full));
      } else if (pace.judge(dt)) setDensity(Math.min(pace.density, full));
    } else {
      quiet += dt;
      if (!resting && quiet > STILL) {
        resting = true;
        if (density !== full) {
          setDensity(full);
          owed = 1;
        }
      }
      if (owed === 0) return;
      owed--;
    }

    if (split) renderSplit(split);
    else renderer.render(scene, camera);
    while (pendingCaptures.length) {
      const { target, onDone } = pendingCaptures.shift()!;
      try {
        target.width = renderer.domElement.width;
        target.height = renderer.domElement.height;
        target.getContext('2d')?.drawImage(renderer.domElement, 0, 0);
      } catch {
        // the target keeps whatever backdrop its own CSS gives it
        target.getContext('2d')?.clearRect(0, 0, target.width, target.height);
      }
      onDone?.();
    }
  });

  return {
    renderer,
    scene,
    camera,
    controls,
    get backend() {
      const b = (renderer as unknown as { backend?: { isWebGPUBackend?: boolean } }).backend;
      return b?.isWebGPUBackend ? 'webgpu' : 'webgl2';
    },
    setGeometry(geometry, material) {
      for (const child of [...group.children]) {
        group.remove(child);
        (child as THREE.Mesh).geometry?.dispose();
      }
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    },
    setView,
    applyLighting,
    captureFrame(target, onDone) {
      pendingCaptures.push({ target, onDone });
    },
    onResize(listener) {
      resizeListeners.add(listener);
      return () => resizeListeners.delete(listener);
    },
    setInsets(next) {
      const merged = { ...insets, ...next };
      if (
        merged.top === insets.top &&
        merged.right === insets.right &&
        merged.bottom === insets.bottom &&
        merged.left === insets.left
      ) {
        return;
      }
      insets = merged;
      layout();
    },
    setSplit(next) {
      split = next;
      layout();
    },
    regions: () => regions,
    sliceable,
    setSlice(plane) {
      sliceable.clippingPlanes = plane ? [plane] : [];
      sliceable.enabled = plane !== null;
    },
    dispose() {
      observer.disconnect();
      resizeListeners.clear();
      renderer.setAnimationLoop(null);
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
