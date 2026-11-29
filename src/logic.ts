// ぎゅうぎゅうバスの盤のしくみ（ブラウザでも scripts でも使う）。
// 車は自分の向きにだけ動ける。cars[0] が赤いバス（横向き・2 マス）で、右端まで行けば出口から出られる。
export interface LevelDef {
  id: string;
  n: number;
  /** [行, 列, 長さ, 横向きなら 1] （左上のマス）。0 番目がバス */
  cars: number[][];
  par: number;
  /** この面の元になった「解けた状態の盤」（生成の再現に使う） */
  base: number[][];
  /** 計測値（audit が測り直して照合する） */
  states: number;
  sols: number;
}

export interface Car {
  len: number;
  h: boolean;
  /** 横向きなら行、縦向きなら列（動かない軸） */
  line: number;
  /** 動く軸での最初の位置 */
  p0: number;
}

export interface Parsed {
  n: number;
  cars: Car[];
  start: number[];
  /** バスがこの位置まで来たら出口 */
  goal: number;
  /** 状態を 1 つの数にするための重み（n の累乗） */
  w: number[];
}

export interface Move {
  car: number;
  from: number;
  to: number;
}

export function parseCars(n: number, defs: number[][]): Parsed {
  const cars: Car[] = defs.map(([r, c, len, h]) => ({ len: len!, h: h === 1, line: h === 1 ? r! : c!, p0: h === 1 ? c! : r! }));
  return { n, cars, start: cars.map((c) => c.p0), goal: n - 2, w: cars.map((_, i) => Math.pow(n, i)) };
}
export const parseLevel = (l: LevelDef): Parsed => parseCars(l.n, l.cars);
export const parseBase = (l: LevelDef): Parsed => parseCars(l.n, l.base);

/** 車の t 番目のマス（盤の通し番号） */
export const cellAt = (car: Car, pos: number, t: number, n: number): number => (car.h ? car.line * n + pos + t : (pos + t) * n + car.line);

export function occupancy(P: Parsed, pos: ArrayLike<number>, out?: Int8Array): Int8Array {
  const n = P.n;
  const occ = out ?? new Int8Array(n * n);
  occ.fill(-1);
  for (let i = 0; i < P.cars.length; i++) {
    const car = P.cars[i]!;
    for (let t = 0; t < car.len; t++) occ[cellAt(car, pos[i]!, t, n)] = i;
  }
  return occ;
}

/** その車が動ける位置の範囲（現在位置を含む） */
export function rangeOf(P: Parsed, pos: ArrayLike<number>, occ: Int8Array, i: number): { lo: number; hi: number } {
  const n = P.n;
  const car = P.cars[i]!;
  const at = (p: number): number => (car.h ? car.line * n + p : p * n + car.line);
  let lo = pos[i]!;
  while (lo > 0 && occ[at(lo - 1)] === -1) lo--;
  let hi = pos[i]!;
  while (hi + car.len < n && occ[at(hi + car.len)] === -1) hi++;
  return { lo, hi };
}

export const isGoal = (P: Parsed, pos: ArrayLike<number>): boolean => pos[0] === P.goal;

export function keyOf(P: Parsed, pos: ArrayLike<number>): number {
  let k = 0;
  for (let i = 0; i < P.cars.length; i++) k += pos[i]! * P.w[i]!;
  return k;
}
export function posOfKey(P: Parsed, key: number, out?: Int8Array): Int8Array {
  const pos = out ?? new Int8Array(P.cars.length);
  const n = P.n;
  for (let i = 0; i < P.cars.length; i++) {
    pos[i] = key % n;
    key = Math.floor(key / n);
  }
  return pos;
}

/** いまの状態から 1 手（同じ向きに何マスでも 1 手）で行ける全部 */
export function slides(P: Parsed, pos: ArrayLike<number>): Move[] {
  const occ = occupancy(P, pos);
  const out: Move[] = [];
  for (let i = 0; i < P.cars.length; i++) {
    const { lo, hi } = rangeOf(P, pos, occ, i);
    for (let p = lo; p <= hi; p++) if (p !== pos[i]) out.push({ car: i, from: pos[i]!, to: p });
  }
  return out;
}

/** n×n マスの配置。バスが A、ほかは B, C, ... */
export function gridOf(P: Parsed, pos: ArrayLike<number>): string[] {
  const occ = occupancy(P, pos);
  const rows: string[] = [];
  for (let r = 0; r < P.n; r++) {
    let s = '';
    for (let c = 0; c < P.n; c++) {
      const v = occ[r * P.n + c]!;
      s += v < 0 ? '.' : String.fromCharCode(65 + v);
    }
    rows.push(s);
  }
  return rows;
}

/** ★: par 以内で 3、par+3 以内で 2 */
export const starsOf = (moves: number, par: number): 1 | 2 | 3 => (moves <= par ? 3 : moves <= par + 3 ? 2 : 1);
export const sameDir = (a: { car: number; from: number; to: number }, b: { car: number; from: number; to: number }): boolean =>
  a.car === b.car && Math.sign(a.to - a.from) === Math.sign(b.to - b.from);
