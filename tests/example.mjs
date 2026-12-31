// SPDX-License-Identifier: MIT OR Apache-2.0
// A small collection to try things with: node tests/example.mjs <folder> [series|editions] [count]
// Twelve lanterns, drawn here pixel by pixel.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodePng, writeSettings } from '../lib/collection.mjs';

const GLASS = [['Amber', 0xf2a93b], ['Rose', 0xe26d7d], ['Jade', 0x58b88a], ['Ice', 0x8fc7e8]];
const NIGHT = [['Dusk', 0x3b3560], ['Pine', 0x1f3d38], ['Coal', 0x26262b]];
const FLAME = [['Low', 3], ['Tall', 6], ['Out', 0]];
export function lantern(n) {
  const glass = GLASS[n % 4], night = NIGHT[Math.floor(n / 4) % 3], flame = FLAME[(n * 7 + Math.floor(n / 3)) % 3], px = new Uint8Array(32 * 32 * 4);
  const set = (x, y, c, a = 1) => { const i = (y * 32 + x) * 4; for (let k = 0; k < 3; k++) px[i + k] = Math.round(((c >> (16 - 8 * k)) & 255) * a + px[i + k] * (1 - a)); px[i + 3] = 255; };
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    set(x, y, night[1]);
    if (flame[1]) set(x, y, glass[1], Math.max(0, 0.55 - Math.hypot(x - 15.5, y - 17) / 26));
  }
  for (let y = 9; y < 25; y++) for (let x = 10; x < 22; x++) set(x, y, glass[1], flame[1] ? 0.85 : 0.35);
  for (let x = 9; x < 23; x++) for (const y of [8, 9, 24, 25]) set(x, y, 0x15120f);
  for (let y = 9; y < 25; y++) for (const x of [9, 15, 16, 22]) if (x === 9 || x === 22 || y < 12) set(x, y, 0x15120f);
  for (let x = 12; x < 20; x++) set(x, 7, 0x15120f);
  for (const [x, y] of [[13, 6], [13, 5], [14, 4], [15, 3], [16, 3], [17, 4], [18, 5], [18, 6]]) set(x, y, 0x15120f);
  for (let y = 0; y < flame[1]; y++) for (let x = 14 + (y > flame[1] - 3 ? 1 : 0); x < 18 - (y > flame[1] - 3 ? 1 : 0); x++) set(x, 22 - y, y < 2 ? 0xfff3c4 : 0xffd75e);
  return { png: encodePng(32, 32, px), traits: [glass[0], night[0], flame[0]] };
}
export function example(dir, type = 'series', count = type === 'series' ? 12 : 1, extra = {}) {
  mkdirSync(join(dir, 'art'), { recursive: true });
  const rows = [['file', 'name', 'Glass', 'Night', 'Flame']];
  for (let n = 0; n < count; n++) {
    const l = lantern(n), file = `lantern-${n + 1}.png`;
    writeFileSync(join(dir, 'art', file), l.png);
    rows.push([file, '', ...l.traits]);
  }
  writeSettings(dir, { name: 'Lanterns', description: 'Small lights for dark rooms.', by: 'nft-launcher', app: 'lanterns_example', version: '1.0.0', type, copies: type === 'series' ? count : 25, visibility: 'public', ...extra }, rows);
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()) && process.argv[2]) example(process.argv[2], process.argv[3], Number(process.argv[4]) || undefined);
