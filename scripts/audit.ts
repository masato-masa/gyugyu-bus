// 全面の再検証（npm test）:
//   ・形: 8 ワールド × 5 面 = 40 面。盤 4〜6、車は 2・3 マス、はみ出し・重なりなし。cars[0] は横向き 2 マスのバス。
//   ・解ける・par: 方式 A（1 台を何マスでも 1 手の幅優先・成分を全部集めて出口からの距離を出す）と、
//     方式 B（盤の文字列 + 直前の動き、1 マスずつ・同じ車を同じ向きに続けるなら 0 手の 0-1 幅優先）が、どちらも par と一致する。
//     最短手順を 1 手ずつ打ち込んで、規則どおりに出口へ着く。
//   ・初期状態: バスが出口の位置にいない（既に解けていない）、バスの列が出口の列ではない。
//   ・再現: 「解けた状態の盤」base から、面の番号だけで同じ初期状態・状態数・最短手順の本数が出る。重複した盤が無い。
//   ・ヒント: どの状態でも、ヒントの 1 手は最短手順の最初の手（出口までの距離が 1 減る）。ヒントだけで par 手で完走できる。
//     さらに、わざと最短からそれた 1 手のあとでも、ヒントに従えば距離どおりの手数で出口へ着く。
//   ・難度: par はワールド内も全体も下がらず、ワールドの平均 par は厳密に上がる。par の範囲（W1 は 2〜6、W8 は 30〜40）。
//   ・導入（W1）: 面ごとに「立ちふさがる車の台数・どかすための依存の段数・状態数」が教える内容どおりで、
//     par・状態数が面ごとに増え、最後の面（1-5）のでたらめ成功率は 90% 以下。
//   ・偏り（W6〜W8）: バスの行・初期列が 1 つに寄らない、横縦の比・空きマスの左右上下差が範囲内、既出の盤との配置差が下限以上。
//     状態数・最短手順の本数・でたらめプレイの成功率を測って表にする（でたらめプレイの成功率は、ワールドの平均が上がるほど下がること）。
import data from '../src/levels.json' with { type: 'json' };
import { gridOf, isGoal, keyOf, parseBase, parseLevel, posOfKey, slides, starsOf, type LevelDef, sameDir } from '../src/logic.ts';
import { analyze, countOptimal, hash2, hintPath, mulberry32, randomSuccess, solve } from '../src/solver.ts';
import { minMovesB } from './solver-b.ts';
import { CAP, LADDER, cellDiff, emptySkew, pickStart, startGrid } from './gen-levels.ts';
import { lessonOf } from './lesson.ts';

let fails = 0;
const ok = (cond: boolean, msg: string): void => {
  if (!cond) {
    fails++;
    if (fails <= 40) console.error(`× ${msg}`);
  }
};

const all = data.flatMap((w, wi) => (w.levels as LevelDef[]).map((l, k) => ({ ...l, wi, k })));
const t0 = Date.now();

// ---- 形 ----
ok(data.length === 8, `ワールドが 8 つでない: ${data.length}`);
ok(all.length === 40, `面が 40 でない: ${all.length}`);
data.forEach((w, wi) => ok(w.levels.length === 5, `W${wi + 1} の面数 ${w.levels.length}`));
ok(new Set(all.map((l) => l.id)).size === all.length, 'ID が重複している');

interface Row {
  id: string;
  n: number;
  cars: number;
  par: number;
  states: number;
  sols: number;
  rnd: number;
  distinct: number;
}
const rows: Row[] = [];
const lessonRows: string[] = [];
const shapeRows: { id: string; row: number; col: number; want: number; v: number; lr: number; tb: number; empty: number; nearest: number }[] = [];
const startKeys = new Set<string>();
const baseKeys = new Set<string>();

all.forEach((l, no) => {
  const tag = `面 ${l.id}`;
  ok(l.id === `${l.wi + 1}-${l.k + 1}`, `${tag}: ID が並びと合わない`);
  ok(l.n >= 4 && l.n <= 6, `${tag}: 盤の大きさ ${l.n}`);
  const spec = LADDER[no]!;
  ok(spec.id === l.id && spec.par === l.par && spec.n === l.n, `${tag}: 目標表と合わない（par ${l.par} / 目標 ${spec.par}）`);
  // 盤の中に収まり、重ならない
  const cellsUsed = new Set<number>();
  let shapeOk = true;
  for (const [r, c, len, h] of l.cars as [number, number, number, number][]) {
    if (len !== 2 && len !== 3) shapeOk = false;
    for (let t = 0; t < len; t++) {
      const rr = h ? r : r + t;
      const cc = h ? c + t : c;
      if (rr < 0 || rr >= l.n || cc < 0 || cc >= l.n) shapeOk = false;
      else if (cellsUsed.has(rr * l.n + cc)) shapeOk = false;
      else cellsUsed.add(rr * l.n + cc);
    }
  }
  ok(shapeOk, `${tag}: 車がはみ出す・重なる・長さが 2,3 でない`);
  const bus = l.cars[0]!;
  ok(bus[2] === 2 && bus[3] === 1, `${tag}: cars[0] が横向き 2 マスのバスでない`);
  ok(l.cars.length >= 3 && l.cars.length <= 14, `${tag}: 車の数 ${l.cars.length}`);

  const P = parseLevel(l);
  // 初期状態
  ok(!isGoal(P, P.start), `${tag}: 初期状態でバスが出口の位置にいる`);
  ok(P.start[0]! < P.goal, `${tag}: バスが出口の列（${P.goal}）にいる`);
  ok(P.start[0] !== undefined && bus[1]! + 2 <= l.n - 1, `${tag}: バスの右端が盤の右端にある`);

  // 方式 A（成分全体）
  const A = analyze(P, P.start, CAP);
  ok(!!A, `${tag}: 連結成分が ${CAP} 超`);
  if (!A) return;
  const startKey = keyOf(P, P.start);
  const parA = A.dist.get(startKey);
  ok(parA === l.par, `${tag}: 方式 A の最少手数 ${parA} ≠ par ${l.par}`);
  ok(A.dist.size === l.states, `${tag}: 状態数 ${A.dist.size} ≠ 記録 ${l.states}`);

  // 最短手順（solve）が par 手、1 手ずつ規則どおりに出口へ
  const path = solve(P, P.start);
  ok(!!path && path.length === l.par, `${tag}: solve の手順 ${path?.length} 手 ≠ par ${l.par}`);
  if (path) {
    const cur = P.start.slice();
    let valid = true;
    for (const m of path) {
      const legal = slides(P, cur).some((s) => s.car === m.car && s.from === m.from && s.to === m.to);
      if (!legal) valid = false;
      cur[m.car] = m.to;
    }
    ok(valid && isGoal(P, cur), `${tag}: 最短手順が規則どおりに出口へ着かない`);
    // 手数の数え方（同じ車を同じ向きに続けたら 1 手）で数え直しても par になる
    let cnt = 0;
    let prev: (typeof path)[number] | null = null;
    for (const m of path) {
      if (!(prev && sameDir(prev, m))) cnt++;
      prev = m;
    }
    ok(cnt === l.par, `${tag}: 最短手順を標準の数え方で数えると ${cnt} 手`);
    // ★の境界
    ok(starsOf(l.par, l.par) === 3 && starsOf(l.par + 1, l.par) === 2 && starsOf(l.par + 3, l.par) === 2 && starsOf(l.par + 4, l.par) === 1, `${tag}: ★の境界`);
  }

  // 方式 B（別実装）
  const parB = minMovesB(gridOf(P, P.start));
  ok(parB === l.par, `${tag}: 方式 B の最少手数 ${parB} ≠ par ${l.par}`);

  // 再現: base から面の番号だけで同じ初期状態になる
  const PB = parseBase(l);
  ok(PB.start[0] === PB.goal, `${tag}: base の盤でバスが出口の位置にいない`);
  const AB = analyze(PB, PB.start, CAP)!;
  ok(AB.dist.size === l.states && AB.dist.get(startKey) === l.par, `${tag}: base から測り直すと状態数・par が合わない`);
  const priors = all.slice(0, no).filter((o) => o.n === l.n).map(startGrid);
  const again = pickStart(no + 1, l.base, l.n, AB.dist, l.par, spec, priors, true);
  const startAgain = P.start.map((v) => v);
  ok(!!again && again.every((v, i) => v === startAgain[i]), `${tag}: 面の番号から初期状態が再現できない`);
  const sols = countOptimal(PB, startKey, AB.dist);
  ok(sols === l.sols, `${tag}: 最短手順の本数 ${sols} ≠ 記録 ${l.sols}`);
  // base と cars は同じ車の並び（長さ・向きが同じ）
  ok(l.base.length === l.cars.length && l.base.every((b, i) => b[2] === l.cars[i]![2] && b[3] === l.cars[i]![3]), `${tag}: base と cars の車が違う`);
  // 重複
  const sk = `${l.n}:${l.cars.map((c) => c.join('.')).join(';')}`;
  ok(!startKeys.has(sk), `${tag}: 同じ初期配置の面がある`);
  startKeys.add(sk);
  const bk = `${l.n}:${l.base.map((c) => c.join('.')).join(';')}`;
  ok(!baseKeys.has(bk), `${tag}: 同じ元の盤の面がある`);
  baseKeys.add(bk);

  // ヒント: どの状態でも最初の 1 手で距離が 1 減る。完走できる。
  {
    const cur = P.start.slice();
    let steps = 0;
    let good = true;
    while (!isGoal(P, cur) && steps < 200) {
      const k = keyOf(P, cur);
      const d = A.dist.get(k)!;
      const hp = solve(P, cur)!;
      if (hp.length !== d) good = false;
      const m = hp[0]!;
      cur[m.car] = m.to;
      if (A.dist.get(keyOf(P, cur)) !== d - 1) good = false;
      steps++;
    }
    ok(good && steps === l.par, `${tag}: ヒントだけで ${steps} 手（par ${l.par}）/ 途中で距離が減らない`);
    // 最短からそれた 1 手のあと（手ごとに、いちばん遠ざかる手を 1 つ選ぶ）
    const rng = mulberry32(hash2(no, 99));
    const cur2 = P.start.slice();
    const sl = slides(P, cur2);
    const worse = sl.filter((s) => {
      const t = cur2.slice();
      t[s.car] = s.to;
      return A.dist.get(keyOf(P, t))! > l.par;
    });
    const pickM = (worse.length ? worse : sl)[Math.floor(rng() * (worse.length ? worse.length : sl.length))]!;
    cur2[pickM.car] = pickM.to;
    const d2 = A.dist.get(keyOf(P, cur2))!;
    let n2 = 0;
    while (!isGoal(P, cur2) && n2 < 200) {
      const m = solve(P, cur2)![0]!;
      cur2[m.car] = m.to;
      n2++;
    }
    ok(n2 === d2, `${tag}: それたあとのヒント完走が ${n2} 手（距離 ${d2}）`);
    // Worker が使う距離表からのヒント（hintPath）: 長さが距離と同じで、1 手ごとに規則どおり・距離が 1 減る
    for (const [label, from] of [['初期', P.start.slice()], ['それた後', (() => { const t = P.start.slice(); t[pickM.car] = pickM.to; return t; })()]] as [string, number[]][]) {
      const hp = hintPath(P, A.dist, from);
      const d0 = A.dist.get(keyOf(P, from))!;
      let good = !!hp && hp.length === d0;
      if (hp) {
        const t = from.slice();
        for (const m of hp) {
          if (!slides(P, t).some((s) => s.car === m.car && s.from === m.from && s.to === m.to)) good = false;
          t[m.car] = m.to;
        }
        good = good && isGoal(P, t);
      }
      ok(good, `${tag}: 距離表のヒント（${label}）が最短手順にならない`);
    }
  }

  // 難度の指標
  const rnd = randomSuccess(P, P.start, 300, 250, mulberry32(hash2(no + 1, 7)));
  const distinct = new Set(path!.map((m) => m.car)).size;
  rows.push({ id: l.id, n: l.n, cars: l.cars.length, par: l.par, states: l.states, sols: l.sols, rnd, distinct });

  // 導入面: 教える内容どおりの初期配置か
  if (spec.lesson) {
    const L = spec.lesson;
    const x = lessonOf(P, P.start);
    ok(x.blockers >= L.blockers[0] && x.blockers <= L.blockers[1], `${tag}: 立ちふさがる車 ${x.blockers} 台（${L.blockers}）`);
    ok(x.depth >= L.depth[0] && x.depth <= L.depth[1], `${tag}: 依存の段数 ${x.depth}（${L.depth}）`);
    ok(l.states >= L.minStates && l.states <= (L.maxStates ?? 1e9), `${tag}: 状態数 ${l.states}（${L.minStates}〜${L.maxStates ?? ''}）`);
    if (L.maxRandom !== undefined) ok(rnd <= 0.9, `${tag}: でたらめ成功率 ${(rnd * 100).toFixed(1)}% > 90%`);
    lessonRows.push(`| ${l.id} | ${l.n}×${l.n} | ${l.par} | ${x.blockers} | ${x.depth} | ${l.states} | ${(rnd * 100).toFixed(1)}% |`);
  }
  // 後半: 盤の偏りが範囲内か
  if (spec.shape) {
    const S = spec.shape;
    const g = startGrid(l);
    const sk = emptySkew(g, l.n);
    const v = l.cars.slice(1).filter((c) => c[3] === 0).length / (l.cars.length - 1);
    ok(l.cars[0]![0] === S.busRow, `${tag}: バスの行が ${l.cars[0]![0]}、指定は ${S.busRow}`);
    ok(v >= S.vShare[0] - 1e-9 && v <= S.vShare[1] + 1e-9, `${tag}: 縦向きの割合 ${v.toFixed(2)}`);
    ok(sk.lr <= S.balance && sk.tb <= S.balance, `${tag}: 空きマスの偏り 左右 ${sk.lr} 上下 ${sk.tb}`);
    let nearest = 99;
    for (const o of all.slice(0, no)) if (o.n === l.n) nearest = Math.min(nearest, cellDiff(startGrid(o), g));
    ok(nearest >= S.minDiff, `${tag}: 既出の盤との配置差 ${nearest} < ${S.minDiff}`);
    shapeRows.push({ id: l.id, row: l.cars[0]![0]!, col: l.cars[0]![1]!, want: S.busCol, v, lr: sk.lr, tb: sk.tb, empty: g.filter((x) => x === 0).length, nearest });
  }
});

// ---- 難度の単調性 ----
const worldRows = data.map((_, wi) => rows.filter((r) => r.id.startsWith(`${wi + 1}-`)));
rows.forEach((r, i) => {
  if (i > 0) ok(r.par >= rows[i - 1]!.par, `par が下がる: ${rows[i - 1]!.id}(${rows[i - 1]!.par}) → ${r.id}(${r.par})`);
});
const avg = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
const wPar = worldRows.map((ws) => avg(ws.map((r) => r.par)));
const wRnd = worldRows.map((ws) => avg(ws.map((r) => r.rnd)));
const wStates = worldRows.map((ws) => avg(ws.map((r) => r.states)));
wPar.forEach((v, i) => i > 0 && ok(v > wPar[i - 1]!, `ワールド平均 par が上がらない: W${i}→W${i + 1}`));
// 1% 未満どうしは 300 回の試行の揺れなので、0.5 ポイントまでは同じとみなす
wRnd.forEach((v, i) => i > 0 && ok(v <= wRnd[i - 1]! + (wRnd[i - 1]! < 0.01 ? 0.005 : 1e-9), `ワールド平均のでたらめ成功率が上がっている: W${i}→W${i + 1} (${wRnd[i - 1]!.toFixed(3)} → ${v.toFixed(3)})`));
const w1 = worldRows[0]!.map((r) => r.par);
const w8 = worldRows[7]!.map((r) => r.par);
ok(Math.min(...w1) >= 2 && Math.max(...w1) <= 6, `W1 の par が 2〜6 でない: ${w1}`);
ok(w1.every((p, i) => i === 0 || p > w1[i - 1]!), `W1 の par が 1 面ごとに上がらない: ${w1}`);
const w1s = worldRows[0]!.map((r) => r.states);
ok(w1s.every((p, i) => i === 0 || p > w1s[i - 1]!), `W1 の状態数が 1 面ごとに増えない: ${w1s}`);
ok(Math.min(...w8) >= 30 && Math.max(...w8) <= 40, `W8 の par が 30〜40 でない: ${w8}`);
// W6〜W8 の par の範囲と、バスの行・列の偏り
[[5, 20, 24], [6, 24, 30], [7, 30, 40]].forEach(([wi, lo, hi]) => {
  const ps = worldRows[wi!]!.map((r) => r.par);
  ok(Math.min(...ps) >= lo! && Math.max(...ps) <= hi!, `W${wi! + 1} の par が ${lo}〜${hi} でない: ${ps}`);
});
const countBy = (xs: number[]): number[] => xs.reduce((a, x) => ((a[x] = (a[x] ?? 0) + 1), a), [] as number[]);
if (shapeRows.length) {
  const byRow = countBy(shapeRows.map((r) => r.row));
  const byCol = countBy(shapeRows.map((r) => r.col));
  ok(Math.max(...byRow.map((x) => x ?? 0)) <= 3, `W6〜W8 のバスの行が偏っている: ${byRow}`);
  ok(Math.max(...byCol.map((x) => x ?? 0)) <= 5, `W6〜W8 のバスの初期列が偏っている: ${byCol}`);
  const pairCount = new Map<string, number>();
  shapeRows.forEach((r) => pairCount.set(`${r.row},${r.col}`, (pairCount.get(`${r.row},${r.col}`) ?? 0) + 1));
  ok(Math.max(...pairCount.values()) <= 2, 'W6〜W8 でバスの（行, 列）が 3 面以上で重なる');
}

// ---- 表 ----
const f = (x: number, d = 0): string => x.toFixed(d);
console.log('\nワールド別（平均）');
console.log('| W | 盤 | par | 状態数 | 最短手順の本数 | 動かす車の種類 | でたらめ成功率 |');
console.log('|---|---|---|---|---|---|---|');
worldRows.forEach((ws, i) =>
  console.log(`| W${i + 1} | ${ws[0]!.n}×${ws[0]!.n} | ${ws.map((r) => r.par).join('/')} | ${f(wStates[i]!)} | ${f(avg(ws.map((r) => r.sols)))} | ${f(avg(ws.map((r) => r.distinct)), 1)} | ${f(wRnd[i]! * 100, 1)}% |`),
);
if (lessonRows.length) {
  console.log('\nW1 の導入');
  console.log('| 面 | 盤 | par | 立ちふさがる車 | 依存の段数 | 状態数 | でたらめ成功率 |');
  console.log('|---|---|---|---|---|---|---|');
  lessonRows.forEach((r) => console.log(r));
}
if (shapeRows.length) {
  const byRow = countBy(shapeRows.map((r) => r.row));
  const byCol = countBy(shapeRows.map((r) => r.col));
  const nz = (a: number[], k: number): number => a[k] ?? 0;
  console.log('\nW6〜W8 の偏り');
  console.log(`バスの行 0〜5 の面数: ${[0, 1, 2, 3, 4, 5].map((k) => nz(byRow, k)).join('/')}、バスの初期列 0〜3 の面数: ${[0, 1, 2, 3].map((k) => nz(byCol, k)).join('/')}`);
  console.log(`バスの初期列が指定どおりの面: ${shapeRows.filter((r) => r.col === r.want).length} / ${shapeRows.length}（残りは、その par・盤の組で指定の列の状態が無かったので、近い列）`);
  console.log(`縦向きの割合 ${f(Math.min(...shapeRows.map((r) => r.v)), 2)}〜${f(Math.max(...shapeRows.map((r) => r.v)), 2)}、空きマスの左右差の最大 ${Math.max(...shapeRows.map((r) => r.lr))}・上下差の最大 ${Math.max(...shapeRows.map((r) => r.tb))}、既出の盤との配置差の最小 ${Math.min(...shapeRows.map((r) => r.nearest))}（マス）`);
}
console.log(`\n全 ${rows.length} 面 / par ${Math.min(...rows.map((r) => r.par))}〜${Math.max(...rows.map((r) => r.par))} / 車 ${Math.min(...rows.map((r) => r.cars))}〜${Math.max(...rows.map((r) => r.cars))} 台 / 状態数 ${Math.min(...rows.map((r) => r.states))}〜${Math.max(...rows.map((r) => r.states))}`);
console.log(`でたらめ成功率（300 回・250 手まで）: 1-1 = ${f(rows[0]!.rnd * 100)}% / 8-5 = ${f(rows[rows.length - 1]!.rnd * 100)}%`);
console.log(`所要 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`);
if (fails) {
  console.error(`\n失敗 ${fails} 件`);
  process.exit(1);
}
console.log('✓ すべて通った');
