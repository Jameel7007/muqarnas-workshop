/**
 * The words a visitor can tap. Meanings are written for someone reading in
 * their second language: short sentences, no word harder than the one being
 * explained. `say` is a plain-English guide, not phonetic notation.
 */
export interface Word {
  readonly word: string;
  readonly native?: { readonly text: string; readonly lang: 'ar' | 'fa' };
  readonly say: string;
  readonly meaning: string;
}

export const GLOSSARY: Readonly<Record<string, Word>> = {
  muqarnas: {
    word: 'muqarnas',
    native: { text: 'مقرنص', lang: 'ar' },
    say: 'moo-KAR-nas',
    meaning:
      'A ceiling made of many small hollow shapes, one row above another, like honeycomb. You can find it in buildings from Spain to Central Asia.',
  },
  miqyas: {
    word: 'miqyās',
    native: { text: 'مقياس', lang: 'ar' },
    say: 'mik-YAHS',
    meaning:
      'The Arabic word for a measure. Here it is the one length that every other length comes from.',
  },
  kashi: {
    word: 'al-Kāshī',
    native: { text: 'الكاشي', lang: 'ar' },
    say: 'al-KAH-shee',
    meaning:
      'A mathematician and astronomer who worked in Samarkand. His book The Key to Arithmetic (1427) explains how to measure a muqarnas.',
  },
  tadil: {
    word: 'taʿdīl',
    native: { text: 'تعديل', lang: 'ar' },
    say: 'ta-DEEL',
    meaning:
      'A number you multiply by to correct or convert a measurement. This one turns a width into an area.',
  },
  rhombus: {
    word: 'rhombus',
    say: 'ROM-bus',
    meaning:
      'A shape with four equal sides, like a square that has been pushed over. In everyday English people often call it a diamond.',
  },
  cell: {
    word: 'cell',
    say: 'sell',
    meaning:
      'One small hollow niche with a curved roof. A muqarnas is made of hundreds of them.',
  },
  tier: {
    word: 'tier',
    say: 'teer (it sounds like “tear” from crying)',
    meaning: 'One level in a stack. A wedding cake has tiers, and so does a muqarnas.',
  },
  takht: {
    word: 'Takht-i Sulaymān',
    native: { text: 'تخت سلیمان', lang: 'fa' },
    say: 'takht-ee soo-lay-MAHN',
    meaning:
      'The ruins of a palace in north-west Iran, rebuilt in the 1270s. The name is Persian for “Throne of Solomon”. The plaster plate was found there.',
  },
};

/** Wire every `.term` button to the one shared word card. */
export function bindGlossary(onOpen: () => void): void {
  const card = document.querySelector<HTMLElement>('#word')!;
  const title = card.querySelector<HTMLElement>('#word-title')!;
  const say = card.querySelector<HTMLElement>('#word-say')!;
  const meaning = card.querySelector<HTMLElement>('#word-meaning')!;
  let from: HTMLElement | null = null;
  let closedAt = 0;

  const place = (term: HTMLElement) => {
    const gap = 10;
    const t = term.getBoundingClientRect();
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    const left = Math.min(Math.max(gap, t.left), window.innerWidth - w - gap);
    const above = t.top - h - gap;
    card.style.left = `${left}px`;
    card.style.top = `${above > gap ? above : Math.min(t.bottom + gap, window.innerHeight - h - gap)}px`;
  };

  document.addEventListener('click', (event) => {
    const term = (event.target as Element | null)?.closest<HTMLElement>('.term');
    const entry = term && GLOSSARY[term.dataset.term ?? ''];
    if (!term || !entry) return;
    // a second tap on the same word closes its card (the browser's own light
    // dismiss has already done so by the time the click arrives)
    if (from === term && !card.matches(':popover-open') && Date.now() - closedAt < 350) return;
    title.replaceChildren(entry.word);
    if (entry.native) {
      const native = document.createElement('span');
      native.lang = entry.native.lang;
      native.dir = 'rtl';
      native.textContent = entry.native.text;
      title.append(native);
    }
    say.textContent = `Say: ${entry.say}`;
    meaning.textContent = entry.meaning;
    card.showPopover();
    place(term);
    from?.removeAttribute('aria-expanded');
    from = term;
    term.setAttribute('aria-expanded', 'true');
    onOpen();
  });

  card.addEventListener('toggle', (event) => {
    if ((event as ToggleEvent).newState !== 'closed') return;
    closedAt = Date.now();
    from?.removeAttribute('aria-expanded');
  });
}
