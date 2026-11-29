// 導入面（W1）の「何を教える面か」を、初期配置から数える（生成と audit が同じ関数を使う）。
//   blockers: バスの前（出口側）に立ちふさがっている車の台数
//   depth:    いちばん深い「どかすために別の車をどかす」の段数。
//             0 = 立ちふさがる車がどれも、自分だけを動かせば道から出られる
//             1 = 1 台は、別の車を先にどかさないと出られない（2 段の依存）
//             2 = さらにその車も、別の車を先に…（3 段）
import { cellAt, occupancy, type Parsed } from '../src/logic.ts';

export interface Lesson {
  blockers: number;
  depth: number;
}

const INF = 99;

function need(P: Parsed, pos: ArrayLike<number>, occ: Int8Array, x: number, avoid: Set<number>, stack: number[]): number {
  const n = P.n;
  const car = P.cars[x]!;
  const cur = pos[x]!;
  let best = INF;
  for (let q = 0; q + car.len <= n; q++) {
    if (q === cur) continue;
    let hit = false;
    for (let t = 0; t < car.len; t++) if (avoid.has(cellAt(car, q, t, n))) hit = true;
    if (hit) continue;
    // cur → q の途中でなぞるマス（自分が今いるマスは除く）
    const swept = new Set<number>();
    const lo = Math.min(cur, q);
    const hi = Math.max(cur, q);
    for (let p = lo; p <= hi; p++) for (let t = 0; t < car.len; t++) swept.add(cellAt(car, p, t, n));
    for (let t = 0; t < car.len; t++) swept.delete(cellAt(car, cur, t, n));
    const owners = new Set<number>();
    for (const c of swept) if (occ[c]! >= 0) owners.add(occ[c]!);
    if (owners.size === 0) return 0;
    if (stack.includes(x)) continue;
    let worst = 0;
    for (const y of owners) worst = Math.max(worst, y === 0 ? INF : need(P, pos, occ, y, swept, [...stack, x]));
    best = Math.min(best, 1 + worst);
  }
  return best;
}

export function lessonOf(P: Parsed, pos: ArrayLike<number>): Lesson {
  const n = P.n;
  const occ = occupancy(P, pos);
  const bus = P.cars[0]!;
  const ahead = new Set<number>();
  for (let c = pos[0]! + 2; c < n; c++) ahead.add(bus.line * n + c);
  const blockers = new Set<number>();
  for (const c of ahead) if (occ[c]! > 0) blockers.add(occ[c]!);
  let depth = 0;
  for (const b of blockers) depth = Math.max(depth, need(P, pos, occ, b, ahead, []));
  return { blockers: blockers.size, depth };
}
