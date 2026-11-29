import { iconGear } from '../icons.ts';
import { carSvg } from '../art.ts';
import { openDevSheet, openSettingsSheet } from '../sheets.ts';
import type { Deps } from '../types.ts';

/** ホームの絵: 4×4 の駐車場で、バスがぎゅうぎゅうの間をぬけて出口へ（コード製）。 [行, 列, 長さ, 横向き] */
const HERO: { car: number[]; index: number; cls: string }[] = [
  { car: [1, 0, 2, 1], index: 0, cls: 'hero-bus' },
  { car: [2, 0, 2, 1], index: 1, cls: '' },
  { car: [3, 0, 3, 1], index: 2, cls: '' },
  { car: [0, 3, 2, 0], index: 3, cls: 'hero-slide' },
  { car: [0, 0, 2, 1], index: 4, cls: '' },
];

const heroHtml = (): string => {
  let bg = '';
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) bg += `<rect x="${c + 0.04}" y="${r + 0.04}" width="0.92" height="0.92" rx="0.16" fill="${(r + c) & 1 ? '#e9e5de' : '#f4f1ea'}"/>`;
  const exit = `<rect x="4" y="1.04" width="0.5" height="0.92" rx="0.1" fill="#f4f1ea"/><path d="M4.12 1.3 L4.38 1.5 L4.12 1.7" fill="none" stroke="#2fa866" stroke-width="0.08" stroke-linecap="round" stroke-linejoin="round"/>`;
  const cars = HERO.map((h) => {
    const [r, c, len, hz] = h.car as [number, number, number, number];
    const inner = carSvg(h.index, len, hz === 1).replace(/^<svg[^>]*>/, '<g>').replace(/<\/svg>$/, '</g>');
    return `<g transform="translate(${c} ${r})"><g class="${h.cls}">${inner}</g></g>`;
  }).join('');
  return `<svg class="hero-board" viewBox="-0.2 -0.2 4.9 4.4"><rect x="-0.2" y="-0.2" width="4.4" height="4.4" rx="0.34" fill="#b9a79b"/>${bg}${exit}${cars}</svg>`;
};

export function renderHome(root: HTMLElement, deps: Deps): () => void {
  const { store } = deps;
  const draw = (): void => {
    const total = store.total();
    root.innerHTML = `
      <div class="app app-home home-screen">
        <div class="home-top">
          <button class="icon-btn settings-btn" type="button" aria-label="設定">${iconGear()}</button>
        </div>
        <div class="home">
          <div class="home-hero" aria-hidden="true">${heroHtml()}</div>
          <h1 class="home-title">ぎゅうぎゅうバス</h1>
          <div class="home-buttons">
            <button class="home-btn primary resume-btn" type="button">${total > 0 ? 'つづきから' : 'はじめる'}</button>
            <button class="home-btn select-btn" type="button">ステージをえらぶ</button>
          </div>
        </div>
        <button class="dev-pill" type="button">テスト用</button>
      </div>`;
  };
  draw();
  const onClick = (ev: Event): void => {
    const t = ev.target as HTMLElement;
    if (t.closest('.resume-btn')) deps.go({ screen: 'play', levelId: store.firstUncleared() });
    else if (t.closest('.select-btn')) deps.go({ screen: 'select' });
    else if (t.closest('.settings-btn')) openSettingsSheet();
    else if (t.closest('.dev-pill')) openDevSheet(store, draw);
  };
  root.addEventListener('click', onClick);
  return () => root.removeEventListener('click', onClick);
}
