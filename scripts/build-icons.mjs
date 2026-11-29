// アプリアイコン: 地の上に 4×4 の駐車場とバス。  node --experimental-strip-types scripts/build-icons.mjs
import { createRequire } from 'node:module';
import { carSvg } from '../src/ui/art.ts';
const sharp = createRequire(import.meta.url)('sharp');

// [行, 列, 長さ, 横向き], 車の番号（色）
const HERO = [
  [[1, 1, 2, 1], 0],
  [[0, 0, 2, 1], 4],
  [[2, 0, 2, 1], 1],
  [[3, 0, 2, 1], 6],
  [[0, 3, 3, 0], 2],
  [[2, 2, 2, 0], 5],
];
const svg = (size) => {
  let bg = '';
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) bg += `<rect x="${c + 0.04}" y="${r + 0.04}" width="0.92" height="0.92" rx="0.16" fill="${(r + c) & 1 ? '#e9e5de' : '#f4f1ea'}"/>`;
  const cars = HERO.map(([[r, c, len, h], idx]) => `<g transform="translate(${c} ${r})">${carSvg(idx, len, h === 1).replace(/^<svg[^>]*>/, '<g>').replace(/<\/svg>$/, '</g>')}</g>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100"><rect width="100" height="100" fill="#f6f5ef"/>` +
    `<g transform="translate(12 12) scale(19)"><rect x="-0.2" y="-0.2" width="4.4" height="4.4" rx="0.34" fill="#b0a398"/>${bg}${cars}</g></svg>`;
};
for (const [size, name] of [[192, 'icon-192.png'], [512, 'icon-512.png'], [180, 'apple-touch-icon.png'], [64, 'favicon.png']]) {
  await sharp(Buffer.from(svg(size))).png({ compressionLevel: 9 }).toFile(`public/${name}`);
}
console.log('icons done');
