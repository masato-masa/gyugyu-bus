// 面の生成（npm run levels）。シードから決定的。
//   1. 「解けた状態」の盤（バスが出口の位置・ほかの車がばらばら）をでたらめに作る。
//   2. その盤から動かせる全状態（連結成分）を幅優先で集め、各状態の「出口までの最短手数」を出す。
//   3. 目標の par に届かなければ盤を少しずつ変えて（車の移動・向き変更・追加・削除）、いちばん遠い状態が遠くなる方向へ登る。
//   4. 成分の中から「最短手数がちょうど par」の状態を選ぶ（最短手順で動かす車の種類が多いものを優先）。
// 面の番号 → シード（hash2(番号, 試行)）なので、同じ入力から必ず同じ面になる。
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { keyOf, parseCars, posOfKey, type LevelDef, type Parsed } from '../src/logic.ts';
import { analyze, countOptimal, hash2, mulberry32, solve } from '../src/solver.ts';

export type Board = number[][];
export interface Spec {
  id: string;
  n: number;
  /** バス以外の車の台数の範囲 */
  cars: [number, number];
  par: number;
}
export const CAP = 150_000; // 連結成分の大きさの上限（ヒントの待ち時間のため）

const WORLD_NAMES = ['はじめて', 'まちかど', 'スーパー', 'えきまえ', 'ゆうえんち', 'うらみち', 'サービスエリア', 'ターミナル'];
const WORLD_N = [4, 5, 5, 6, 6, 6, 6, 6];
const WORLD_CARS: [number, number][] = [[2, 4], [3, 6], [5, 8], [6, 9], [7, 10], [8, 11], [9, 12], [10, 13]];
const WORLD_PAR = [
  [3, 4, 4, 5, 6],
  [6, 7, 8, 8, 9],
  [9, 10, 11, 12, 12],
  [12, 13, 14, 15, 16],
  [16, 17, 18, 19, 20],
  [20, 21, 22, 23, 24],
  [24, 25, 27, 28, 30],
  [30, 32, 34, 37, 40],
];
export const LADDER: Spec[] = WORLD_PAR.flatMap((ps, w) => ps.map((par, k) => ({ id: `${w + 1}-${k + 1}`, n: WORLD_N[w]!, cars: WORLD_CARS[w]!, par })));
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

const randomCar = (rng: () => number, n: number): number[] => {
  const h = rng() < 0.5 ? 1 : 0;
  const len = rng() < (n === 4 ? 0.15 : 0.28) ? 3 : 2;
  const a = Math.floor(rng() * n); // 動かない軸
  const b = Math.floor(rng() * (n - len + 1)); // 動く軸
  return h ? [a, b, len, 1] : [b, a, len, 0];
};

/** バスは出口の位置（右端）に置いた「解けた状態」から始める */
export function randomBoard(rng: () => number, n: number, k: number): Board {
  const row = Math.floor(rng() * n);
  const b: Board = [[row, n - 2, 2, 1]];
  for (let tries = 0; b.length < k + 1 && tries < 200; tries++) {
    const c = randomCar(rng, n);
    if (!overlaps(n, b, -1, c)) b.push(c);
  }
  return b;
}

export function mutate(rng: () => number, n: number, b: Board, lo: number, hi: number): Board | null {
  const nb = b.map((c) => c.slice());
  const roll = rng();
  const count = nb.length - 1;
  if (roll < 0.62 && count > 0) {
    const i = 1 + Math.floor(rng() * count);
    const c = randomCar(rng, n);
    if (overlaps(n, nb, i, c)) return null;
    nb[i] = c;
  } else if (roll < 0.8 && count < hi) {
    const c = randomCar(rng, n);
    if (overlaps(n, nb, -1, c)) return null;
    nb.push(c);
  } else if (count > lo) {
    nb.splice(1 + Math.floor(rng() * count), 1);
  } else return null;
  return nb;
}

export interface Found {
  base: Board;
  dist: Map<number, number>;
  max: number;
}

/** 目標の par に届く盤を探す（シード → 決定的） */
export function search(no: number, spec: Spec, budgetMs: number): Found | null {
  const t0 = Date.now();
  for (let attempt = 0; Date.now() - t0 < budgetMs; attempt++) {
    const rng = mulberry32(hash2(no, attempt));
    let k = spec.cars[0] + Math.floor(rng() * (spec.cars[1] - spec.cars[0] + 1));
    let cur: Board = randomBoard(rng, spec.n, k);
    let a = analyze(parseCars(spec.n, cur), parseCars(spec.n, cur).start, CAP);
    let steps = 0;
    while (steps < 4000 && Date.now() - t0 < budgetMs) {
      if (a && a.max >= spec.par && minPar(a.dist, spec.par)) return { base: cur, dist: a.dist, max: a.max };
      steps++;
      const m = mutate(rng, spec.n, cur, spec.cars[0], spec.cars[1]);
      if (!m) continue;
      const P = parseCars(spec.n, m);
      const r = analyze(P, P.start, CAP);
      if (!r) continue;
      if (!a || r.max >= a.max) {
        cur = m;
        a = r;
      }
    }
  }
  return null;
}
const minPar = (dist: Map<number, number>, par: number): boolean => {
  for (const d of dist.values()) if (d === par) return true;
  return false;
};

/** 成分の中から「最短手数 = par」の状態を 1 つ選ぶ（決定的） */
export function pickStart(no: number, base: Board, n: number, dist: Map<number, number>, par: number): number[] {
  const P = parseCars(n, base);
  const cand: number[] = [];
  for (const [k, d] of dist) if (d === par) cand.push(k);
  cand.sort((x, y) => x - y);
  const rng = mulberry32(hash2(no, 0x51ed));
  const sample: number[] = [];
  const pool = cand.slice();
  while (sample.length < 40 && pool.length) sample.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]!);
  let best = -1;
  let bestScore = -1;
  for (const k of sample) {
    const pos = Array.from(posOfKey(P, k));
    const path = solve(P, pos)!;
    const kinds = new Set(path.map((m) => m.car)).size;
    // 動かす車の種類が多く、バスから遠い車まで動かすものを優先
    const score = kinds * 1000 + rng() * 100;
    if (score > bestScore) {
      bestScore = score;
      best = k;
    }
  }
  return Array.from(posOfKey(P, best));
}

export function buildLevel(spec: Spec, no: number, found: Found): LevelDef {
  const start = pickStart(no, found.base, spec.n, found.dist, spec.par);
  const cars = found.base.map((c, i) => (c[3] === 1 ? [c[0]!, start[i]!, c[2]!, 1] : [start[i]!, c[1]!, c[2]!, 0]));
  const P = parseCars(spec.n, cars);
  const sols = countOptimal(parseCars(spec.n, found.base), keyOf(P, P.start), found.dist);
  return { id: spec.id, n: spec.n, cars, par: spec.par, base: found.base, states: found.dist.size, sols };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const only = process.argv[2];
  const out: { name: string; n: number; levels: LevelDef[] }[] = [];
  LADDER.forEach((spec, i) => {
    const w = Number(spec.id.split('-')[0]) - 1;
    if (only && only !== spec.id && !spec.id.startsWith(only + '-')) return;
    const t0 = Date.now();
    const cacheFile = new URL(`./${spec.id}.tmp.json`, import.meta.url);
    let lv: LevelDef;
    if (existsSync(cacheFile)) lv = JSON.parse(readFileSync(cacheFile, 'utf8')) as LevelDef;
    else {
      const found = search(i + 1, spec, 3_000_000);
      if (!found) throw new Error(`面 ${spec.id} が見つからない`);
      lv = buildLevel(spec, i + 1, found);
    }
    (out[w] ??= { name: WORLD_NAMES[w]!, n: spec.n, levels: [] }).levels.push(lv);
    console.log(`${spec.id} n=${spec.n} par=${spec.par} cars=${lv.cars.length} states=${lv.states} sols=${lv.sols} (${Date.now() - t0}ms)`);
  });
  if (!only) writeFileSync(new URL('../src/levels.json', import.meta.url), JSON.stringify(out) + '\n');
}
export type { Parsed };
