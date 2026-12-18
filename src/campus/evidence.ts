// The evidence board (stories 2 and 3). The story's suspects with their portraits (story 2: Jay, Asha,
// Sumit; story 3: Jay, Asha, Lucia) and every clue card found so far, gold or silver, plus a last column
// (story 2: clues that point at no one yet; story 3: the outsiders, who can be accused: `otherSuspect`).
//
//   openBoard(…, mode 'view')    read-only, from the end of mission 4 and the pause menu
//   openBoard(…, mode 'accuse')  mission 9: pick a suspect, then put one clue card on each of
//                                three questions (drag it, or tap the card then the question; Tab
//                                and Enter work too). A filled question tapped with no card in hand
//                                gives its card back to the hand. A line under the title says what
//                                to do next. Wrong suspect: the clearing cards light up and it costs
//                                15 minutes. Right suspect, weak card: each question shows whether
//                                its card holds up, and a wrong one says why (`why`).
//                                Right: red string joins the cards, Sumit's portrait goes cold (C7).
//
// Colour has one meaning each (campus.css): red = the accusation, blue = the card in hand,
// green = holds up or clears someone, gold glow = a hint.

import type { ClueDef, ClueId, Suspect } from './story.ts';
import type { DialogueHost } from './dialogue.ts';

const SUSPECTS: Suspect[] = ['raju', 'asha', 'sumit'];

export interface BoardText {
  boardTitle: string;
  boardSub: string;
  boardOther: string;
  boardEmpty: string;
  boardClose: string;
  accuseTitle: string;
  accuseSub: string;
  accusePick: string;
  accuseGo: string;
  accuseWeak: string;
  accuseWrong: string;
  accuseRight: string;
  /** Help after 2, 3 and 4 failed tries, and the button that solves it. */
  accuseHint1?: string;
  accuseHint2?: string;
  accuseHint3?: string;
  accuseSolve?: string;
  /** The guide line and the reasons a card does not answer its question; defaults in GUIDE. */
  accuseNext?: string;
  accuseHeld?: string;
  accuseReady?: string;
  whyElsewhere?: string;
  whyClears?: string;
  whyAbout?: string;
  whyVague?: string;
  whyNotThis?: string;
}

/** Engine defaults for the guide line and the reasons (the same words fit stories 2 and 3). */
const GUIDE = {
  accuseNext: 'Now tap a card, then the question it answers.',
  accuseHeld: 'Tap a question to pin “{card}” there.',
  accuseReady: 'All three answered. Accuse when you are sure.',
  whyElsewhere: 'True, but it answers question {n}.',
  whyClears: 'This clears {who}. It proves nothing here.',
  whyAbout: 'This card is about {who}.',
  whyVague: 'It does not say who it was.',
  whyNotThis: 'True, but not for this question.',
};

export interface BoardOptions {
  clues: ClueDef[];
  state: (id: string) => 'gold' | 'silver' | null;
  name: (id: Suspect) => string;
  portrait: (id: string) => string | null;
  text: BoardText;
  sound: (name: string) => void;
  mode: 'view' | 'accuse';
  /** The suspect columns (default story 2's three) and the `pointsTo` of the last column (default 'hoodie'). */
  suspects?: Suspect[];
  other?: string;
  /**
   * The last column as someone who can be accused (story 3: the outsiders, the culprit), with a silhouette
   * for a portrait; and its heading (story 3: the supplier's name once a card has named it). Story 2: unset.
   */
  otherSuspect?: Suspect;
  otherName?: string;
  /** Accusation data (mode 'accuse'). */
  questions?: { question: string; accepts: ClueId[] }[];
  culprit?: Suspect;
  clearing?: Partial<Record<Suspect, ClueId[]>>;
  /** A wrong suspect was named (main takes the 15 minutes). */
  onWrong?: (s: Suspect) => void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Opens the board. Resolves when it is closed (view) or the right accusation is made (accuse). */
const TEST = new URLSearchParams(location.search).has('test');

export function openBoard(host: DialogueHost, o: BoardOptions): Promise<void> {
  return new Promise((resolve) => {
    const t = o.text;
    const tx = { ...GUIDE, ...Object.fromEntries(Object.entries(t).filter(([, v]) => v !== undefined)) } as BoardText & typeof GUIDE;
    const accuse = o.mode === 'accuse';
    const ov = host.open('cq-overlay--board');
    const box = el('div', `cq-board entering ${accuse ? 'accuse' : ''}`);
    // The opening cascade ends by 700 ms (campus.css); then the class goes, so it never replays.
    window.setTimeout(() => box.classList.remove('entering'), 900);
    const head = el('div', 'cq-board__head');
    head.append(el('h2', '', accuse ? t.accuseTitle : t.boardTitle), el('p', '', accuse ? t.accuseSub : t.boardSub));
    box.append(head);
    const cols = el('div', 'cq-board__cols');
    const cardEls = new Map<string, HTMLButtonElement>();
    const portraitEls = new Map<Suspect, HTMLElement>();
    let picked: Suspect | null = null;
    let held: string | null = null;
    /** A drag just ended: swallow the click the browser sends after it. */
    let dragged = false;
    const found = o.clues.filter((c) => o.state(c.id));
    const titleOf = (id: string) => o.clues.find((c) => c.id === id)?.title ?? id;
    const nameOf = (s: Suspect) => (s === o.otherSuspect ? o.otherName ?? t.boardOther : o.name(s));
    // Cards settle onto the board one after another, down each column and across (never blocking a tap).
    const delay = (col: number, row: number) => `${Math.min(col * 40 + row * 45, 420)}ms`;
    let colIndex = 0;
    const column = (key: Suspect | 'other') => {
      const col = el('div', `cq-board__col ${key}`);
      const ci = colIndex++;
      if (key === 'other' && o.otherSuspect) {
        const s = o.otherSuspect;
        const who = el('button', 'cq-board__who other pickable');
        who.type = 'button';
        who.append(el('span', 'cq-board__sil'), el('span', '', o.otherName ?? t.boardOther));
        who.disabled = !accuse;
        who.onclick = () => pick(s);
        portraitEls.set(s, who);
        col.append(who);
      } else if (key === 'other') col.append(el('div', 'cq-board__who other', o.otherName ?? t.boardOther));
      else {
        const who = el('button', 'cq-board__who');
        who.type = 'button';
        const url = o.portrait(key);
        if (url) {
          const img = el('img');
          img.src = url;
          img.alt = '';
          who.append(img);
        }
        who.append(el('span', '', o.name(key)));
        who.disabled = !accuse;
        who.onclick = () => pick(key);
        portraitEls.set(key, who);
        col.append(who);
      }
      (col.firstElementChild as HTMLElement).style.setProperty('--d', delay(ci, 0));
      const list = found.filter((c) => (key === 'other' ? c.pointsTo === (o.other ?? 'hoodie') : c.pointsTo === key));
      list.forEach((c, row) => {
        const card = el('button', `cq-board__card ${o.state(c.id)}`);
        card.type = 'button';
        card.dataset.id = c.id;
        card.style.setProperty('--d', delay(ci, row + 1));
        card.append(el('b', '', c.title), el('span', '', c.text));
        card.onclick = () => {
          if (!dragged) grab(c.id);
        };
        card.addEventListener('pointerdown', (e) => startDrag(e, c.id));
        cardEls.set(c.id, card);
        col.append(card);
      });
      if (!list.length) col.append(el('div', 'cq-board__empty', t.boardEmpty));
      cols.append(col);
    };
    for (const s of o.suspects ?? SUSPECTS) column(s);
    column('other');
    box.append(cols);

    // ------------------------------------------------------------------ accusation
    const slots: (string | null)[] = [null, null, null];
    /** After a weak accusation: whether each question's card holds up, and why not. Cleared when it changes. */
    const verdict: ({ ok: boolean; why: string } | null)[] = [null, null, null];
    const slotEls: HTMLButtonElement[] = [];
    const msg = el('div', 'cq-board__msg');
    msg.setAttribute('role', 'status');
    // Help after failed tries (decision 44): a pointer, then glowing cards, then "solve it for me".
    const hintEl = el('div', 'cq-board__hint');
    const solveBtn = el('button', 'cq-btn', t.accuseSolve ?? '');
    let tries = 0;
    /** A result (wrong, weak, right) is showing; the guide line waits for the player's next move. */
    let outcome = false;
    const go = el('button', 'cq-btn cq-btn--primary', t.accuseGo);
    const count = el('small', 'cq-board__count');
    if (accuse) {
      const qs = el('div', 'cq-board__qs');
      (o.questions ?? []).forEach((q, i) => {
        const slot = el('button', 'cq-board__slot');
        slot.type = 'button';
        const label = el('small', 'cq-board__q');
        label.append(el('i', 'cq-board__qn', String(i + 1)), document.createTextNode(q.question));
        slot.append(label, el('span', 'cq-board__slotcard'), el('span', 'cq-board__why'));
        slot.onclick = () => tapSlot(i);
        slot.dataset.slot = String(i);
        slotEls.push(slot);
        qs.append(slot);
      });
      go.append(count);
      go.disabled = true;
      go.onclick = () => check();
      // The questions stay in view at the bottom while the cards scroll (small screens).
      const foot = el('div', 'cq-board__foot');
      const actions = el('div', 'cq-board__actions');
      solveBtn.style.display = 'none';
      solveBtn.onclick = () => solve();
      actions.append(solveBtn, go);
      foot.append(qs, msg, hintEl, actions);
      box.append(foot);
    } else {
      const close = el('button', 'cq-btn cq-btn--primary', t.boardClose);
      close.onclick = () => done();
      box.append(close);
    }
    ov.append(box);

    /** The line under the questions: what to do next, unless a result is showing. */
    const guide = () => {
      if (!accuse || outcome) return;
      delete msg.dataset.tone;
      if (held) msg.textContent = tx.accuseHeld.replace('{card}', titleOf(held));
      else if (!picked) msg.textContent = t.accusePick;
      else if (slots.some((x) => !x)) msg.textContent = tx.accuseNext;
      else msg.textContent = tx.accuseReady;
    };
    const refresh = () => {
      for (const [id, c] of cardEls) {
        c.classList.toggle('held', id === held);
        const q = slots.indexOf(id);
        c.classList.toggle('used', q >= 0);
        if (q >= 0) c.dataset.q = String(q + 1);
        else delete c.dataset.q;
      }
      slotEls.forEach((s, i) => {
        const id = slots[i];
        const card = s.querySelector('.cq-board__slotcard') as HTMLElement;
        card.textContent = id ? titleOf(id) : '';
        if (id) card.dataset.state = o.state(id) ?? 'gold';
        else delete card.dataset.state;
        s.classList.toggle('filled', !!id);
        const v = verdict[i];
        if (v) s.dataset.verdict = v.ok ? 'ok' : 'no';
        else delete s.dataset.verdict;
        (s.querySelector('.cq-board__why') as HTMLElement).textContent = v && !v.ok ? v.why : '';
      });
      for (const [s, e] of portraitEls) e.classList.toggle('picked', s === picked);
      box.classList.toggle('holding', !!held);
      box.classList.toggle('has-pick', !!picked);
      count.textContent = slotEls.length ? `${slots.filter(Boolean).length}/${slotEls.length}` : '';
      go.disabled = !picked || slots.some((x) => !x);
      guide();
    };
    const pick = (s: Suspect) => {
      if (!accuse) return;
      picked = s;
      outcome = false;
      verdict.fill(null);
      o.sound('pin');
      for (const c of cardEls.values()) c.classList.remove('clearing');
      refresh();
    };
    const grab = (id: string) => {
      if (!accuse) return;
      held = held === id ? null : id;
      outcome = false;
      refresh();
    };
    const place = (i: number, id: string | null = held) => {
      if (!accuse || !id) return;
      // A card goes on one question only.
      for (let k = 0; k < slots.length; k += 1) {
        if (slots[k] === id) {
          slots[k] = null;
          verdict[k] = null;
        }
      }
      slots[i] = id;
      verdict[i] = null;
      held = null;
      outcome = false;
      o.sound('pin');
      refresh();
    };
    /** A question tapped: the card in hand goes there; with an empty hand, its card comes back to the hand. */
    const tapSlot = (i: number) => {
      if (!accuse) return;
      if (held) {
        place(i);
        return;
      }
      const id = slots[i];
      if (!id) return;
      slots[i] = null;
      verdict[i] = null;
      held = id;
      outcome = false;
      o.sound('pin');
      refresh();
    };
    // Drag a card onto a question (mouse and touch). The lifted copy hangs where it was grabbed, the
    // question under it lights up, and a card dropped anywhere else flies back to its place.
    const startDrag = (e: PointerEvent, id: string) => {
      if (!accuse || e.button !== 0) return;
      const from = e.currentTarget as HTMLElement;
      const r = from.getBoundingClientRect();
      const sx = e.clientX;
      const sy = e.clientY;
      let moved = false;
      let ghost: HTMLElement | null = null;
      let over: HTMLElement | null = null;
      const at = (x: number, y: number) => `translate(${x - (sx - r.left)}px, ${y - (sy - r.top)}px) rotate(-2deg) scale(1.04)`;
      const move = (m: PointerEvent) => {
        if (!moved && Math.hypot(m.clientX - sx, m.clientY - sy) < 8) return;
        if (!moved) {
          moved = true;
          ghost = from.cloneNode(true) as HTMLElement;
          ghost.className = `cq-board__card ${o.state(id) ?? ''} ghost`;
          ghost.style.width = `${r.width}px`;
          // On the page, not the overlay: the overlay's backdrop blur would make it the ghost's frame.
          document.body.append(ghost);
          from.classList.add('dragging');
          box.classList.add('holding');
          o.sound('string');
        }
        ghost!.style.transform = at(m.clientX, m.clientY);
        const under = (document.elementFromPoint(m.clientX, m.clientY)?.closest('[data-slot]') as HTMLElement | null) ?? null;
        if (under !== over) {
          over?.classList.remove('over');
          under?.classList.add('over');
          over = under;
        }
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        if (!moved) return;
        dragged = true;
        window.setTimeout(() => (dragged = false), 0);
        over?.classList.remove('over');
        from.classList.remove('dragging');
        const g = ghost!;
        if (over) {
          g.remove();
          place(Number(over.dataset.slot), id);
          return;
        }
        refresh();
        if (calm()) {
          g.remove();
          return;
        }
        const back = from.getBoundingClientRect();
        g.animate([{ transform: g.style.transform }, { transform: `translate(${back.left}px, ${back.top}px)` }], { duration: 200, easing: EASE_OUT })
          .finished.then(() => g.remove(), () => g.remove());
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    };
    /** Why the card on question i does not answer it (the culprit is already right when this is asked). */
    const why = (i: number, id: string): string => {
      const c = o.clues.find((x) => x.id === id);
      if (!c) return tx.whyNotThis;
      const other = (o.questions ?? []).findIndex((q, k) => k !== i && q.accepts.includes(id as ClueId));
      if (other >= 0) return tx.whyElsewhere.replace('{n}', String(other + 1));
      if (c.role === 'clears' && c.clears) return tx.whyClears.replace('{who}', nameOf(c.clears));
      if (c.pointsTo !== o.culprit && c.pointsTo !== (o.other ?? 'hoodie')) return tx.whyAbout.replace('{who}', nameOf(c.pointsTo as Suspect));
      if (c.pointsTo !== o.culprit) return tx.whyVague;
      return tx.whyNotThis;
    };
    /** The questions whose cards were turned down give a small shake. */
    const nudge = () => {
      if (calm()) return;
      slotEls.forEach((s, i) => {
        if (verdict[i] && !verdict[i]!.ok) {
          s.animate([{ transform: 'none' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'none' }], { duration: 260, easing: 'ease-in-out' });
        }
      });
    };
    const check = () => {
      if (!picked || slots.some((x) => !x)) return;
      for (const c of cardEls.values()) c.classList.remove('clearing');
      verdict.fill(null);
      if (picked !== o.culprit) {
        // Wrong person: the cards that clear them light up.
        for (const id of o.clearing?.[picked] ?? []) cardEls.get(id)?.classList.add('clearing');
        outcome = true;
        msg.textContent = t.accuseWrong.replace('{name}', o.name(picked));
        msg.dataset.tone = 'bad';
        o.sound('tickBack');
        o.onWrong?.(picked);
        picked = null;
        refresh();
        hint();
        return;
      }
      const qs = o.questions ?? [];
      const ok = qs.every((q, i) => q.accepts.includes(slots[i] as ClueId));
      if (!ok) {
        qs.forEach((q, i) => {
          verdict[i] = q.accepts.includes(slots[i] as ClueId) ? { ok: true, why: '' } : { ok: false, why: why(i, slots[i]!) };
        });
        outcome = true;
        msg.textContent = t.accuseWeak;
        msg.dataset.tone = 'bad';
        o.sound('knock');
        refresh();
        nudge();
        hint();
        return;
      }
      hintEl.textContent = '';
      solveBtn.style.display = 'none';
      // Right: red string from Sumit to the three cards, then his portrait goes cold (C7).
      verdict.fill({ ok: true, why: '' });
      outcome = true;
      msg.textContent = t.accuseRight;
      msg.dataset.tone = 'good';
      o.sound('chord');
      box.classList.add('solved');
      refresh();
      go.disabled = true;
      host.keyHandler = null;
      drawString();
      window.setTimeout(() => portraitEls.get(o.culprit!)?.classList.add('cold'), 1600);
      window.setTimeout(done, 5200);
    };
    /** A card the player has that answers question i (the first accepted one found). */
    const fits = (i: number) => (o.questions ?? [])[i]?.accepts.find((id) => o.state(id)) ?? null;
    const hint = () => {
      tries += 1;
      if (tries >= 2 && t.accuseHint1) {
        hintEl.textContent = t.accuseHint1;
        portraitEls.get(o.culprit!)?.classList.add('hint');
      }
      if (tries >= 3 && t.accuseHint2) {
        hintEl.textContent = t.accuseHint2;
        (o.questions ?? []).forEach((_, i) => {
          const id = fits(i);
          if (id) cardEls.get(id)?.classList.add('hint');
        });
      }
      if (tries >= 4 && t.accuseHint3) {
        hintEl.textContent = t.accuseHint3;
        solveBtn.style.display = '';
      }
    };
    /** Picks the culprit and the fitting cards, then accuses (the last-resort button, and tests). */
    const solve = () => {
      picked = o.culprit ?? null;
      held = null;
      (o.questions ?? []).forEach((_, i) => (slots[i] = fits(i)));
      refresh();
      check();
    };
    const drawString = () => {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'cq-board__string');
      const r0 = box.getBoundingClientRect();
      svg.setAttribute('viewBox', `0 0 ${r0.width} ${r0.height}`);
      const from = portraitEls.get(o.culprit!)!.getBoundingClientRect();
      const fx = from.left + from.width / 2 - r0.left;
      const fy = from.top + from.height / 2 - r0.top;
      slotEls.forEach((s, i) => {
        const r = s.getBoundingClientRect();
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        const qx = r.left + r.width / 2 - r0.left;
        const qy = r.top + 10 - r0.top;
        line.setAttribute('d', `M${fx} ${fy} Q ${(fx + qx) / 2} ${Math.max(fy, qy) + 40} ${qx} ${qy}`);
        line.style.animationDelay = `${i * 0.35}s`;
        svg.append(line);
      });
      box.append(svg);
    };
    let closed = false;
    const done = () => {
      if (closed) return;
      closed = true;
      if (TEST) delete (window as unknown as { __boardSolve?: () => void }).__boardSolve;
      host.close();
      resolve();
    };
    // Browser tests (?test): accuse the culprit with the first accepted card for each question.
    if (TEST && accuse) {
      (window as unknown as { __boardSolve?: () => void }).__boardSolve = solve;
    }
    host.keyHandler = (e) => {
      if (!accuse && (e.code === 'Escape' || e.code === 'KeyB')) done();
      // Accuse: Tab moves between suspects, cards and questions; Enter or Space presses (buttons do that already).
    };
    refresh();
  });
}
