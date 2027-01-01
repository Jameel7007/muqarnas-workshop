import Lenis from 'lenis';
import { Box3, type Object3D } from 'three';
import { PLATE_FIELD_SPAN } from '@muqarnas/plan';
import { createVaultStage, plasterMaterial, type StageInsets } from '@muqarnas/render';
import {
  ScrollTrigger,
  bindCutDissolve,
  bindScrubbedScene,
  cascadeTiers,
  createScene1,
  createScene2,
  createScene3,
  createScene4,
  createScene5,
  createScene6,
  createScene7,
  createScene8,
  createScene9,
  explorerLight,
  gsap,
  makePlanLines,
  makeScene1Objects,
  makeScene2Objects,
  makeScene3Objects,
  makeScene4Objects,
  makeScene9Objects,
  poseFor,
  prefersReducedMotion,
} from '@muqarnas/scenes';
import { createExplorerPanel } from './explorer-panel.js';
import { bindGlossary } from './glossary.js';
import { keepPlaceOnResize } from './keep-place.js';
import { createStory } from './story.js';
import { createVaults } from './vaults.js';

/**
 * The page: an opening under the vault, the story that scrolls or plays, and
 * the explorer. One canvas serves all three. Each part of the scroll has a
 * "world", the objects it shows and the edges its panels cover, and only one
 * world is ever on stage.
 */

type Destination = 'home' | 'watch' | 'story' | 'explore' | 'read';

const html = document.documentElement;
const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const status = $('#status');
html.dataset.place = 'home';

/* ——— things that work before, and without, the 3D ——— */

for (const input of document.querySelectorAll<HTMLInputElement>('input[name="level"]')) {
  input.checked = input.value === html.dataset.level;
  input.addEventListener('change', () => {
    html.dataset.level = input.value;
    try {
      localStorage.setItem('muqarnas-level', input.value);
    } catch {
      // private browsing: the choice lasts as long as the page does
    }
    document.dispatchEvent(new Event('levelchange'));
  });
}

let waiting: Destination | null = null;
let go: (to: Destination) => void = (to) => {
  if (to === 'read') {
    html.classList.add('is-text');
    return;
  }
  // tapped before the vault was ready: remember it and go the moment it is
  waiting = to;
  status.textContent = 'Almost ready…';
};
const early = (window as { earlyTap?: Destination }).earlyTap;
if (early) go(early);

document.addEventListener('click', (e) => {
  const from = e.target as Element | null;
  const button = from?.closest<HTMLElement>('[data-go]');
  if (button) return go(button.dataset.go as Destination);
  const link = from?.closest<HTMLAnchorElement>('a[href^="#"]');
  const to = link?.getAttribute('href')?.slice(1);
  if (to === 'home' || to === 'story' || to === 'explore' || to === 'read') {
    e.preventDefault();
    go(to);
  }
});

/* ——— the piece ——— */

async function main() {
  const smooth = !prefersReducedMotion();
  const lenis = new Lenis({ autoRaf: false, smoothWheel: smooth, syncTouch: false });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((time) => lenis.raf(time * 1000));
  gsap.ticker.lagSmoothing(0);

  status.textContent = 'Getting the vault ready…';
  const stage = await createVaultStage($('#stage'), { forceWebGL: webglOnly(), onLost: recover });
  const canvas = stage.renderer.domElement as HTMLCanvasElement;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'A three-dimensional muqarnas vault. The story text describes it.');
  // OrbitControls claims every touch on its canvas even while switched off;
  // the story needs one-finger scrolling back
  canvas.style.touchAction = 'pan-y';
  stage.controls.enabled = false;

  const material = plasterMaterial();
  const everything: Object3D[] = [];
  const add = <T extends Object3D>(object: T, parent: Object3D = stage.scene): T => {
    object.visible = false;
    everything.push(object);
    parent.add(object);
    return object;
  };
  const vaults = createVaults(material, (mesh) => add(mesh, stage.sliceable));
  const { plan } = vaults;
  const [a, b] = await Promise.all([vaults.load('a'), vaults.load('b')]);

  const planLines = add(makePlanLines(plan));
  const s1 = makeScene1Objects(material, { half: PLATE_FIELD_SPAN.toNumber() });
  const s2 = makeScene2Objects();
  const s3 = makeScene3Objects(plan);
  const s4 = makeScene4Objects(plan);
  const s9 = makeScene9Objects();
  for (const s of [s1, s2, s3, s4, s9]) add(s.group);

  /* ——— worlds ——— */

  const phone = matchMedia('(max-width: 820px)');
  const onSide = matchMedia('(max-height: 480px) and (max-width: 950px)');
  const stacked = () => phone.matches && !onSide.matches;
  const size = () => ({ w: window.innerWidth, h: window.innerHeight });

  /** Space the story plate and the player take, so no scene sits behind them. */
  const storyInsets = (): StageInsets => {
    const top = $('#topbar').offsetHeight;
    const player = $('#player').offsetHeight;
    if (stacked()) {
      const plate = html.dataset.level === 'simple' ? 236 : 310;
      return { top, right: 0, left: 0, bottom: player + Math.min(plate, size().h * 0.48) };
    }
    const plate = $('#plate').getBoundingClientRect();
    return { top, right: 0, left: plate.right, bottom: player };
  };
  const homeInsets = (): StageInsets =>
    stacked()
      ? { top: 0, right: 0, left: 0, bottom: size().h * 0.42 }
      : { top: 0, right: 0, left: size().w * 0.22, bottom: size().h * 0.22 };
  const endingInsets = (): StageInsets => {
    const { top, bottom } = { top: $('#topbar').offsetHeight, bottom: $('#player').offsetHeight };
    return stacked()
      ? { top, right: 0, left: 0, bottom: Math.min(bottom + $('#ending').offsetHeight + 16, size().h * 0.8 - top) }
      : { top, right: 0, left: size().w * (onSide.matches ? 0.5 : 0.44), bottom };
  };

  /** Everything the page shows right now, redrawn on demand. */
  let redraw = () => {};
  let exploring = false;
  let world: 'home' | 'chapter' | 'ending' = 'home';

  const stageWorld = (
    kind: typeof world,
    objects: readonly Object3D[],
    insets: () => StageInsets,
    draw: (p: number) => void,
  ) => {
    return (p: number) => {
      const paint = () => {
        world = kind;
        for (const o of everything) o.visible = objects.includes(o);
        // chapter nine fades the plaster away; everywhere else it is solid
        material.transparent = false;
        material.opacity = 1;
        material.visible = true;
        stage.setInsets(insets());
        draw(p);
      };
      redraw = paint;
      if (!exploring) paint();
    };
  };

  /* ——— the opening and the ending: a vault, and a sun that keeps moving ——— */

  let sunDeg = 28;
  // from outside, start with the sun on the side the visitor sees
  const sunFor = (view: 'beneath' | 'outside') => (view === 'beneath' ? sunDeg : sunDeg + 270);
  const stand = (view: 'beneath' | 'outside') => () => {
    a.rig.update(cascadeTiers(1, a.rig.maxTier));
    const { position, target } = poseFor(view, stage.camera);
    stage.camera.position.copy(position);
    stage.controls.target.copy(target);
    stage.controls.update();
    stage.applyLighting(explorerLight(view, sunFor(view)));
  };
  if (smooth) {
    // thirty steps a second are plenty for a sun this slow, and half the work
    let since = 0;
    gsap.ticker.add((_time, delta) => {
      if (exploring || world === 'chapter') return;
      since += Math.min(delta, 100);
      if (since < 30) return;
      sunDeg = (sunDeg + (since / 1000) * 5) % 360;
      since = 0;
      const view = world === 'home' ? 'beneath' : 'outside';
      stage.applyLighting(explorerLight(view, sunFor(view)));
    });
  }

  a.rig.geometry.computeBoundingBox();
  const crownZ = (a.rig.geometry.boundingBox ?? new Box3()).max.z;

  const home = $('#home');
  const homeScene = stageWorld('home', [a.mesh], homeInsets, stand('beneath'));
  const scenes: [act: string, scene: (p: number) => void][] = [
    [
      'home',
      (p) => {
        homeScene(p);
        const shown = 1 - Math.min(1, Math.max(0, (p - 0.08) / 0.5));
        home.style.opacity = String(shown);
        home.inert = shown < 0.5;
      },
    ],
    ['i-square-and-circle', stageWorld('chapter', [s1.group], storyInsets, createScene1(s1, stage))],
    [
      'ii-the-module',
      stageWorld(
        'chapter',
        [s2.group],
        storyInsets,
        createScene2(s2, stage, { numerals: $('#numerals') }),
      ),
    ],
    ['iii-the-alphabet', stageWorld('chapter', [s3.group], storyInsets, createScene3(s3, stage))],
    ['iv-the-plan', stageWorld('chapter', [s4.group], storyInsets, createScene4(s4, stage))],
    [
      'v-the-lift',
      stageWorld(
        'chapter',
        [a.mesh, planLines],
        storyInsets,
        createScene5(a.rig, stage, { planLines }),
      ),
    ],
    [
      'vi-tier-on-tier',
      stageWorld(
        'chapter',
        [a.mesh, planLines],
        storyInsets,
        createScene6({ rig: a.rig, crownZ, planLines }, stage),
      ),
    ],
    [
      'vii-the-same-plan-twice',
      stageWorld(
        'chapter',
        [a.mesh, b.mesh, planLines],
        storyInsets,
        createScene7({ rigA: a.rig, rigB: b.rig, meshA: a.mesh, meshB: b.mesh, planLines }, stage),
      ),
    ],
    ['viii-the-day', stageWorld('chapter', [b.mesh], storyInsets, createScene8({ rig: b.rig }, stage))],
    [
      'ix-the-return',
      stageWorld(
        'chapter',
        [b.mesh, planLines, s9.group],
        storyInsets,
        createScene9({ rig: b.rig, planLines, plaster: material }, s9, stage),
      ),
    ],
    ['ending', stageWorld('ending', [a.mesh], endingInsets, stand('outside'))],
  ];
  for (const [act, scene] of scenes) bindScrubbedScene($(`[data-act="${act}"]`), scene);

  // a cross-dissolve over each hard cut: the last frame melts into the next
  const dissolve = $<HTMLCanvasElement>('#dissolve');
  for (const runway of document.querySelectorAll<HTMLElement>('.runway.cut')) {
    bindCutDissolve(runway, dissolve, (target, done) => stage.captureFrame(target, done));
  }

  /* ——— story and explorer ——— */

  const story = createStory({
    lenis,
    onPlace(place) {
      if (!exploring) html.dataset.place = place;
    },
  });
  story.setQuiet(true); // the address still names where the reader wants to go
  bindGlossary(() => story.pause());
  document.addEventListener('levelchange', () => {
    story.refresh();
    if (!exploring) redraw();
  });

  const explorer = createExplorerPanel(stage, vaults, fail);
  const openExplorer = () => {
    if (exploring) return;
    exploring = true;
    story.pause();
    story.setQuiet(true);
    lenis.stop();
    dissolve.style.visibility = 'hidden';
    for (const o of everything) o.visible = false;
    html.dataset.place = 'explorer';
    history.replaceState(null, '', '#explore');
    void explorer.open().catch(fail);
  };
  const closeExplorer = () => {
    if (!exploring) return;
    explorer.close();
    exploring = false;
    story.setQuiet(false);
    lenis.start();
    dissolve.style.visibility = '';
    html.dataset.place = world;
    history.replaceState(null, '', story.address() || location.pathname + location.search);
    redraw();
  };
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented) closeExplorer();
  });

  const settle = keepPlaceOnResize(lenis, () => {
    story.refresh();
    if (!exploring) redraw();
  });
  stage.onResize(() => {
    if (resizing) return;
    resizing = true;
    // the listener also fires for inset changes this very code makes
    queueMicrotask(() => {
      resizing = false;
    });
    settleIfWindowChanged();
    if (exploring) explorer.frame();
  });
  let resizing = false;
  let known = `${window.innerWidth}x${window.innerHeight}`;
  const settleIfWindowChanged = () => {
    const now = `${window.innerWidth}x${window.innerHeight}`;
    if (now !== known) {
      known = now;
      settle();
    }
  };

  const setText = (on: boolean) => {
    html.classList.toggle('is-text', on);
    if (on) lenis.stop();
    else if (!exploring) lenis.start();
  };

  go = (to) => {
    if (to === 'read') {
      closeExplorer();
      story.pause();
      setText(true);
      history.replaceState(null, '', '#read');
      window.scrollTo(0, 0);
      return;
    }
    const wasText = html.classList.contains('is-text');
    if (wasText) setText(false);
    if (to === 'explore') return openExplorer();
    const wasExploring = exploring;
    closeExplorer();
    if (to === 'home') story.home();
    else if (to === 'watch') {
      story.watch();
      $('#play').focus({ preventScroll: true });
    } else if (!(wasExploring && world === 'chapter')) story.begin();
  };

  const follow = () => {
    const slug = location.hash.slice(1);
    if (slug === 'explore' || slug === 'read') go(slug);
    else if (slug === 'story') go('story');
    else if (slug) story.openSlug(slug);
  };
  window.addEventListener('hashchange', follow);

  /* ——— curtain up ——— */

  ScrollTrigger.refresh();
  homeScene(0);
  story.read();
  // compile the first pipelines while the poster still covers the canvas;
  // otherwise the first swipe on a phone pays for them
  await stage.renderer.compileAsync(stage.scene, stage.camera);
  await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
  status.textContent = '';
  html.classList.add('is-ready');
  if (!exploring) story.setQuiet(false);
  if (waiting) go(waiting);
  else follow();

  if (import.meta.env.DEV) Object.assign(window, { muqarnas: { stage, story, explorer } });
}

/*
 * A graphics device can vanish at any time: a driver update, a laptop waking
 * up, a browser short of memory. The first time, load again on WebGL, which
 * asks less of the machine; the address already holds the chapter. If that
 * goes too, there is still the text.
 */
let leaving = false;
window.addEventListener('pagehide', () => (leaving = true));
window.addEventListener('pageshow', () => (leaving = false));

function webglOnly(): boolean {
  try {
    return sessionStorage.getItem('muqarnas-webgl') === 'yes';
  } catch {
    return false;
  }
}

function recover(): void {
  if (leaving) return; // the browser lets go of the device on the way out
  if (webglOnly()) return fail(new Error('the graphics device was lost twice'));
  try {
    sessionStorage.setItem('muqarnas-webgl', 'yes');
  } catch {
    return fail(new Error('the graphics device was lost'));
  }
  location.reload();
}

/** No 3D on this device: the story is still here, as a page to read. */
function fail(error: unknown): void {
  console.error(error);
  html.classList.add('is-text', 'no-3d');
  go = () => $('#story').scrollIntoView();
  status.textContent =
    'The 3D vault can’t run in this browser. Here is the story to read instead. To see the vault, try a recent version of Chrome, Edge or Safari.';
}

void main().catch(fail);
