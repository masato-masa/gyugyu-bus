// 方式 B: 方式 A とは作りが違う、別実装の最少手数。
//   ・状態 = 盤の配置そのもの（n×n の文字列。バス = A、ほかの車 = B, C, ...）に「直前に動かした車と向き」を足したもの。
//   ・動かし方は 1 マスずつ。直前と同じ車を同じ向きに続けて動かすなら 0 手、それ以外は 1 手（0-1 幅優先）。
//   ・ゴール = 盤の文字列で A が右端のマスにいること。
// 方式 A は「1 台を何マスでも 1 辺」の幅優先なので、数え方も探索の形も別物。
export function minMovesB(rows: string[]): number {
  const n = rows.length;
  const start = rows.join('');
  const letters = Array.from(new Set(start.replace(/\./g, ''))).sort();
  // 車の向き（同じ文字が同じ行に 2 つ以上あれば横向き）
  const horiz = new Map<string, boolean>();
  for (const L of letters) {
    const idx = [...start].map((ch, i) => (ch === L ? i : -1)).filter((i) => i >= 0);
    horiz.set(L, Math.floor(idx[0]! / n) === Math.floor(idx[1]! / n));
  }
  const rowA = Math.floor(start.indexOf('A') / n);
  const goalIdx = rowA * n + (n - 1);
  const isGoal = (g: string): boolean => g[goalIdx] === 'A';

  const dist = new Map<string, number>();
  const key = (g: string, last: string): string => `${g}|${last}`;
  dist.set(key(start, ''), 0);
  const levels: string[][] = [[key(start, '')]];
  for (let d = 0; d < levels.length; d++) {
    const stack = levels[d]!;
    while (stack.length) {
      const k = stack.pop()!;
      if (dist.get(k) !== d) continue;
      const bar = k.indexOf('|');
      const g = k.slice(0, bar);
      const last = k.slice(bar + 1);
      if (isGoal(g)) return d;
      for (const L of letters) {
        const cells: number[] = [];
        for (let i = 0; i < g.length; i++) if (g[i] === L) cells.push(i);
        const h = horiz.get(L)!;
        const step = h ? 1 : n;
        const lo = cells[0]!;
        const hi = cells[cells.length - 1]!;
        for (const dir of [1, -1]) {
          // 1 マス先が盤の中で、空いているか
          const tip = dir === 1 ? hi + step : lo - step;
          if (tip < 0 || tip >= n * n) continue;
          if (h && Math.floor(tip / n) !== Math.floor(lo / n)) continue;
          if (g[tip] !== '.') continue;
          const tail = dir === 1 ? lo : hi;
          const a = g.split('');
          a[tip] = L;
          a[tail] = '.';
          const ng = a.join('');
          const tag = `${L}${dir}`;
          const cost = last === tag ? 0 : 1;
          const nk = key(ng, tag);
          const nd = d + cost;
          const old = dist.get(nk);
          if (old === undefined || nd < old) {
            dist.set(nk, nd);
            (levels[nd] ??= []).push(nk);
          }
        }
      }
    }
  }
  return -1;
}
