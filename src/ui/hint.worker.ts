// ヒントの計算（Worker）。最初に連結成分を全部集めて「出口までの距離表」を作り、ヒントは表から引く。
// 表を作っている間に来たヒントは、表ができてから答える（作るのは大きい盤でも数百 ms、画面は止まらない）。
import type { Parsed } from '../logic.ts';
import { analyze, hintPath, solve } from '../solver.ts';

let P: Parsed | null = null;
let dist: Map<number, number> | null = null;

self.onmessage = (e: MessageEvent<{ t: 'init'; P: Parsed } | { t: 'hint'; id: number; pos: number[] }>) => {
  const m = e.data;
  if (m.t === 'init') {
    P = m.P;
    dist = analyze(P, P.start, Infinity)?.dist ?? null;
  } else if (P) {
    const path = (dist && hintPath(P, dist, m.pos)) || solve(P, m.pos);
    (self as unknown as Worker).postMessage({ id: m.id, path });
  }
};
