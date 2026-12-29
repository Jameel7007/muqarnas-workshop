import { worldOutline, type Plan } from '@muqarnas/plan';

/**
 * The drawing itself, small enough to sit in the panel: 632 pieces, darker
 * where the vault is higher. Touch a piece here and it lights up overhead;
 * touch a cell overhead and it lights up here.
 *
 * One tab stop for the whole drawing. Inside it the arrow keys step to the
 * nearest piece in that direction, so it works without a pointer.
 */

const NS = 'http://www.w3.org/2000/svg';
const LOW = [226, 229, 230];
const HIGH = [38, 56, 122];

/** Tier 1 pale, the crown dark: one hue, so height reads as depth of colour. */
export function tierColour(tier: number, tiers: number): string {
  const t = tiers > 1 ? (tier - 1) / (tiers - 1) : 0;
  return `rgb(${LOW.map((c, i) => Math.round(c + (HIGH[i]! - c) * t)).join(' ')})`;
}

/** The nearest centre in a direction: closest wins, straying sideways costs double. */
export function nearestToward(
  centres: readonly (readonly [number, number])[],
  from: number,
  [dx, dy]: readonly [number, number],
): number {
  const [x, y] = centres[from]!;
  let best = from;
  let bestCost = Infinity;
  centres.forEach(([cx, cy], i) => {
    const along = (cx - x) * dx + (cy - y) * dy;
    if (i === from || along < 0.05) return;
    const aside = Math.abs((cx - x) * dy - (cy - y) * dx);
    const cost = along + 2 * aside;
    if (cost < bestCost) {
      bestCost = cost;
      best = i;
    }
  });
  return best;
}

export function createPlanMap(plan: Plan, onPick: (placed: number) => void) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '-12.3 -12.3 24.6 24.6');
  svg.setAttribute('role', 'application');
  svg.setAttribute(
    'aria-label',
    'The drawing, 632 pieces. Use the arrow keys to move from piece to piece.',
  );
  svg.setAttribute('tabindex', '0');

  const centres: [number, number][] = [];
  const shapes = plan.placed.map((placed, i) => {
    const verts = worldOutline(placed).verts.map((v) => v.toNumbers());
    centres.push([
      verts.reduce((s, v) => s + v[0], 0) / verts.length,
      verts.reduce((s, v) => s + v[1], 0) / verts.length,
    ]);
    const shape = document.createElementNS(NS, 'polygon');
    shape.setAttribute('points', verts.map(([x, y]) => `${x.toFixed(3)},${(-y).toFixed(3)}`).join(' '));
    shape.dataset.i = String(i);
    return shape;
  });
  const selected = document.createElementNS(NS, 'polygon');
  selected.id = 'plan-selected';
  svg.append(...shapes, selected);

  let current: number | null = null;
  svg.addEventListener('click', (e) => {
    const i = (e.target as Element).closest<SVGPolygonElement>('polygon')?.dataset.i;
    if (i !== undefined) onPick(Number(i));
  });
  const steps: Record<string, readonly [number, number]> = {
    ArrowRight: [1, 0],
    ArrowLeft: [-1, 0],
    ArrowUp: [0, 1],
    ArrowDown: [0, -1],
  };
  svg.addEventListener('keydown', (e) => {
    const step = steps[e.key];
    if (!step) return;
    e.preventDefault();
    onPick(current === null ? 0 : nearestToward(centres, current, step));
  });

  return {
    element: svg,
    select(placed: number | null) {
      current = placed;
      selected.setAttribute(
        'points',
        placed === null ? '' : shapes[placed]!.getAttribute('points')!,
      );
    },
    paint(tierOf: (placed: number) => number, tiers: number, different: ReadonlySet<number>) {
      shapes.forEach((shape, i) => {
        shape.style.fill = different.has(i) ? '' : tierColour(tierOf(i), tiers);
        shape.classList.toggle('is-different', different.has(i));
      });
    },
  };
}
