// 面の生成（npm run levels）。シードから決定的。
//   1. 「解けた状態」の盤（バスが出口の位置・ほかの車がばらばら）をでたらめに作る。
//   2. その盤から動かせる全状態（連結成分）を幅優先で集め、各状態の「出口までの最短手数」を出す。
//   3. 目標の par に届かなければ盤を少しずつ変えて（車の移動・向き変更・追加・削除）、いちばん遠い状態が遠くなる方向へ登る。
//   4. 成分の中から「最短手数がちょうど par」の状態を選ぶ（最短手順で動かす車の種類が多いものを優先）。
//   ・W1 は spec.lesson（立ちふさがる車の台数・依存の段数・状態数・でたらめ成功率の上限）で「何を教える面か」を決める。
//   ・W6〜W8 は spec.shape（バスの行・列、横縦の比、空きマスの偏り、既出の盤との配置差の下限）で似た盤を避ける。
//   使い方: npm run levels            全面を作り直す
//           npm run levels -- 1 6 7 8  指定のワールド（や面の ID: 8-3）だけ作り直す（ほかは levels.json のまま）
// 面の番号 → シード（hash2(番号, 試行)）なので、同じ入力から必ず同じ面になる。
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { occupancy, keyOf, parseCars, posOfKey, type LevelDef, type Parsed } from '../src/logic.ts';
import { analyze, countOptimal, hash2, mulberry32, randomSuccess, solve } from '../src/solver.ts';
import { lessonOf } from './lesson.ts';

export type Board = number[][];
export interface Spec {
  id: string;
  n: number;
  /** バス以外の車の台数の範囲 */
  cars: [number, number];
  par: number;
  /** 導入面: 初期配置が何を教えるか */
  lesson?: { blockers: [number, number]; depth: [number, number]; minStates: number; maxStates?: number; maxRandom?: number };
  /** 後半の面: 盤の偏りを抑える */
  shape?: {
    busRow: number;
    busCol: number;
    /** バス以外の車のうち縦向きの割合の範囲 */
    vShare: [number, number];
    /** 空きマスの左右・上下の差の上限 */
    balance: number;
    /** 既出の同じ大きさの盤との「マスの種類（空・横・縦・バス）が違うマス数」の下限 */
    minDiff: number;
  };
  /** バスの行を決めておく（導入面は盤の真ん中の行に置く） */
  busRow?: number;
  /** 山登りの 1 回あたりの手数（既定 4000） */
  steps?: number;
}
export const RELAX_AFTER = 1500; // 山登りの回数がこれをこえたら、バスの初期列の指定をゆるめる（空きマスの偏り・縦横の比・配置差はゆるめない）
export const CAP = 150_000; // 連結成分の大きさの上限（ヒントの待ち時間のため）

const WORLD_NAMES = ['はじめて', 'まちかど', 'スーパー', 'えきまえ', 'ゆうえんち', 'うらみち', 'サービスエリア', 'ターミナル'];
const WORLD_N = [4, 5, 5, 6, 6, 6, 6, 6];
/** W1 は 1-5 だけ 5×5（4×4 では par 6 の盤が小さすぎて、でたらめでも解けてしまう） */
const W1_N = [4, 4, 4, 4, 5];
const WORLD_CARS: [number, number][] = [[2, 4], [3, 6], [5, 8], [6, 9], [7, 10], [8, 11], [9, 12], [10, 13]];
const WORLD_PAR = [
  [2, 3, 4, 5, 6],
  [6, 7, 8, 8, 9],
  [9, 10, 11, 12, 12],
  [12, 13, 14, 15, 16],
  [16, 17, 18, 19, 20],
  [20, 21, 22, 23, 24],
  [24, 25, 27, 28, 30],
  [30, 32, 34, 37, 40],
];
// W1 の導入: 1-1 自分の向きにだけ動く（1 台どかす）→ 1-2 立ちふさがる車は全部どかす → 1-3 どかすために別の車をどかす（2 段）
//            → 1-4 2 段の依存 + もう 1 台 → 1-5 少し悩む（でたらめ成功率 85% 以下）
const W1_LESSON: NonNullable<Spec['lesson']>[] = [
  { blockers: [1, 1], depth: [0, 0], minStates: 8, maxStates: 24 },
  { blockers: [2, 2], depth: [0, 0], minStates: 25, maxStates: 40 },
  { blockers: [1, 1], depth: [1, 1], minStates: 41, maxStates: 52 },
  { blockers: [2, 2], depth: [1, 1], minStates: 53, maxStates: 80 },
  { blockers: [2, 3], depth: [1, 2], minStates: 600, maxRandom: 0.85 },
];
const W1_BUS_ROW = [1, 2, 1, 2, 2];
const W1_CARS: [number, number][] = [[2, 3], [3, 4], [4, 5], [4, 6], [5, 8]];
// W6〜W8 の（バスの行, バスの初期列）。行は 1〜4 を 3 回ずつ・0 と 5 を 1〜2 回（par が高い面で上下の端は、par に届く盤がほとんど見つからない）、列は 0〜3 を散らす。左下に寄らないよう隣り合う面で離す
const BUS_AT: [number, number][] = [
  [2, 1], [4, 3], [0, 0], [5, 2], [3, 1],
  [1, 2], [5, 0], [2, 3], [4, 1], [3, 2],
  [3, 0], [1, 1], [1, 3], [2, 2], [4, 0],
];
export const LADDER: Spec[] = WORLD_PAR.flatMap((ps, w) =>
  ps.map((par, k): Spec => {
    const base: Spec = { id: `${w + 1}-${k + 1}`, n: w === 0 ? W1_N[k]! : WORLD_N[w]!, cars: w === 0 ? W1_CARS[k]! : WORLD_CARS[w]!, par };
    if (w === 0) return { ...base, lesson: W1_LESSON[k]!, steps: 80, busRow: W1_BUS_ROW[k]! };
    if (w >= 5) {
      const [busRow, busCol] = BUS_AT[(w - 5) * 5 + k]!;
      return { ...base, steps: 600, shape: { busRow, busCol, vShare: [0.4, 0.6], balance: 3, minDiff: 14 } };
    }
    return base;
  }),
);
export const worldNames = (): string[] => WORLD_NAMES;

const overlaps = (n: number, b: Board, skip = -1, extra?: number[]): boolean => {
  const used = new Set<number>();
  const cellsOf = (c: number[]): number[] => {
    const [r, col, len, h] = c as [number, number, number, number];
    return Array.from({ length: len }, (_, t) => (h ? r * n + col + t : (r + t) * n + col));
  };
  for (let i = 0; i < b.length; i++) {
    if (i === skip) continue;
    for (const x of cellsOf(b[i]!)) {
      if (used.has(x)) return true;
      used.add(x);
    }
  }
  if (extra) {
    for (const x of cellsOf(extra)) {
      if (used.has(x)) return true;
      used.add(x);
    }
  }
  return false;
};

const randomCar = (rng: () => number, n: number, hProb = 0.5): number[] => {
  const h = rng() < hProb ? 1 : 0;
  const len = rng() < (n === 4 ? 0.15 : 0.28) ? 3 : 2;
  const a = Math.floor(rng() * n); // 動かない軸
  const b = Math.floor(rng() * (n - len + 1)); // 動く軸
  return h ? [a, b, len, 1] : [b, a, len, 0];
};

/** バスは出口の位置（右端）に置いた「解けた状態」から始める */
export function randomBoard(rng: () => number, n: number, k: number, fixedRow = -1): Board {
  const rr = Math.floor(rng() * n);
  const row = fixedRow >= 0 ? fixedRow : rr;
  const b: Board = [[row, n - 2, 2, 1]];
  for (let tries = 0; b.length < k + 1 && tries < 200; tries++) {
    const c = randomCar(rng, n);
    if (!overlaps(n, b, -1, c)) b.push(c);
  }
  return b;
}

/** balanceV: 足す車の向きを、いまの縦横の比が 1:1 に近づく側へ少し寄せる（山登りが縦ばかりの盤に流れるのを防ぐ） */
export function mutate(rng: () => number, n: number, b: Board, lo: number, hi: number, balanceV = false): Board | null {
  const nb = b.map((c) => c.slice());
  const vShare = nb.length > 1 ? nb.slice(1).filter((c) => c[3] === 0).length / (nb.length - 1) : 0.5;
  const hProb = balanceV ? Math.min(0.85, Math.max(0.15, 0.5 + (vShare - 0.5) * 1.6)) : 0.5;
  const roll = rng();
  const count = nb.length - 1;
  if (roll < 0.62 && count > 0) {
    const i = 1 + Math.floor(rng() * count);
    const c = randomCar(rng, n, hProb);
    if (overlaps(n, nb, i, c)) return null;
    nb[i] = c;
  } else if (roll < 0.8 && count < hi) {
    const c = randomCar(rng, n, hProb);
    if (overlaps(n, nb, -1, c)) return null;
    nb.push(c);
  } else if (count > lo) {
    nb.splice(1 + Math.floor(rng() * count), 1);
  } else return null;
  return nb;
}

/** 盤のマスの種類（0 空・1 横・2 縦・3 バス）。盤の似かたを測るのに使う */
export function catGrid(P: Parsed, pos: ArrayLike<number>): Int8Array {
  const occ = occupancy(P, pos);
  const g = new Int8Array(P.n * P.n);
  for (let c = 0; c < g.length; c++) {
    const v = occ[c]!;
    g[c] = v < 0 ? 0 : v === 0 ? 3 : P.cars[v]!.h ? 1 : 2;
  }
  return g;
}
export const cellDiff = (a: Int8Array, b: Int8Array): number => {
  let d = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++;
  return d;
};
/** 空きマスの左右差・上下差（n が奇数のときは真ん中の列・行を除く） */
export function emptySkew(g: Int8Array, n: number): { lr: number; tb: number } {
  let l = 0;
  let r = 0;
  let t = 0;
  let b = 0;
  const half = Math.floor(n / 2);
  for (let i = 0; i < g.length; i++) {
    if (g[i] !== 0) continue;
    const row = Math.floor(i / n);
    const col = i % n;
    if (col < half) l++;
    else if (col >= n - half) r++;
    if (row < half) t++;
    else if (row >= n - half) b++;
  }
  return { lr: Math.abs(l - r), tb: Math.abs(t - b) };
}

/** 初期状態として許す条件のうち、安く調べられるもの（状態数・導入面の条件・盤の偏り） */
function cheapOk(spec: Spec, P: Parsed, pos: ArrayLike<number>, states: number, priors: Int8Array[], anyCol: boolean): boolean {
  if (spec.busRow !== undefined && P.cars[0]!.line !== spec.busRow) return false;
  const L = spec.lesson;
  if (L) {
    if (states < L.minStates || states > (L.maxStates ?? 1e9)) return false;
    const x = lessonOf(P, pos);
    if (x.blockers < L.blockers[0] || x.blockers > L.blockers[1] || x.depth < L.depth[0] || x.depth > L.depth[1]) return false;
  }
  const S = spec.shape;
  if (S) {
    if (P.cars[0]!.line !== S.busRow || (!anyCol && pos[0] !== S.busCol)) return false;
    const v = P.cars.slice(1).filter((c) => !c.h).length / (P.cars.length - 1);
    if (v < S.vShare[0] - 1e-9 || v > S.vShare[1] + 1e-9) return false;
    const g = catGrid(P, pos);
    const sk = emptySkew(g, P.n);
    if (sk.lr > S.balance || sk.tb > S.balance) return false;
    for (const q of priors) if (q.length === g.length && cellDiff(q, g) < S.minDiff) return false;
  }
  return true;
}

export interface Found {
  base: Board;
  dist: Map<number, number>;
  max: number;
  start: number[];
}

/** 成分の中から「最短手数 = par」の状態を 1 つ選ぶ（決定的）。条件に合うものが無ければ null */
export function pickStart(no: number, base: Board, n: number, dist: Map<number, number>, par: number, spec?: Spec, priors: Int8Array[] = [], relaxCol = false): number[] | null {
  const P = parseCars(n, base);
  // バスの初期列は、指定の列の状態があればそれを、無ければ（relaxCol のときだけ）どの列でも
  let cand: number[] = [];
  for (const anyCol of relaxCol ? [false, true] : [false]) {
    for (const [k, d] of dist) if (d === par && (!spec || cheapOk(spec, P, posOfKey(P, k), dist.size, priors, anyCol))) cand.push(k);
    if (cand.length) break;
    cand = [];
  }
  if (!cand.length) return null;
  cand.sort((x, y) => x - y);
  const rng = mulberry32(hash2(no, 0x51ed));
  const sample: number[] = [];
  const pool = cand.slice();
  while (sample.length < 40 && pool.length) sample.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]!);
  let best = -1;
  let bestScore = -1;
  for (const k of sample) {
    const pos = Array.from(posOfKey(P, k));
    const maxRandom = spec?.lesson?.maxRandom;
    if (maxRandom !== undefined && randomSuccess(P, pos, 200, 250, mulberry32(hash2(no, 0x7a))) > maxRandom) continue;
    const path = solve(P, pos)!;
    const kinds = new Set(path.map((m) => m.car)).size;
    // 動かす車の種類が多く、バスから遠い車まで動かすものを優先
    const score = kinds * 1000 + rng() * 100;
    if (score > bestScore) {
      bestScore = score;
      best = k;
    }
  }
  return best < 0 ? null : Array.from(posOfKey(P, best));
}

/** 目標の par に届く盤を探す（シード → 決定的）。priors = 既出の同じ大きさの盤のマスの種類 */
export function search(no: number, spec: Spec, budgetMs: number, priors: Int8Array[] = []): Found | null {
  const t0 = Date.now();
  let analyses = 0; // これを数えて、一定数をこえたらバスの初期列の指定をゆるめる（時間でなく回数なので、結果は再現できる）
  const steps = spec.steps ?? 4000;
  for (let attempt = 0; Date.now() - t0 < budgetMs; attempt++) {
    const rng = mulberry32(hash2(no, attempt));
    const k = spec.cars[0] + Math.floor(rng() * (spec.cars[1] - spec.cars[0] + 1));
    let cur: Board = randomBoard(rng, spec.n, k, spec.busRow ?? spec.shape?.busRow ?? -1);
    let a = analyze(parseCars(spec.n, cur), parseCars(spec.n, cur).start, CAP);
    let st = 0;
    while (st < steps && Date.now() - t0 < budgetMs) {
      if (a && a.max >= spec.par) {
        const start = pickStart(no, cur, spec.n, a.dist, spec.par, spec, priors, analyses > RELAX_AFTER);
        if (start) return { base: cur, dist: a.dist, max: a.max, start };
      }
      st++;
      const m = mutate(rng, spec.n, cur, spec.cars[0], spec.cars[1], !!spec.shape);
      if (!m) continue;
      const P = parseCars(spec.n, m);
      const r = analyze(P, P.start, CAP);
      analyses++;
      if (!r) continue;
      if (!a || r.max >= a.max) {
        cur = m;
        a = r;
      }
    }
  }
  return null;
}

export function buildLevel(spec: Spec, no: number, found: Found): LevelDef {
  const start = found.start;
  const cars = found.base.map((c, i) => (c[3] === 1 ? [c[0]!, start[i]!, c[2]!, 1] : [start[i]!, c[1]!, c[2]!, 0]));
  const P = parseCars(spec.n, cars);
  const sols = countOptimal(parseCars(spec.n, found.base), keyOf(P, P.start), found.dist);
  return { id: spec.id, n: spec.n, cars, par: spec.par, base: found.base, states: found.dist.size, sols };
}

/** 面の初期配置のマスの種類 */
export const startGrid = (l: LevelDef): Int8Array => {
  const P = parseCars(l.n, l.cars);
  return catGrid(P, P.start);
};

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const picks = process.argv.slice(2); // ワールド番号（6）か面の ID（8-3）。無ければ全部
  const file = new URL('../src/levels.json', import.meta.url);
  const old: { name: string; n: number; levels: LevelDef[] }[] | null = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  const levels: (LevelDef | null)[] = LADDER.map((spec) => old?.[Number(spec.id.split('-')[0]) - 1]?.levels.find((l) => l.id === spec.id) ?? null);
  LADDER.forEach((spec, i) => {
    const w = Number(spec.id.split('-')[0]);
    if (levels[i] && picks.length && !picks.includes(String(w)) && !picks.includes(spec.id)) return;
    const t0 = Date.now();
    const priors = levels.slice(0, i).filter((l): l is LevelDef => !!l && l.n === spec.n).map(startGrid);
    const found = search(i + 1, spec, 3_000_000, priors);
    if (!found) throw new Error(`面 ${spec.id} が見つからない`);
    const lv = buildLevel(spec, i + 1, found);
    levels[i] = lv;
    console.log(`${spec.id} n=${spec.n} par=${spec.par} cars=${lv.cars.length} states=${lv.states} sols=${lv.sols} (${Date.now() - t0}ms)`);
  });
  const out = WORLD_NAMES.map((name, w) => {
    const ls = LADDER.map((s, i) => (Number(s.id.split('-')[0]) === w + 1 ? levels[i]! : null)).filter((l): l is LevelDef => !!l);
    return { name, n: ls[0]!.n, levels: ls };
  });
  writeFileSync(process.env.OUT ? process.env.OUT : file, JSON.stringify(out) + '\n');
}
export type { Parsed };
