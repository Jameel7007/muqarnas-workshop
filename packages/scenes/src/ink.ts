import { BufferAttribute, BufferGeometry, DoubleSide, Mesh } from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  attribute,
  cameraProjectionMatrix,
  float,
  max,
  modelViewMatrix,
  positionGeometry,
  screenDPR,
  screenSize,
  vec2,
  vec4,
  viewportSize,
} from 'three/tsl';

/**
 * The ink language shared by the drawing scenes: unlit line-segment figures
 * whose stroke order is meaningful, revealed through setDrawRange so a
 * figure draws itself on under the scrub. Ink is not matter — the lighting
 * language does not apply to it.
 */

export const INK = 0xe8e2d5;

export const smooth = (t: number): number => {
  const x = Math.min(Math.max(t, 0), 1);
  return x * x * (3 - 2 * x);
};
export const span = (p: number, a: number, b: number): number => smooth((p - a) / (b - a));

/** Width of a stroke in CSS pixels, before a large screen makes it heavier. */
export const STROKE = 1.5;

/**
 * Ink with a width. The line a graphics chip draws by itself is one PHYSICAL
 * pixel wide however dense the display: clean on an old monitor, a hair on a
 * 4K one, nearly gone on a phone. So each stroke is a thin strip that always
 * faces the reader, and its width is set on the page, not by the screen.
 */
function inkMaterial(color: number, opacity: number, width: number): MeshBasicNodeMaterial {
  const material = new MeshBasicNodeMaterial({ color, transparent: true, opacity, side: DoubleSide });
  // a hair nearer the eye than the sheet it is drawn on: shrinking towards
  // the eye changes nothing in the picture except which of the two is in front
  const NEARER = 0.997;
  const seen = (end: ReturnType<typeof attribute>) =>
    cameraProjectionMatrix.mul(vec4(modelViewMatrix.mul(vec4(end as never, 1)).xyz.mul(NEARER), 1));
  const here = seen(positionGeometry as never).toVar();
  const there = seen(attribute('toward', 'vec3')).toVar();
  const along = there.xy.div(there.w).sub(here.xy.div(here.w)).mul(viewportSize).toVar();
  const across = vec2(along.y.negate(), along.x).div(max(along.length(), float(1e-6)));
  // a stage of 1100 rows at a density of one is the measure; anything larger
  // carries a heavier line, as a larger sheet would
  const px = max(float(width).mul(max(screenDPR, screenSize.y.div(1100))), float(1));
  const shift = across.mul(attribute('side', 'float')).mul(px).div(viewportSize).mul(here.w);
  material.vertexNode = vec4(here.xy.add(shift), here.zw);
  return material;
}

export interface InkLineOptions {
  /** Subdivide long strokes so drawOn advances continuously instead of edge by edge. */
  readonly maxSegmentLength?: number;
  /** Stroke width in CSS pixels. */
  readonly width?: number;
  readonly color?: number;
}

/** Strokes in the order they are drawn. `ends` holds both ends of each, six numbers to a stroke. */
export class InkLines extends Mesh<BufferGeometry, MeshBasicNodeMaterial> {
  constructor(
    geometry: BufferGeometry,
    readonly ends: Float32Array,
    color: number,
    opacity: number,
    readonly width: number,
  ) {
    super(geometry, inkMaterial(color, opacity, width));
    this.renderOrder = 2;
  }

  /** The same strokes again, to be moved and faded on their own. */
  again(opacity = 0): InkLines {
    return new InkLines(this.geometry, this.ends, this.material.color.getHex(), opacity, this.width);
  }
}

function subdivide(coords: readonly number[], maxLength: number): Float32Array {
  const ends: number[] = [];
  for (let i = 0; i + 5 < coords.length; i += 6) {
    const a = coords.slice(i, i + 3);
    const b = coords.slice(i + 3, i + 6);
    const length = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!);
    const steps = Math.max(1, Math.ceil(length / maxLength));
    for (let step = 0; step < steps; step++) {
      for (const t of [step / steps, (step + 1) / steps]) {
        ends.push(...a.map((v, k) => v + (b[k]! - v) * t));
      }
    }
  }
  return new Float32Array(ends);
}

/** Segments ordered so drawOn draws the figure stroke by stroke. */
export function inkLines(
  coords: readonly number[],
  opacity = 0.85,
  { maxSegmentLength = Infinity, width = STROKE, color = INK }: InkLineOptions = {},
): InkLines {
  const ends = subdivide(coords, maxSegmentLength);
  const count = ends.length / 6;
  const position = new Float32Array(count * 12);
  const toward = new Float32Array(count * 12);
  const side = new Float32Array(count * 4);
  const index = new Uint32Array(count * 6);
  for (let s = 0; s < count; s++) {
    const a = ends.subarray(s * 6, s * 6 + 3);
    const b = ends.subarray(s * 6 + 3, s * 6 + 6);
    // two corners at each end; the far end looks back, so its sides swap
    [a, a, b, b].forEach((v, k) => position.set(v, s * 12 + k * 3));
    [b, b, a, a].forEach((v, k) => toward.set(v, s * 12 + k * 3));
    side.set([1, -1, -1, 1], s * 4);
    index.set([0, 1, 2, 2, 1, 3].map((k) => s * 4 + k), s * 6);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(position, 3));
  g.setAttribute('toward', new BufferAttribute(toward, 3));
  g.setAttribute('side', new BufferAttribute(side, 1));
  g.setIndex(new BufferAttribute(index, 1));
  return new InkLines(g, ends, color, opacity, width);
}

/** Draw the first `t` of a stroke-ordered ink figure. */
export function drawOn(lines: InkLines, t: number): void {
  const strokes = Math.round((lines.ends.length / 6) * Math.min(Math.max(t, 0), 1));
  lines.geometry.setDrawRange(0, 6 * strokes);
}

/** Fade an ink figure; keeps visibility in step so hidden ink costs nothing. */
export function inkOpacity(lines: InkLines, opacity: number): void {
  lines.material.opacity = opacity;
  lines.visible = opacity > 0.004;
}
