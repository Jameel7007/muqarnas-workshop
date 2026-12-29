import type Lenis from 'lenis';
import { ScrollTrigger } from '@muqarnas/scenes';

/**
 * Tracks are sized in screens, so turning a phone changes every offset on the
 * page. This remembers which track the reader was in, and how far through it,
 * and puts them back there once the new layout has settled.
 */
export function keepPlaceOnResize(lenis: Lenis, onSettled: () => void): () => void {
  type Track = { el: HTMLElement; top: number; height: number };
  const measure = (): Track[] =>
    Array.from(document.querySelectorAll<HTMLElement>('.track')).map((el) => ({
      el,
      top: el.offsetTop,
      height: el.offsetHeight,
    }));

  let tracks = measure();
  let width = window.innerWidth;
  let anchor: { el: HTMLElement; progress: number } | null = null;
  let timer: number | undefined;
  const touch = navigator.maxTouchPoints > 0 || matchMedia('(pointer: coarse)').matches;

  const settle = () => {
    // a phone's address bar sliding away changes the height on every swipe;
    // answering that would move the page under the reader's finger
    if (touch && !anchor && Math.abs(window.innerWidth - width) <= 1) return;
    if (!anchor) {
      const y = lenis.scroll;
      const at = tracks.find((t) => y >= t.top && y < t.top + t.height) ?? tracks[0]!;
      anchor = { el: at.el, progress: Math.min(1, Math.max(0, (y - at.top) / at.height)) };
    }
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      lenis.resize();
      ScrollTrigger.refresh();
      if (anchor) {
        lenis.scrollTo(anchor.el.offsetTop + anchor.el.offsetHeight * anchor.progress, {
          immediate: true,
        });
        ScrollTrigger.update();
      }
      tracks = measure();
      width = window.innerWidth;
      anchor = null;
      onSettled();
    }, 160);
  };
  window.addEventListener('resize', settle, { passive: true });
  return settle;
}
