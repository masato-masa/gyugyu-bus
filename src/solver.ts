// 最少手数を求める幅優先探索（方式 A）。状態 = 全部の車の位置を n 進数 1 つにしたもの。
// 1 手 = 1 台を同じ向きに何マス動かしてもよい。辺の重みはどれも 1。
import { keyOf, occupancy, posOfKey, rangeOf, type Move, type Parsed } from './logic.ts';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const hash2 = (a: number, b: number): number => {
  let h = Math.imul(a + 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return h >>> 0;
};

const scratch = new WeakMap<Parsed, { pos: Int8Array; occ: Int8Array }>();
const getScratch = (P: Parsed): { pos: Int8Array; occ: Int8Array } => {
  let s = scratch.get(P);
  if (!s) {
    s = { pos: new Int8Array(P.cars.length), occ: new Int8Array(P.n * P.n) };
    scratch.set(P, s);
  }
  return s;
};

/** key の状態から 1 手で行ける状態を cb に渡す（key 算術で作るので速い） */
export function neighbors(P: Parsed, key: number, cb: (nk: number, car: number, to: number) => void): void {
  const { pos, occ } = getScratch(P);
  posOfKey(P, key, pos);
  occupancy(P, pos, occ);
  for (let i = 0; i < P.cars.length; i++) {
    const { lo, hi } = rangeOf(P, pos, occ, i);
    const p = pos[i]!;
    const wi = P.w[i]!;
    for (let q = lo; q <= hi; q++) if (q !== p) cb(key + (q - p) * wi, i, q);
  }
}

/** pos から出口までの最短手順（無ければ null）。見つけた時点で打ち切る。 */
export function solve(P: Parsed, pos: ArrayLike<number>): Move[] | null {
  const k0 = keyOf(P, pos);
  const par = new Map<number, number>();
  par.set(k0, -1);
  let frontier = [k0];
  const goalAt = (k: number): boolean => k % P.n === P.goal;
  let found = goalAt(k0) ? k0 : -1;
  while (found < 0 && frontier.length) {
    const next: number[] = [];
    for (const k of frontier) {
      neighbors(P, k, (nk) => {
        if (found >= 0 || par.has(nk)) return;
        par.set(nk, k);
        if (goalAt(nk)) found = nk;
        else next.push(nk);
      });
      if (found >= 0) break;
    }
    frontier = next;
  }
  if (found < 0) return null;
  const keys: number[] = [];
  for (let k = found; k !== -1; k = par.get(k)!) keys.push(k);
  keys.reverse();
  const out: Move[] = [];
  for (let s = 1; s < keys.length; s++) {
    const a = posOfKey(P, keys[s - 1]!);
    const b = posOfKey(P, keys[s]!);
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) out.push({ car: i, from: a[i]!, to: b[i]! });
  }
  return out;
}

/** 連結成分を全部集め、各状態の「出口までの最短手数」を返す。cap を超えたら null。 */
export function analyze(P: Parsed, pos: ArrayLike<number>, cap: number): { dist: Map<number, number>; max: number } | null {
  const k0 = keyOf(P, pos);
  const seen = new Set<number>([k0]);
  const list = [k0];
  for (let h = 0; h < list.length; h++) {
    neighbors(P, list[h]!, (nk) => {
      if (!seen.has(nk)) {
        seen.add(nk);
        list.push(nk);
      }
    });
    if (list.length > cap) return null;
  }
  const dist = new Map<number, number>();
  let frontier: number[] = [];
  for (const k of list) {
    if (k % P.n === P.goal) {
      dist.set(k, 0);
      frontier.push(k);
    }
  }
  let d = 0;
  while (frontier.length) {
    d++;
    const next: number[] = [];
    for (const k of frontier) {
      neighbors(P, k, (nk) => {
        if (!dist.has(nk)) {
          dist.set(nk, d);
          next.push(nk);
        }
      });
    }
    frontier = next;
  }
  return { dist, max: d - 1 };
}

/** 最短手順の本数（dist は analyze の結果） */
export function countOptimal(P: Parsed, startKey: number, dist: Map<number, number>): number {
  const memo = new Map<number, number>();
  const go = (k: number): number => {
    const d = dist.get(k)!;
    if (d === 0) return 1;
    const m = memo.get(k);
    if (m !== undefined) return m;
    let s = 0;
    neighbors(P, k, (nk) => {
      if (dist.get(nk) === d - 1) s += go(nk);
    });
    s = Math.min(s, 1e9);
    memo.set(k, s);
    return s;
  };
  return go(startKey);
}

/** でたらめプレイの成功率: 毎回、動かせる手（車・向き・マス数）から一様に 1 つ選ぶ。 */
export function randomSuccess(P: Parsed, start: ArrayLike<number>, trials: number, budget: number, rng: () => number): number {
  let ok = 0;
  const k0 = keyOf(P, start);
  for (let t = 0; t < trials; t++) {
    let k = k0;
    for (let s = 0; s < budget; s++) {
      if (k % P.n === P.goal) {
        ok++;
        break;
      }
      const cand: number[] = [];
      neighbors(P, k, (nk) => cand.push(nk));
      k = cand[Math.floor(rng() * cand.length)]!;
    }
  }
  return ok / trials;
}

/** analyze の距離表から、pos からの最短手順を作る（毎回、距離が 1 減る手のうち最初のものを選ぶ）。表に無ければ null */
export function hintPath(P: Parsed, dist: Map<number, number>, pos: ArrayLike<number>): Move[] | null {
  let k = keyOf(P, pos);
  let d = dist.get(k);
  if (d === undefined) return null;
  const out: Move[] = [];
  while (d > 0) {
    let pick: { nk: number; car: number; to: number } | null = null;
    neighbors(P, k, (nk, car, to) => {
      if (!pick && dist.get(nk) === d! - 1) pick = { nk, car, to };
    });
    if (!pick) return null;
    const p = pick as { nk: number; car: number; to: number };
    out.push({ car: p.car, from: posOfKey(P, k)[p.car]!, to: p.to });
    k = p.nk;
    d--;
  }
  return out;
}
