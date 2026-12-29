import type Lenis from 'lenis';
import { gsap, prefersReducedMotion } from '@muqarnas/scenes';
import { cueAt, speedAt, storySeconds, type TimedAct } from './timeline.js';

/**
 * The story's interface: which chapter you are in, the plate of text, the
 * play button, and every way of moving between chapters. It reads the scroll
 * position and nothing else, so dragging the scrollbar, playing, tapping a
 * chapter and following a link all go through one path.
 */

interface Act extends TimedAct {
  readonly slug: string;
  readonly track: HTMLElement;
  readonly section: HTMLElement;
  readonly title: string;
  readonly cueEls: readonly HTMLElement[];
}

export type Place = 'home' | 'chapter' | 'ending';

export interface StoryOptions {
  readonly lenis: Lenis;
  /** Called when the reader crosses into another part of the page. */
  readonly onPlace: (place: Place) => void;
}

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

export function createStory({ lenis, onPlace }: StoryOptions) {
  const html = document.documentElement;
  const homeTrack = $('[data-act="home"]');
  const endingTrack = $('[data-act="ending"]');

  const words = (cue: HTMLElement) =>
    cue.querySelector(`.${html.dataset.level}`)?.textContent?.trim().split(/\s+/).length ?? 0;

  const measure = (): Act[] =>
    Array.from(document.querySelectorAll<HTMLElement>('.chapter')).map((section) => {
      const slug = section.dataset.slug!;
      const track = $(`[data-act="${slug}"]`);
      const cueEls = Array.from(section.querySelectorAll<HTMLElement>('.cue'));
      return {
        slug,
        track,
        section,
        title: section.querySelector('h2')!.textContent!,
        cueEls,
        top: track.offsetTop,
        height: track.offsetHeight,
        cues: cueEls.map((c) => Number(c.dataset.at)),
        words: cueEls.map(words),
      };
    });
  let acts = measure();

  /* ——— chapter buttons: the bar on wide screens, the list on phones ——— */

  const segments = $('#segments');
  const list = $('#chapters-list');
  const dialog = $<HTMLDialogElement>('#chapters');
  const buttons = acts.map((act, i) => {
    const make = (parent: HTMLElement, text: string) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.addEventListener('click', () => {
        dialog.close();
        goTo(i);
      });
      li.append(b);
      parent.append(li);
      return b;
    };
    const short = make(segments, act.section.dataset.short!);
    short.setAttribute('aria-label', `Chapter ${i + 1}: ${act.title}`);
    short.title = act.title;
    return [short, make(list, act.title)] as const;
  });
  $('#chapters-open').addEventListener('click', () => {
    pause();
    dialog.showModal();
  });
  dialog.querySelector('[data-close]')!.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });

  /* ——— reading the position ——— */

  const count = $('#chapters-count');
  let place: Place | null = null;
  let current = -1;
  let cue = -1;

  const placeAt = (scroll: number): [Place, number] => {
    const first = acts[0]!;
    // the melt between home and chapter one is still the end of home
    if (scroll < first.top - 1) {
      return scroll < homeTrack.offsetHeight * 0.55 ? ['home', -1] : ['chapter', 0];
    }
    if (scroll >= endingTrack.offsetTop - 1) return ['ending', acts.length - 1];
    let found = 0;
    acts.forEach((act, i) => {
      if (scroll >= act.top - 1) found = i;
    });
    return ['chapter', found];
  };

  const read = () => {
    const scroll = lenis.scroll;
    const [nextPlace, index] = placeAt(scroll);
    if (nextPlace !== place) {
      place = nextPlace;
      onPlace(place);
      if (place === 'home') remember('');
    }
    if (index < 0) {
      current = -1;
      return;
    }
    const act = acts[index]!;
    const p = Math.min(1, Math.max(0, (scroll - act.top) / act.height));
    if (index !== current) {
      current = index;
      cue = -1;
      acts.forEach((a, i) => a.section.classList.toggle('is-current', i === index));
      buttons.forEach((pair, i) =>
        pair.forEach((b) => b.setAttribute('aria-current', String(i === index))),
      );
      count.textContent = `${index + 1} of ${acts.length}`;
      if (place === 'chapter') remember(act.slug);
    }
    buttons.forEach(([segment], i) =>
      segment.style.setProperty('--done', String(i < index ? 1 : i > index ? 0 : p)),
    );
    const nextCue = cueAt(act.cues, p);
    if (nextCue !== cue) {
      cue = nextCue;
      act.cueEls.forEach((el, i) => el.classList.toggle('is-current', i === cue));
    }
  };

  // the address follows the reader, so any chapter can be linked or resumed
  let quiet = false;
  const remember = (slug: string) => {
    if (quiet) return;
    history.replaceState(null, '', slug ? `#${slug}` : location.pathname + location.search);
  };

  /* ——— playing ——— */

  const playButton = $('#play');
  const label = playButton.querySelector('span')!;
  let playing = false;
  let speed = 0;
  /** A glide to another chapter is under way; playing resumes when it lands. */
  let jumping = false;

  const tick = (_time: number, delta: number) => {
    if (!playing || jumping) return;
    const wanted = speedAt(acts, lenis.scroll, window.innerHeight);
    speed += (wanted - speed) * Math.min(1, delta / 350);
    const next = lenis.scroll + (speed * Math.min(delta, 100)) / 1000;
    const end = endingTrack.offsetTop + 2;
    lenis.scrollTo(Math.min(next, end), { immediate: true });
    if (next >= end) pause();
  };
  gsap.ticker.add(tick);

  const show = () => {
    playButton.setAttribute('aria-pressed', String(playing));
    label.textContent = playing ? 'Pause' : 'Play';
  };
  function pause() {
    if (!playing) return;
    playing = false;
    show();
  }
  function play() {
    if (playing) return;
    if (lenis.scroll >= endingTrack.offsetTop - 2) lenis.scrollTo(acts[0]!.top, { immediate: true });
    speed = 0;
    playing = true;
    show();
  }
  const toggle = () => (playing ? pause() : play());
  playButton.addEventListener('click', toggle);

  // taking the wheel back is how you pause
  const takeOver = () => {
    jumping = false;
    pause();
  };
  window.addEventListener('wheel', takeOver, { passive: true });
  window.addEventListener('touchmove', takeOver, { passive: true });

  /* ——— moving ——— */

  const scrollTo = (top: number, near: boolean) => {
    const instant = !near || prefersReducedMotion();
    jumping = !instant;
    if (instant) {
      lenis.scrollTo(top, { immediate: true });
      read();
    } else {
      lenis.scrollTo(top, { duration: 1.1, onComplete: () => (jumping = false) });
    }
  };
  function goTo(index: number) {
    const act = acts[Math.min(acts.length - 1, Math.max(0, index))]!;
    speed = 0;
    // a jump over several chapters would flash through all of them
    scrollTo(act.top + 2, Math.abs(act.top - lenis.scroll) < window.innerHeight * 5);
  }
  const next = () => {
    if (current === acts.length - 1) {
      pause();
      scrollTo(endingTrack.offsetTop + 2, true);
    } else goTo(current + 1);
  };
  const previous = () => {
    const act = acts[Math.max(0, current)]!;
    // like any player: the first press restarts, the second goes back
    const far = lenis.scroll - act.top > act.height * 0.12;
    goTo(place === 'ending' ? acts.length - 1 : far ? current : current - 1);
  };
  $('#next').addEventListener('click', next);
  $('#prev').addEventListener('click', previous);

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || html.dataset.place === 'explorer') return;
    if (dialog.open || html.classList.contains('is-text')) return;
    const on = e.target instanceof Element ? e.target.closest('input, select, button, a') : null;
    if (e.key === 'ArrowRight' && !on?.matches('input, select')) next();
    else if (e.key === 'ArrowLeft' && !on?.matches('input, select')) previous();
    else if (e.key === ' ' && !on) toggle();
    else {
      if (/^(Arrow|Page|Home|End)/.test(e.key)) takeOver();
      return;
    }
    e.preventDefault();
  });

  lenis.on('scroll', read);

  return {
    read,
    play,
    pause,
    /** Start chapter one from the beginning, playing. */
    watch() {
      jumping = false;
      lenis.scrollTo(acts[0]!.top + 2, { immediate: true });
      read();
      play();
    },
    home() {
      pause();
      scrollTo(0, lenis.scroll < window.innerHeight * 5);
    },
    begin: () => goTo(0),
    /** Open the chapter a link names; false if it names something else. */
    openSlug(slug: string): boolean {
      const i = acts.findIndex((a) => a.slug === slug);
      if (i < 0) return false;
      lenis.scrollTo(acts[i]!.top + 2, { immediate: true });
      read();
      return true;
    },
    /** After a resize or a change of reading level. */
    refresh() {
      acts = measure();
      cue = -1;
      current = -1;
      read();
    },
    /** While something else owns the screen, leave the address bar alone. */
    setQuiet(value: boolean) {
      quiet = value;
      if (!quiet && place === 'chapter') remember(acts[current]!.slug);
    },
    address: () => (current >= 0 && place === 'chapter' ? `#${acts[current]!.slug}` : ''),
    seconds: () => storySeconds(acts, window.innerHeight),
  };
}

export type Story = ReturnType<typeof createStory>;
