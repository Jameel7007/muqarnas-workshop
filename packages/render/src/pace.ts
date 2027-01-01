import type { BufferGeometry, Camera, Color, Light, Material, Object3D, Scene } from 'three';

/**
 * When to draw, and how finely.
 *
 * At rest the page shows every dot the screen has, and then stops drawing:
 * a reader who stands still under the vault costs the battery nothing. While
 * things move, a machine that cannot keep up gets fewer dots, not fewer
 * frames.
 */

/** More than this many dots help nobody, and no phone or laptop should be asked for them. */
const MOST_DOTS = 1.5e7;

export function sharpest(device: number, width: number, height: number): number {
  return Math.min(device, 3, Math.sqrt(MOST_DOTS / Math.max(1, width * height)));
}

/** The density to draw at while things move, learned from how long frames take. */
export class Pace {
  density: number;
  private run = 0;
  private frame = 1 / 60;
  /** the density that proved too much, left alone for a while after that */
  private tooMuch = Infinity;
  private patience = 900;

  constructor(private full: number) {
    this.density = Math.min(full, 2);
  }

  /** The screen changed: a new window size, or a window moved to another monitor. */
  reset(full: number): void {
    if (full === this.full) return;
    this.full = full;
    this.density = Math.min(this.density, full);
    this.tooMuch = Infinity;
    this.patience = 900;
    this.run = 0;
  }

  /** Things start to move again after a rest; the first frames say nothing yet. */
  wake(): void {
    this.run = 0;
  }

  /** One frame took `dt` seconds. Returns true when the density has changed. */
  judge(dt: number): boolean {
    // a tab that was away, a debugger: not the machine's speed
    if (dt > 1) return false;
    if (++this.run < 6) {
      this.frame = dt;
      return false;
    }
    this.frame += (dt - this.frame) * 0.12;
    if (this.run < 20) return false;
    const least = Math.max(0.75, Math.min(this.full, 2) * 0.45);
    if (this.frame > 1 / 40 && this.density > least) {
      this.tooMuch = this.density;
      this.patience = Math.min(this.patience * 2, 30000);
      const cut = Math.sqrt(1 / 55 / this.frame);
      this.density = Math.max(least, this.density * Math.min(0.85, Math.max(0.5, cut)));
      this.run = 0;
      return true;
    }
    if (this.frame < 1 / 52 && this.run > 120 && this.density < this.full) {
      const next = Math.min(this.full, this.density * 1.25);
      if (next >= this.tooMuch) {
        // it may have been the page loading, or another program; ask again later
        if (this.run < this.patience) return false;
        this.tooMuch = Infinity;
      }
      this.density = next;
      this.run = 0;
      return true;
    }
    return false;
  }
}

type Drawn = Object3D & {
  geometry?: BufferGeometry & { instanceCount?: number };
  material?: Material | Material[];
};

/**
 * Tells whether the next picture would differ from the last one drawn. It
 * reads everything that decides a picture (the camera, the lights, and every
 * visible object's place, shape and material) instead of asking each scene to
 * say when it has changed something, which one of them would forget.
 */
export class Watch {
  private last: number[] = [];
  private next: number[] = [];
  private differs = true;

  constructor(
    private readonly scene: Scene,
    private readonly camera: Camera,
  ) {}

  private near(v: number, slack: number): void {
    const old = this.last[this.next.length];
    if (old === undefined || Math.abs(old - v) > slack) this.differs = true;
    this.next.push(v);
  }

  private put(...values: number[]): void {
    for (const v of values) this.near(v, 1e-5);
  }

  /**
   * The eye glides to a stop after a turn, and by the arithmetic it never
   * quite arrives. A tenth of a pixel on a 4K screen is where it ends.
   */
  private eye({ elements }: { elements: readonly number[] }): void {
    elements.forEach((v, i) => this.near(v, i >= 12 && i < 15 ? 3e-4 : 3e-5));
  }

  private material(m: Material): void {
    this.put((m as Material & { id: number }).id, m.version, m.opacity, +m.visible, +m.transparent);
    const { color } = m as Material & { color?: Color };
    if (color?.isColor) this.put(color.r, color.g, color.b);
  }

  /** `extra` is whatever else the picture depends on: exposure, size, the cut. */
  changed(extra: readonly number[] = []): boolean {
    this.differs = false;
    this.next = [];
    this.scene.updateMatrixWorld();
    this.camera.updateMatrixWorld();
    this.put(...extra, ...this.camera.projectionMatrix.elements);
    this.eye(this.camera.matrixWorld);
    this.scene.traverseVisible((object) => {
      this.put(object.id, ...object.matrixWorld.elements);
      const light = object as Light & { groundColor?: Color };
      if (light.isLight) {
        this.put(light.intensity, light.color.r, light.color.g, light.color.b);
        const ground = light.groundColor;
        if (ground) this.put(ground.r, ground.g, ground.b);
      }
      const { geometry, material } = object as Drawn;
      if (geometry) {
        const { start, count } = geometry.drawRange;
        this.put(geometry.id, start, Math.min(count, 1e9), geometry.index?.version ?? -1);
        for (const name in geometry.attributes) {
          this.put((geometry.attributes[name] as { version?: number }).version ?? 0);
        }
      }
      if (Array.isArray(material)) material.forEach((m) => this.material(m));
      else if (material) this.material(material);
    });
    if (this.next.length !== this.last.length) this.differs = true;
    // measured against the last picture drawn, so slow drifts add up and count
    if (this.differs) this.last = this.next;
    return this.differs;
  }
}
