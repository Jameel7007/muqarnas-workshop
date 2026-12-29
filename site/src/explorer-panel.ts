import type { ElementKind } from '@muqarnas/plan';
import type { VaultStage } from '@muqarnas/render';
import { createExplorer, type ExplorerView } from '@muqarnas/scenes';
import { createPlanMap } from './plan-map.js';
import { READING_KEYS, type ReadingKey } from './recipe.js';
import { VAULT_NAME, type CellTable, type Vault, type Vaults } from './vaults.js';

/**
 * The explorer's panel: every control, and the card that says what you
 * touched. The three-dimensional half lives in @muqarnas/scenes.
 */

const $ = <T extends Element>(sel: string) => document.querySelector<T>(sel)!;

const PIECE: Record<ElementKind, string> = {
  square: 'Square',
  'half-square': 'Half square',
  rhombus: 'Diamond',
  'half-rhombus': 'Half diamond',
  jug: 'Jug',
  'large-biped': 'Large biped',
  almond: 'Almond',
  'small-biped': 'Small biped',
  'barley-kernel': 'Barley kernel',
};

const EMPTY: ReadonlySet<number> = new Set();

export function createExplorerPanel(stage: VaultStage, vaults: Vaults, onError: (e: unknown) => void) {
  const engine = createExplorer(stage);
  const canvas = stage.renderer.domElement as HTMLCanvasElement;
  const info = $<HTMLElement>('#cell-info');
  const table = $<HTMLTableElement>('#cell-table');
  const hint = $<HTMLElement>('#explorer-hint');
  const compare = $<HTMLSelectElement>('#compare');
  const differencesRow = $<HTMLElement>('#differences-row');
  const differences = $<HTMLInputElement>('#differences');
  const labels = $<HTMLElement>('#split-labels');
  const tiers = $<HTMLInputElement>('#tiers');
  const slice = $<HTMLInputElement>('#slice');
  const sun = $<HTMLInputElement>('#sun');

  let isOpen = false;
  let cells: CellTable | null = null;
  let main: Vault | null = null;
  let other: Vault | null = null;
  let piece: number | null = null;

  const map = createPlanMap(vaults.plan, (placed) => choose(placed));
  $('#plan-map').append(map.element);

  /* ——— what you touched ——— */

  const describe = () => {
    if (!cells || !main) return;
    table.classList.toggle('is-empty', piece === null);
    const title = document.createElement('h3');
    const text = document.createElement('p');
    info.replaceChildren(title, text);
    if (piece === null) {
      title.textContent = 'The drawing';
      text.textContent = 'Tap a cell in the vault, or a piece here. Darker pieces sit higher.';
      return;
    }
    title.textContent = PIECE[vaults.plan.placed[piece]!.def.kind];
    text.textContent = cells.part(main.key, piece)!.cell
      ? 'A cell: a hollow niche with its own curved roof.'
      : 'A connector: it joins the cells on either side.';
    const [heads, values] = [table.querySelectorAll('th'), table.querySelectorAll('td')];
    READING_KEYS.forEach((key, i) => {
      const part = cells!.part(key, piece!)!;
      values[i]!.innerHTML = `${part.cell ? 'cell' : 'connector'}<br />tier ${part.tier}`;
      const shown = key === main!.key || key === other?.key;
      heads[i]!.classList.toggle('is-shown', shown);
      values[i]!.classList.toggle('is-shown', shown);
    });
  };

  const paint = () => {
    if (!cells || !main) return;
    const changed = other ? cells.different(main.key, other.key) : EMPTY;
    const marked = other && differences.checked ? changed : EMPTY;
    const inVault = (key: ReadingKey | undefined, placed: ReadonlySet<number>) =>
      new Set(
        key ? [...placed].flatMap((p) => cells!.cellOf(key, p) ?? []) : [],
      ) as ReadonlySet<number>;
    const one: ReadonlySet<number> = piece === null ? EMPTY : new Set([piece]);
    engine.setMarks({
      selected: [inVault(main.key, one), inVault(other?.key, one)],
      different: [inVault(main.key, marked), inVault(other?.key, marked)],
    });
    map.paint((p) => cells!.part(main!.key, p)!.tier, cells.tiers(main.key), marked);
    map.select(piece);
    differencesRow.hidden = !other;
    differencesRow.querySelector('span')!.textContent =
      `Mark the ${changed.size} of ${vaults.plan.placed.length} pieces that differ`;
    describe();
  };

  const choose = (placed: number | null) => {
    piece = placed;
    if (placed !== null) {
      hint.classList.add('is-done');
      openTab('cell');
    }
    paint();
  };

  // a tap picks a cell; a drag turns the vault. Both start the same way.
  let down: { x: number; y: number; id: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    down = e.isPrimary ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (isOpen && down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 24) {
      hint.classList.add('is-done');
    }
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!isOpen || !down || down.id !== e.pointerId || !main) return;
    const still = Math.hypot(e.clientX - down.x, e.clientY - down.y) < 7;
    down = null;
    if (!still) return;
    const box = canvas.getBoundingClientRect();
    const hit = engine.pick(e.clientX - box.left, e.clientY - box.top);
    const key = hit?.side === 1 ? other?.key : main.key;
    choose(hit && key ? (cells?.placedOf(key, hit.cell) ?? null) : null);
  });

  /* ——— panels ——— */

  const wide = matchMedia('(min-width: 821px)');
  const low = matchMedia('(max-height: 480px) and (max-width: 950px)');
  const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('#tabs button'));
  function openTab(name: string) {
    for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.tab === name));
    for (const panel of document.querySelectorAll<HTMLElement>('[data-panel]')) {
      panel.classList.toggle('is-open', panel.dataset.panel === name);
    }
  }
  for (const tab of tabs) tab.addEventListener('click', () => openTab(tab.dataset.tab!));

  const frame = () => {
    if (!isOpen) return;
    const tools = $<HTMLElement>('#tools').getBoundingClientRect();
    const top = $<HTMLElement>('#topbar').offsetHeight;
    const beside = wide.matches || low.matches;
    stage.setInsets({
      top,
      left: 0,
      right: beside ? tools.width : 0,
      bottom: beside ? 0 : tools.height,
    });
    engine.resize();
    nameSides();
  };

  const nameSides = () => {
    labels.classList.toggle('is-on', !!other);
    if (!main || !other) return;
    const top = $<HTMLElement>('#topbar').offsetHeight;
    const names = [VAULT_NAME[main.key], VAULT_NAME[other.key]];
    stage.regions().forEach((r, i) => {
      const label = labels.children[i] as HTMLElement | undefined;
      if (!label) return;
      label.textContent = names[i]!;
      label.style.left = `${r.x + 12}px`;
      label.style.top = `${r.y - top + 12}px`;
    });
    hint.classList.add('is-done');
  };

  /* ——— controls ——— */

  $('#tools').addEventListener('input', () => hint.classList.add('is-done'));

  const sayTiers = () => {
    $('#tiers-out').textContent = `${tiers.value} of ${tiers.max}`;
  };
  const saySlice = () => {
    const v = Number(slice.value);
    $('#slice-out').textContent = v === 0 ? 'closed' : v === 50 ? 'in half' : `${v}%`;
  };
  const saySun = () => {
    $('#sun-out').textContent = `${sun.value}°`;
  };

  const setTierRange = () => {
    if (!main) return;
    const full = tiers.value === tiers.max;
    tiers.max = String(Math.max(main.rig.maxTier, other?.rig.maxTier ?? 0));
    if (full) tiers.value = tiers.max;
    sayTiers();
  };

  const radio = (name: string, value: string) => {
    $<HTMLInputElement>(`input[name="${name}"][value="${value}"]`).checked = true;
  };

  const busy = (on: boolean) => $('#tools').setAttribute('aria-busy', String(on));

  for (const input of document.querySelectorAll<HTMLInputElement>('input[name="vault"]')) {
    input.addEventListener('change', async () => {
      busy(true);
      try {
        const next = await vaults.load(input.value as ReadingKey);
        if (!input.checked || !isOpen) return;
        if (other === next) clearCompare();
        main = next;
        engine.setVault(next);
        setTierRange();
        offerCompare();
        paint();
        nameSides();
      } catch (e) {
        onError(e);
      } finally {
        busy(false);
      }
    });
  }

  const offerCompare = () => {
    for (const option of compare.options) option.disabled = option.value === main?.key;
  };
  const clearCompare = () => {
    other = null;
    compare.value = '';
    engine.setCompare(null);
  };
  compare.addEventListener('change', async () => {
    const key = compare.value as ReadingKey | '';
    busy(true);
    try {
      const next = key ? await vaults.load(key) : null;
      if (compare.value !== key || !isOpen) return;
      if (next) {
        other = next;
        engine.setCompare(next);
      } else clearCompare();
      setTierRange();
      paint();
      frame();
      nameSides();
    } catch (e) {
      onError(e);
    } finally {
      busy(false);
    }
  });
  differences.addEventListener('change', paint);

  for (const input of document.querySelectorAll<HTMLInputElement>('input[name="view"]')) {
    input.addEventListener('change', () => engine.setView(input.value as ExplorerView));
  }
  tiers.addEventListener('input', () => {
    sayTiers();
    engine.setTiers(Number(tiers.value));
  });
  slice.addEventListener('input', () => {
    saySlice();
    // a cut seen from beneath is only a missing wall; show it from outside
    if (Number(slice.value) > 0 && $<HTMLInputElement>('input[value="beneath"]').checked) {
      radio('view', 'outside');
      engine.setView('outside');
    }
    engine.setSlice(Number(slice.value) / 100);
  });
  sun.addEventListener('input', () => {
    saySun();
    engine.setSun(Number(sun.value));
  });

  $('#build').addEventListener('click', () => {
    tiers.value = tiers.max;
    sayTiers();
    engine.build();
  });

  $('#save-picture').addEventListener('click', () => {
    const shot = document.createElement('canvas');
    stage.captureFrame(shot, () => {
      // the canvas is transparent; the picture needs its sky
      const out = document.createElement('canvas');
      out.width = shot.width;
      out.height = shot.height;
      const ctx = out.getContext('2d')!;
      const sky = ctx.createLinearGradient(0, 0, 0, out.height);
      const colour = (name: string) =>
        getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      sky.addColorStop(0, colour('--night'));
      sky.addColorStop(0.45, colour('--lajvard'));
      sky.addColorStop(1, colour('--dusk'));
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(shot, 0, 0);
      out.toBlob((blob) => {
        if (!blob) return;
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `muqarnas-${main ? VAULT_NAME[main.key].replace(' ', '-').toLowerCase() : 'vault'}.png`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(link.href), 4000);
      }, 'image/png');
    });
  });

  return {
    async open() {
      isOpen = true;
      const [vault, table] = await Promise.all([
        main ? Promise.resolve(main) : vaults.load('a'),
        vaults.cells(),
      ]);
      if (!isOpen) return;
      main = vault;
      cells = table;
      other = null;
      piece = null;
      compare.value = '';
      slice.value = '0';
      offerCompare();
      radio('vault', main.key);
      radio('view', 'beneath');
      hint.classList.remove('is-done');
      engine.setView('beneath');
      frame();
      engine.setSun(Number(sun.value));
      engine.open(main);
      tiers.max = String(main.rig.maxTier);
      tiers.value = tiers.max;
      sayTiers();
      saySlice();
      saySun();
      nameSides();
      openTab('cell');
      paint();
    },
    close() {
      isOpen = false;
      engine.close();
    },
    frame,
  };
}
