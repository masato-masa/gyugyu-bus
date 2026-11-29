// 車の絵（コード製の SVG）。真上から見たかわいい丸み。下に濃い色の厚み、上に明るい面。
// 横向きを基準に描いて、縦向きは 90° 回して使う（前＝右・下）。viewBox は「マス」単位。

const WAGON = ['#6fb5a3', '#7f9fe0', '#efc650', '#e97f9a', '#a98ae0', '#86c46b', '#f0a35e', '#5fb7d6'];
const TRUCK = ['#7f9fe0', '#86c46b', '#efc650', '#e97f9a', '#6fb5a3'];
export const BUS_RED = '#e4574c';

const mix = (hex: string, k: number): string => {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s: number): number => Math.min(255, Math.round(((n >> s) & 255) * k));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
};

/** 横向き（x: 0〜len, y: 0〜1）の本体 */
function body(len: number, kind: 'bus' | 'wagon' | 'truck', color: string): string {
  const dark = mix(color, 0.7);
  const light = mix(color, 1.12);
  const glass = '#bfe3f5';
  const glassDark = '#8cc3e0';
  const R = len - 0.06;
  let s = '';
  // 影と厚み
  s += `<rect x="0.06" y="0.17" width="${len - 0.12}" height="0.8" rx="0.24" fill="${dark}"/>`;
  if (kind === 'truck') {
    // 荷台（左）と運転台（右）
    const cab = len - 0.98;
    s += `<rect x="0.08" y="0.1" width="${cab - 0.02}" height="0.8" rx="0.14" fill="#f6efe4"/>`;
    s += `<rect x="0.08" y="0.1" width="${cab - 0.02}" height="0.8" rx="0.14" fill="none" stroke="${mix('#d9cdb9', 0.95)}" stroke-width="0.04"/>`;
    for (const x of [0.5, 0.92, 1.34]) if (x < cab - 0.1) s += `<rect x="${x}" y="0.2" width="0.05" height="0.6" rx="0.025" fill="#e6dac6"/>`;
    s += `<rect x="${cab + 0.02}" y="0.1" width="${R - cab - 0.02}" height="0.8" rx="0.22" fill="${color}"/>`;
    s += `<rect x="${cab + 0.12}" y="0.18" width="${R - cab - 0.2}" height="0.64" rx="0.16" fill="${light}"/>`;
    s += `<rect x="${R - 0.34}" y="0.26" width="0.2" height="0.48" rx="0.08" fill="${glass}"/>`;
    s += `<rect x="${R - 0.34}" y="0.26" width="0.2" height="0.14" rx="0.07" fill="${glassDark}" opacity="0.5"/>`;
    s += lights(R);
    return s;
  }
  s += `<rect x="0.06" y="0.1" width="${len - 0.12}" height="0.8" rx="0.24" fill="${color}"/>`;
  s += `<rect x="0.16" y="0.16" width="${len - 0.32}" height="0.28" rx="0.14" fill="#fff" opacity="0.28"/>`;
  if (kind === 'wagon') {
    // 屋根・前後のガラス
    s += `<rect x="0.5" y="0.2" width="${len - 1.0}" height="0.6" rx="0.16" fill="${light}"/>`;
    s += `<rect x="${R - 0.46}" y="0.24" width="0.22" height="0.52" rx="0.09" fill="${glass}"/>`;
    s += `<rect x="${R - 0.46}" y="0.24" width="0.22" height="0.14" rx="0.07" fill="${glassDark}" opacity="0.5"/>`;
    s += `<rect x="0.26" y="0.27" width="0.16" height="0.46" rx="0.07" fill="${glassDark}"/>`;
  }
  s += lights(R);
  return s;
}
const lights = (R: number): string =>
  `<circle cx="${R - 0.1}" cy="0.26" r="0.075" fill="#fff6c8"/><circle cx="${R - 0.1}" cy="0.74" r="0.075" fill="#fff6c8"/>` +
  `<circle cx="0.14" cy="0.26" r="0.055" fill="#e0453c"/><circle cx="0.14" cy="0.74" r="0.055" fill="#e0453c"/>`;

/** 赤いバス: 屋根に窓の列、運転席に猫 */
function bus(len: number): string {
  const red = BUS_RED;
  const R = len - 0.06;
  let s = '';
  s += `<rect x="0.04" y="0.16" width="${len - 0.08}" height="0.82" rx="0.26" fill="${mix(red, 0.68)}"/>`;
  s += `<rect x="0.04" y="0.08" width="${len - 0.08}" height="0.84" rx="0.26" fill="${red}"/>`;
  s += `<rect x="0.14" y="0.13" width="${len - 0.28}" height="0.26" rx="0.13" fill="#fff" opacity="0.25"/>`;
  // 屋根
  s += `<rect x="0.22" y="0.19" width="${len - 0.84}" height="0.62" rx="0.16" fill="#fff4ea"/>`;
  s += `<rect x="0.3" y="0.28" width="0.26" height="0.44" rx="0.07" fill="#bfe3f5"/>`;
  s += `<rect x="0.62" y="0.28" width="0.26" height="0.44" rx="0.07" fill="#bfe3f5"/>`;
  s += `<rect x="0.94" y="0.28" width="${len - 1.74 > 0.1 ? 0.2 : 0.14}" height="0.44" rx="0.07" fill="#bfe3f5"/>`;
  // 運転席のガラスと猫
  const gx = R - 0.62;
  s += `<rect x="${gx}" y="0.17" width="0.5" height="0.66" rx="0.16" fill="#bfe3f5"/>`;
  s += `<rect x="${gx}" y="0.17" width="0.5" height="0.16" rx="0.08" fill="#8cc3e0" opacity="0.45"/>`;
  const cx = gx + 0.27;
  const cy = 0.5;
  s += `<path d="M${cx - 0.17} ${cy - 0.05} L${cx - 0.19} ${cy - 0.25} L${cx - 0.03} ${cy - 0.15} Z" fill="#f2a65a"/>`;
  s += `<path d="M${cx + 0.17} ${cy - 0.05} L${cx + 0.19} ${cy - 0.25} L${cx + 0.03} ${cy - 0.15} Z" fill="#f2a65a"/>`;
  s += `<ellipse cx="${cx}" cy="${cy + 0.02}" rx="0.2" ry="0.18" fill="#f6b673"/>`;
  s += `<circle cx="${cx - 0.07}" cy="${cy}" r="0.028" fill="#5a3a30"/><circle cx="${cx + 0.07}" cy="${cy}" r="0.028" fill="#5a3a30"/>`;
  s += `<path d="M${cx - 0.03} ${cy + 0.06} q0.03 0.035 0.06 0" fill="none" stroke="#5a3a30" stroke-width="0.022" stroke-linecap="round"/>`;
  s += lights(R);
  return s;
}

export type Kind = 'bus' | 'wagon' | 'truck';
export const kindOf = (index: number, len: number): Kind => (index === 0 ? 'bus' : len === 3 ? 'truck' : 'wagon');
export const colorOfCar = (index: number, len: number): string =>
  index === 0 ? BUS_RED : len === 3 ? TRUCK[(index - 1) % TRUCK.length]! : WAGON[(index - 1) % WAGON.length]!;

/** 車 1 台の SVG。横向きなら len×1、縦向きなら 1×len */
export function carSvg(index: number, len: number, h: boolean): string {
  const kind = kindOf(index, len);
  const inner = kind === 'bus' ? bus(len) : body(len, kind, colorOfCar(index, len));
  if (h) return `<svg viewBox="0 0 ${len} 1" width="100%" height="100%" overflow="visible" aria-hidden="true">${inner}</svg>`;
  return `<svg viewBox="0 0 1 ${len}" width="100%" height="100%" overflow="visible" aria-hidden="true"><g transform="translate(1 0) rotate(90)">${inner}</g></svg>`;
}
