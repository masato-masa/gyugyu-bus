import { getLevel, nextLevelId, parsedOf } from '../../levels.ts';
import { isGoal, keyOf, occupancy, rangeOf, sameDir, starsOf, type Move } from '../../logic.ts';
import { carSvg } from '../art.ts';
import { HintService } from '../hint.ts';
import { iconBack, iconGear, iconHelp, iconHint, iconReset, iconUndo } from '../icons.ts';
import { openHelpSheet, openSettingsSheet } from '../sheets.ts';
import { sfx } from '../sfx.ts';
import type { Deps } from '../types.ts';

const stars = (n: number): string => [0, 1, 2].map((i) => `<span class="star${i < n ? ' on' : ''}">★</span>`).join('');

/** 導入面のひとこと */
const TUTORIAL: Record<string, string> = {
  '1-1': 'くるまを ドラッグ！ あかい バスを でぐちへ',
  '1-2': 'じゃまな くるまは ぜんぶ どかそう',
  '1-3': 'どかすために ほかの くるまも うごかそう',
  '1-4': 'おなじ くるまを つづけて うごかしても 1 手',
};

interface Snap {
  pos: number[];
  moves: number;
  last: Move | null;
}

const MOVE_PX = 7;
const PAD = 6; // 盤のふち（px）
const EXIT_W = 14; // 盤の外に出る出口の道の長さ（px）

export function renderGame(root: HTMLElement, levelId: string, deps: Deps): () => void {
  const def = getLevel(levelId);
  if (!def) {
    deps.go({ screen: 'home' });
    return () => {};
  }
  const level = def;
  const P = parsedOf(level);
  const n = P.n;
  const next = nextLevelId(level.id);
  const exitRow = P.cars[0]!.line;

  let pos = P.start.slice();
  let moves = 0;
  let last: Move | null = null;
  let cleared = false;
  let disposed = false;
  let busy = false; // クリアの演出中など
  const hist: Snap[] = [];
  /** ヒントの手順（キャッシュ）。keys[j] の状態からは plan[j] を動かす */
  let planKeys: number[] = [];
  let plan: Move[] = [];
  let hintEl: HTMLElement | null = null;
  let hintCar = -1;
  const hints = new HintService(P);
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number): void => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (!disposed) fn();
    }, ms);
    timers.add(id);
  };

  const cellHtml = Array.from({ length: n * n }, (_, i) => `<span class="cell${((Math.floor(i / n) + (i % n)) & 1) ? ' alt' : ''}"></span>`).join('');

  root.innerHTML = `
    <div class="app app-game game-screen">
      <header class="header">
        <div class="header-row">
          <div class="header-left"><button class="icon-btn back-btn" type="button" aria-label="もどる">${iconBack()}</button></div>
          <h1 class="title">ステージ ${level.id}</h1>
          <div class="header-actions">
            <button class="icon-btn help-btn" type="button" aria-label="遊びかた">${iconHelp()}</button>
            <button class="icon-btn settings-btn" type="button" aria-label="設定">${iconGear()}</button>
          </div>
        </div>
        <div class="status-bar">
          <span class="stat"><span class="stat-label">てすう</span><span class="stat-num moves">0</span><span class="stat-label">/ さいたん ${level.par}</span></span>
        </div>
      </header>
      <div class="board-wrap"><div class="board" style="--n:${n}">${cellHtml}<div class="exit" aria-hidden="true"><svg viewBox="0 0 16 24" aria-hidden="true"><path d="M4 5 L12 12 L4 19" fill="none" stroke="#2fa866" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg></div></div></div>
      <p class="msg"></p>
      <p class="sr-only" aria-live="polite"></p>
      <footer class="footer tools">
        <button class="tool undo-btn" type="button" aria-label="ひとつもどす" disabled>${iconUndo()}</button>
        <button class="tool retry-btn" type="button" aria-label="やりなおし">${iconReset()}</button>
        <button class="tool hint-btn" type="button" aria-label="ヒント">${iconHint()}</button>
      </footer>
      <div class="overlay game-message" hidden>
        <div class="sheet message-card">
          <p class="message-title">ぬけだせた！</p>
          <p class="message-stars"></p>
          <p class="message-sub"></p>
          <div class="message-buttons">
            <button class="sheet-btn next-btn" type="button">つぎへ</button>
            <button class="sheet-btn quiet again-btn" type="button">もういちど</button>
            <button class="sheet-btn quiet select-btn" type="button">ステージへ</button>
          </div>
        </div>
      </div>
    </div>`;
  const q = <T extends HTMLElement>(s: string): T => root.querySelector<T>(s)!;
  const boardEl = q('.board');
  const boardWrap = q('.board-wrap');
  const msgEl = q('.msg');
  const exitEl = q('.exit');
  const undoBtn = q<HTMLButtonElement>('.undo-btn');
  if (!next) q('.next-btn').setAttribute('hidden', '');

  // ---- 車の DOM ----
  const els: HTMLElement[] = P.cars.map((car, i) => {
    const el = document.createElement('div');
    el.className = `car${i === 0 ? ' bus' : ''}`;
    el.dataset.i = String(i);
    el.innerHTML = carSvg(i, car.len, car.h);
    boardEl.appendChild(el);
    return el;
  });

  let bc = 48;
  const xyOf = (i: number, f: number): { x: number; y: number } => {
    const car = P.cars[i]!;
    return car.h ? { x: PAD + f * bc, y: PAD + car.line * bc } : { x: PAD + car.line * bc, y: PAD + f * bc };
  };
  const put = (i: number, f: number): void => {
    const { x, y } = xyOf(i, f);
    els[i]!.style.transform = `translate(${x}px,${y}px)`;
  };
  const putAll = (): void => els.forEach((_, i) => put(i, pos[i]!));

  const layout = (): void => {
    const W = boardWrap.clientWidth;
    const H = boardWrap.clientHeight;
    bc = Math.max(20, Math.floor(Math.min((W - 2 * PAD - 2 * EXIT_W) / n, (H - 2 * PAD) / n, 64)));
    const size = n * bc + 2 * PAD;
    boardEl.style.width = `${size}px`;
    boardEl.style.height = `${size}px`;
    boardEl.style.setProperty('--bc', `${bc}px`);
    boardEl.style.setProperty('--pad', `${PAD}px`);
    exitEl.style.top = `${PAD + exitRow * bc}px`;
    exitEl.style.height = `${bc}px`;
    exitEl.style.width = `${PAD + EXIT_W + 2}px`;
    P.cars.forEach((car, i) => {
      els[i]!.style.width = `${(car.h ? car.len : 1) * bc}px`;
      els[i]!.style.height = `${(car.h ? 1 : car.len) * bc}px`;
    });
    if (!busy) putAll();
    if (hintEl) placeHint();
  };

  // ---- 表示 ----
  let msgTimer = 0;
  const idleMsg = (): void => {
    msgEl.textContent = TUTORIAL[level.id] ?? '';
  };
  const say = (text: string, ms = 0): void => {
    window.clearTimeout(msgTimer);
    msgEl.textContent = text;
    if (ms > 0) msgTimer = window.setTimeout(idleMsg, ms);
  };
  const refresh = (): void => {
    q('.moves').textContent = String(moves);
    undoBtn.disabled = hist.length === 0 || cleared || busy;
  };

  const persist = (): void => {
    if (cleared) return;
    if (moves === 0 && pos.every((p, i) => p === P.start[i])) deps.store.dropSave(level.id);
    else deps.store.setProgress(level.id, { s: pos.join(','), m: moves, l: last ? `${last.car}:${last.from}:${last.to}` : '' });
  };

  const restore = (): void => {
    const saved = deps.store.progress(level.id);
    if (!saved) return;
    const p = saved.s.split(',').map(Number);
    const bad = (): void => deps.store.dropSave(level.id);
    if (p.length !== P.cars.length || p.some((v) => !Number.isInteger(v))) return bad();
    const seen = new Set<number>();
    for (let i = 0; i < p.length; i++) {
      const car = P.cars[i]!;
      if (p[i]! < 0 || p[i]! + car.len > n) return bad();
      for (let t = 0; t < car.len; t++) {
        const c = car.h ? car.line * n + p[i]! + t : (p[i]! + t) * n + car.line;
        if (seen.has(c)) return bad();
        seen.add(c);
      }
    }
    if (isGoal(P, p) || !Number.isInteger(saved.m) || saved.m < 0) return bad();
    pos = p;
    moves = saved.m;
    const l = saved.l.split(':').map(Number);
    last = l.length === 3 && l.every((v) => Number.isInteger(v)) && l[0]! < P.cars.length ? { car: l[0]!, from: l[1]!, to: l[2]! } : null;
  };

  // ---- ヒント ----
  const dirWord = (m: Move): string => {
    const fwd = m.to > m.from;
    return P.cars[m.car]!.h ? (fwd ? 'みぎ' : 'ひだり') : fwd ? 'した' : 'うえ';
  };
  const clearHint = (): void => {
    hintEl?.remove();
    hintEl = null;
    if (hintCar >= 0) els[hintCar]!.classList.remove('hinted');
    hintCar = -1;
  };
  let hintMove: Move | null = null;
  const placeHint = (): void => {
    if (!hintEl || !hintMove) return;
    const m = hintMove;
    const car = P.cars[m.car]!;
    // 動かす先に薄い影の車、そこへ向かう矢印
    const { x, y } = xyOf(m.car, m.to);
    hintEl.style.width = `${(car.h ? car.len : 1) * bc}px`;
    hintEl.style.height = `${(car.h ? 1 : car.len) * bc}px`;
    hintEl.style.transform = `translate(${x}px,${y}px)`;
  };
  const showHint = (m: Move): void => {
    clearHint();
    hintMove = m;
    hintCar = m.car;
    els[m.car]!.classList.add('hinted');
    const car = P.cars[m.car]!;
    hintEl = document.createElement('div');
    hintEl.className = 'car ghost';
    const dir = m.to > m.from ? 1 : -1;
    const rot = car.h ? (dir > 0 ? 0 : 180) : dir > 0 ? 90 : 270;
    hintEl.innerHTML = `${carSvg(m.car, car.len, car.h)}<span class="hint-arrow" style="--rot:${rot}deg"><svg viewBox="0 0 24 24"><path d="M4 12 H18 M12 5 L19 12 L12 19" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;
    boardEl.appendChild(hintEl);
    placeHint();
    // 見た目は影の車と矢印だけ。言葉は読み上げ用に隠して出す
    q('.sr-only').textContent = `ひかった くるまを ${dirWord(m)}へ ${Math.abs(m.to - m.from)} マス`;
  };
  const doHint = (): void => {
    if (cleared || busy) return;
    clearHint();
    sfx.hint();
    const key = keyOf(P, pos);
    let j = planKeys.indexOf(key);
    const show = (): void => {
      j = planKeys.indexOf(key);
      if (j >= 0 && plan[j]) showHint(plan[j]!);
    };
    if (j >= 0 && plan[j]) return show();
    // 計算は Worker（距離表）に頼む。120ms 以内に答えが来れば、何も表示せずにそのまま出す
    const slow = window.setTimeout(() => say('かんがえちゅう…'), 120);
    void hints.hint(pos.slice()).then((path) => {
      window.clearTimeout(slow);
      if (disposed) return;
      if (keyOf(P, pos) !== key || cleared) return idleMsg(); // 待っている間に動かした
      if (!path || !path.length) return idleMsg();
      // 手順の途中の状態の key を作っておく（次のヒントは計算しない）
      const cur = pos.slice();
      planKeys = [keyOf(P, cur)];
      plan = path;
      for (const m of path) {
        cur[m.car] = m.to;
        planKeys.push(keyOf(P, cur));
      }
      show();
    });
  };

  // ---- 手を確定する ----
  const pushHist = (): void => {
    hist.push({ pos: pos.slice(), moves, last: last ? { ...last } : null });
  };
  const commit = (i: number, from: number, to: number): void => {
    pushHist();
    pos[i] = to;
    const m: Move = { car: i, from, to };
    if (last && sameDir(last, m)) last = { car: i, from: last.from, to };
    else {
      moves++;
      last = m;
    }
  };

  const win = (): void => {
    cleared = true;
    busy = true;
    clearHint();
    const s = deps.store.record(level.id, moves, level.par);
    refresh();
    deps.store.dropSave(level.id);
    sfx.vroom();
    sfx.clear();
    boardEl.classList.add('win');
    const bus = els[0]!;
    bus.classList.remove('drag');
    bus.classList.add('drive');
    const { y } = xyOf(0, pos[0]!);
    bus.style.transform = `translate(${n * bc + 2 * PAD + EXIT_W + 4 * bc}px,${y}px)`;
    els.forEach((el, i) => {
      if (i > 0) later(() => el.classList.add('hop'), 250 + i * 60);
    });
    later(() => {
      q('.message-stars').innerHTML = stars(s);
      q('.message-sub').textContent = `${moves} 手${moves <= level.par ? '（さいたん！）' : `（さいたん ${level.par} 手）`}`;
      q('.game-message').hidden = false;
    }, 1250);
  };

  restore();
  idleMsg();
  layout();
  refresh();
  const ro = new ResizeObserver(() => layout());
  ro.observe(boardWrap);

  // ---- ドラッグ ----
  interface Drag {
    i: number;
    id: number;
    sx: number;
    sy: number;
    /** 触った瞬間の軸方向の位置 */
    sa: number;
    /** 閾値を越えるまでに指が進んだぶん。車が指に追いつくまで少しずつ 0 にする（車が 7px 飛ばないように） */
    off: number;
    started: boolean;
    from: number;
    lo: number;
    hi: number;
    f: number;
    cell: number;
    hit: boolean;
  }
  let drag: Drag | null = null;

  const onDown = (ev: PointerEvent, i: number): void => {
    if (cleared || busy || drag || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
    ev.preventDefault();
    const el = els[i]!;
    el.setPointerCapture(ev.pointerId);
    const occ = occupancy(P, pos);
    const { lo, hi } = rangeOf(P, pos, occ, i);
    drag = { i, id: ev.pointerId, sx: ev.clientX, sy: ev.clientY, sa: P.cars[i]!.h ? ev.clientX : ev.clientY, off: 0, started: false, from: pos[i]!, lo, hi, f: pos[i]!, cell: pos[i]!, hit: false };
  };

  const onMove = (ev: PointerEvent): void => {
    const d = drag;
    if (!d || ev.pointerId !== d.id) return;
    const car = P.cars[d.i]!;
    const cur = car.h ? ev.clientX : ev.clientY;
    if (!d.started) {
      if (Math.hypot(ev.clientX - d.sx, ev.clientY - d.sy) < MOVE_PX) return;
      d.started = true;
      d.off = cur - d.sa;
      clearHint();
      const el = els[d.i]!;
      el.classList.remove('anim', 'hop', 'knock');
      el.classList.add('drag');
      sfx.pick();
      return;
    }
    d.off *= 0.72;
    if (Math.abs(d.off) < 0.3) d.off = 0;
    const raw = d.from + (cur - d.sa - d.off) / bc;
    const f = Math.min(d.hi, Math.max(d.lo, raw));
    const hit = raw < d.lo - 0.04 || raw > d.hi + 0.04;
    if (hit && !d.hit) {
      sfx.knock();
      const el = els[d.i]!;
      el.classList.remove('knock');
      void el.offsetWidth;
      el.classList.add('knock');
    }
    d.hit = hit;
    d.f = f;
    const c = Math.round(f);
    if (c !== d.cell) {
      d.cell = c;
      sfx.tick();
    }
    put(d.i, f);
  };

  const onUp = (ev: PointerEvent): void => {
    const d = drag;
    if (!d || ev.pointerId !== d.id) return;
    drag = null;
    const el = els[d.i]!;
    try {
      el.releasePointerCapture(ev.pointerId);
    } catch {
      /* 無視 */
    }
    if (!d.started) {
      // タップ: 動かさない。ぷるっとだけ返す
      if (ev.type === 'pointerup') {
        el.classList.remove('knock');
        void el.offsetWidth;
        el.classList.add('knock');
      }
      return;
    }
    el.classList.remove('drag');
    const to = ev.type === 'pointerup' ? Math.min(d.hi, Math.max(d.lo, Math.round(d.f))) : d.from;
    el.classList.add('anim');
    put(d.i, to);
    later(() => el.classList.remove('anim'), 320);
    if (to !== d.from) {
      commit(d.i, d.from, to);
      sfx.park();
      idleMsg();
      refresh();
      persist();
      if (isGoal(P, pos)) win();
    } else {
      refresh();
    }
  };

  els.forEach((el, i) => {
    el.addEventListener('pointerdown', (ev) => onDown(ev, i));
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('contextmenu', (ev) => ev.preventDefault());
  });

  // ---- ツール ----
  const restoreSnap = (s: Snap): void => {
    pos = s.pos.slice();
    moves = s.moves;
    last = s.last ? { ...s.last } : null;
    els.forEach((el) => el.classList.add('anim'));
    putAll();
    later(() => els.forEach((el) => el.classList.remove('anim')), 320);
  };
  const doUndo = (): void => {
    if (cleared || busy || drag) return;
    const s = hist.pop();
    if (!s) return;
    clearHint();
    idleMsg();
    restoreSnap(s);
    sfx.back();
    refresh();
    persist();
  };
  const doReset = (): void => {
    if (cleared || busy || drag) return;
    if (moves === 0 && pos.every((p, i) => p === P.start[i])) return;
    clearHint();
    pushHist();
    pos = P.start.slice();
    moves = 0;
    last = null;
    els.forEach((el) => el.classList.add('anim'));
    putAll();
    later(() => els.forEach((el) => el.classList.remove('anim')), 320);
    idleMsg();
    sfx.back();
    refresh();
    persist();
  };

  const onClick = (ev: Event): void => {
    const t = ev.target as HTMLElement;
    if (t.closest('.back-btn')) deps.go({ screen: 'select' });
    else if (t.closest('.help-btn')) openHelpSheet();
    else if (t.closest('.settings-btn')) openSettingsSheet();
    else if (t.closest('.undo-btn')) doUndo();
    else if (t.closest('.retry-btn')) doReset();
    else if (t.closest('.hint-btn')) doHint();
    else if (t.closest('.next-btn') && next) deps.go({ screen: 'play', levelId: next });
    else if (t.closest('.again-btn')) {
      deps.store.dropSave(level.id);
      deps.go({ screen: 'play', levelId: level.id });
    } else if (t.closest('.select-btn')) deps.go({ screen: 'select' });
  };
  root.addEventListener('click', onClick);

  const onKey = (ev: KeyboardEvent): void => {
    if (cleared || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (document.querySelector('.overlay:not([hidden])')) return;
    if (ev.key === 'z') doUndo();
    else if (ev.key === 'h') doHint();
  };
  document.addEventListener('keydown', onKey);

  // 画面の確認用（?debug で盤の状態を読める）
  if (new URLSearchParams(location.search).has('debug')) {
    (window as unknown as Record<string, unknown>).__game = {
      level,
      state: () => ({ pos: pos.slice(), moves, last, cleared, bc }),
      layout: () => ({ bc, PAD, EXIT_W }),
      /** いま動かせる車（確認用） */
      movable: () => {
        const occ = occupancy(P, pos);
        return pos.map((from, i) => ({ i, from, ...rangeOf(P, pos, occ, i) })).filter((m) => m.hi > m.lo);
      },
      /** 手順をそのまま打ち込む（見た目の確認用） */
      apply: (i: number, to: number) => {
        commit(i, pos[i]!, to);
        putAll();
        refresh();
        if (isGoal(P, pos)) win();
      },
    };
  }

  return () => {
    disposed = true;
    hints.dispose();
    ro.disconnect();
    timers.forEach((t) => window.clearTimeout(t));
    window.clearTimeout(msgTimer);
    root.removeEventListener('click', onClick);
    document.removeEventListener('keydown', onKey);
  };
}
