// The evidence board (stories 2 and 3). The story's suspects with their portraits (story 2: Jay, Asha,
// Sumit; story 3: Jay, Asha, Lucia) and every clue card found so far, gold or silver, plus a last column
// (story 2: clues that point at no one yet; story 3: the outsiders, who can be accused: `otherSuspect`).
//
//   openBoard(…, mode 'view')    read-only, from the end of mission 4 and the pause menu
//   openBoard(…, mode 'accuse')  mission 9: pick a suspect, then put one clue card on each of
//                                three questions (drag it, or tap the card then the question; Tab
//                                and Enter work too). Wrong suspect: the clearing cards light up
//                                and it costs 15 minutes. Right suspect, weak card: try again.
//                                Right: red string joins the cards, Sumit's portrait goes cold (C7).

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
}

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

/** Opens the board. Resolves when it is closed (view) or the right accusation is made (accuse). */
const TEST = new URLSearchParams(location.search).has('test');

export function openBoard(host: DialogueHost, o: BoardOptions): Promise<void> {
  return new Promise((resolve) => {
    const t = o.text;
    const accuse = o.mode === 'accuse';
    const ov = host.open('cq-overlay--board');
    const box = el('div', `cq-board ${accuse ? 'accuse' : ''}`);
    const head = el('div', 'cq-board__head');
    head.append(el('h2', '', accuse ? t.accuseTitle : t.boardTitle), el('p', '', accuse ? t.accuseSub : t.boardSub));
    box.append(head);
    const cols = el('div', 'cq-board__cols');
    const cardEls = new Map<string, HTMLButtonElement>();
    const portraitEls = new Map<Suspect, HTMLElement>();
    let picked: Suspect | null = null;
    let held: string | null = null;
    const found = o.clues.filter((c) => o.state(c.id));
    const column = (key: Suspect | 'other') => {
      const col = el('div', `cq-board__col ${key}`);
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
      const list = found.filter((c) => (key === 'other' ? c.pointsTo === (o.other ?? 'hoodie') : c.pointsTo === key));
      for (const c of list) {
        const card = el('button', `cq-board__card ${o.state(c.id)}`);
        card.type = 'button';
        card.dataset.id = c.id;
        card.append(el('b', '', c.title), el('span', '', c.text));
        card.onclick = () => grab(c.id);
        card.addEventListener('pointerdown', (e) => startDrag(e, c.id));
        cardEls.set(c.id, card);
        col.append(card);
      }
      if (!list.length) col.append(el('div', 'cq-board__empty', t.boardEmpty));
      cols.append(col);
    };
    for (const s of o.suspects ?? SUSPECTS) column(s);
    column('other');
    box.append(cols);

    // ------------------------------------------------------------------ accusation
    const slots: (string | null)[] = [null, null, null];
    const slotEls: HTMLButtonElement[] = [];
    const msg = el('div', 'cq-board__msg');
    // Help after failed tries (decision 44): a pointer, then glowing cards, then "solve it for me".
    const hintEl = el('div', 'cq-board__hint');
    const solveBtn = el('button', 'cq-btn', t.accuseSolve ?? '');
    let tries = 0;
    const go = el('button', 'cq-btn cq-btn--primary', t.accuseGo);
    if (accuse) {
      const qs = el('div', 'cq-board__qs');
      (o.questions ?? []).forEach((q, i) => {
        const slot = el('button', 'cq-board__slot');
        slot.type = 'button';
        slot.append(el('small', '', `${i + 1}. ${q.question}`), el('span', 'cq-board__slotcard', '—'));
        slot.onclick = () => place(i);
        slot.dataset.slot = String(i);
        slotEls.push(slot);
        qs.append(slot);
      });
      msg.textContent = t.accusePick;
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

    const refresh = () => {
      for (const [id, c] of cardEls) c.classList.toggle('held', id === held);
      slotEls.forEach((s, i) => {
        const id = slots[i];
        (s.querySelector('.cq-board__slotcard') as HTMLElement).textContent = id ? o.clues.find((c) => c.id === id)!.title : '—';
        s.classList.toggle('filled', !!id);
      });
      for (const [s, e] of portraitEls) e.classList.toggle('picked', s === picked);
      go.disabled = !picked || slots.some((x) => !x);
    };
    const pick = (s: Suspect) => {
      if (!accuse) return;
      picked = s;
      o.sound('pin');
      msg.textContent = '';
      for (const c of cardEls.values()) c.classList.remove('clearing');
      refresh();
    };
    const grab = (id: string) => {
      if (!accuse) return;
      held = held === id ? null : id;
      refresh();
    };
    const place = (i: number, id: string | null = held) => {
      if (!accuse || !id) return;
      // A card goes on one question only.
      for (let k = 0; k < slots.length; k += 1) if (slots[k] === id) slots[k] = null;
      slots[i] = id;
      held = null;
      o.sound('pin');
      refresh();
    };
    // Drag a card onto a question (mouse and touch).
    let ghost: HTMLElement | null = null;
    const startDrag = (e: PointerEvent, id: string) => {
      if (!accuse) return;
      const from = e.currentTarget as HTMLElement;
      const sx = e.clientX;
      const sy = e.clientY;
      let moved = false;
      const move = (m: PointerEvent) => {
        if (!moved && Math.hypot(m.clientX - sx, m.clientY - sy) < 8) return;
        if (!moved) {
          moved = true;
          ghost = from.cloneNode(true) as HTMLElement;
          ghost.classList.add('ghost');
          ov.append(ghost);
          o.sound('string');
        }
        ghost!.style.transform = `translate(${m.clientX - 60}px, ${m.clientY - 24}px)`;
      };
      const up = (u: PointerEvent) => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        if (!moved) return;
        ghost?.remove();
        ghost = null;
        const under = document.elementFromPoint(u.clientX, u.clientY)?.closest('[data-slot]') as HTMLElement | null;
        if (under) place(Number(under.dataset.slot), id);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    };
    const check = () => {
      if (!picked || slots.some((x) => !x)) return;
      for (const c of cardEls.values()) c.classList.remove('clearing');
      if (picked !== o.culprit) {
        // Wrong person: the cards that clear them light up.
        for (const id of o.clearing?.[picked] ?? []) cardEls.get(id)?.classList.add('clearing');
        msg.textContent = t.accuseWrong.replace('{name}', o.name(picked));
        o.sound('tickBack');
        o.onWrong?.(picked);
        picked = null;
        refresh();
        hint();
        return;
      }
      const ok = (o.questions ?? []).every((q, i) => q.accepts.includes(slots[i] as ClueId));
      if (!ok) {
        msg.textContent = t.accuseWeak;
        o.sound('knock');
        hint();
        return;
      }
      hintEl.textContent = '';
      solveBtn.style.display = 'none';
      // Right: red string from Sumit to the three cards, then his portrait goes cold (C7).
      msg.textContent = t.accuseRight;
      o.sound('chord');
      box.classList.add('solved');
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
        const tx = r.left + r.width / 2 - r0.left;
        const ty = r.top + 10 - r0.top;
        line.setAttribute('d', `M${fx} ${fy} Q ${(fx + tx) / 2} ${Math.max(fy, ty) + 40} ${tx} ${ty}`);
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
