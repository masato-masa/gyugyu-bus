import type { Move, Parsed } from '../logic.ts';
import { solve } from '../solver.ts';

/**
 * ヒントの計算。Worker が使えれば Worker に頼み（画面は止まらない）、使えない・遅すぎるときはその場で解く（同期フォールバック）。
 * 最大の盤（約 4 万状態）で、CPU 4 倍遅の同期計算は 140〜170ms かかっていた。
 */
export class HintService {
  private w: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, { pos: number[]; res: (p: Move[] | null) => void; timer: number }>();

  constructor(private P: Parsed) {
    try {
      this.w = new Worker(new URL('./hint.worker.ts', import.meta.url), { type: 'module' });
      this.w.onmessage = (e: MessageEvent<{ id: number; path: Move[] | null }>) => {
        const p = this.pending.get(e.data.id);
        if (!p) return;
        window.clearTimeout(p.timer);
        this.pending.delete(e.data.id);
        p.res(e.data.path);
      };
      this.w.onerror = () => this.fallbackAll();
      this.w.postMessage({ t: 'init', P });
    } catch {
      this.w = null;
    }
  }

  private fallbackAll(): void {
    this.w?.terminate();
    this.w = null;
    const all = [...this.pending.values()];
    this.pending.clear();
    for (const p of all) {
      window.clearTimeout(p.timer);
      p.res(solve(this.P, p.pos));
    }
  }

  hint(pos: number[]): Promise<Move[] | null> {
    const w = this.w;
    if (!w) return Promise.resolve(solve(this.P, pos));
    return new Promise((res) => {
      const id = ++this.seq;
      // 3 秒たっても答えが来なければ、Worker をあきらめてその場で解く
      const timer = window.setTimeout(() => this.fallbackAll(), 3000);
      this.pending.set(id, { pos, res, timer });
      w.postMessage({ t: 'hint', id, pos });
    });
  }

  dispose(): void {
    this.w?.terminate();
    this.w = null;
    for (const p of this.pending.values()) window.clearTimeout(p.timer);
    this.pending.clear();
  }
}
