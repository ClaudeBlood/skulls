// SPDX-License-Identifier: MIT OR Apache-2.0
// Basecamp installs an app only when its icon is a PNG of exactly 256 x 256.
import { inflateSync } from 'node:zlib';
import { encodePng } from './collection.mjs';

const SIDE = 256;
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/// {width, height, rgba} of a PNG, or null for one this doesn't read (interlaced or damaged).
export function decodePng(png) {
  try {
    const width = png.readUInt32BE(16), height = png.readUInt32BE(20), depth = png[24], color = png[25];
    const n = CHANNELS[color];
    if (!n || png[28] !== 0 || !width || !height || width > 4096 || height > 4096) return null;
    let palette, alpha; const data = [];
    for (let i = 8; i + 12 <= png.length;) {
      const len = png.readUInt32BE(i), type = png.toString('latin1', i + 4, i + 8), body = png.subarray(i + 8, i + 8 + len);
      if (type === 'PLTE') palette = body;
      if (type === 'tRNS') alpha = body;
      if (type === 'IDAT') data.push(body);
      i += 12 + len;
    }
    const line = Math.ceil(width * n * depth / 8), step = Math.max(1, n * depth / 8), size = (line + 1) * height;
    const raw = inflateSync(Buffer.concat(data), { maxOutputLength: size });
    if (raw.length !== size || (color === 3 && !palette)) return null;
    const rgba = Buffer.alloc(width * height * 4), max = depth < 8 ? (1 << depth) - 1 : 255;
    let before = Buffer.alloc(line);
    for (let y = 0; y < height; y++) {
      const filter = raw[y * (line + 1)], row = raw.subarray(y * (line + 1) + 1, (y + 1) * (line + 1));
      for (let x = 0; x < line; x++) {
        const a = x >= step ? row[x - step] : 0, b = before[x], c = x >= step ? before[x - step] : 0;
        const p = Math.abs(b - c), q = Math.abs(a - c), r = Math.abs(a + b - 2 * c);
        row[x] += [0, a, b, (a + b) >> 1, p <= q && p <= r ? a : q <= r ? b : c][filter];
      }
      before = row;
      const at = (k) => depth === 8 ? row[k] : depth === 16 ? row[k * 2] : (row[(k * depth) >> 3] >> (8 - depth - (k * depth) % 8)) & max;
      for (let x = 0; x < width; x++) {
        const o = (y * width + x) * 4, v = at(x * n);
        if (color === 3) { palette.copy(rgba, o, v * 3, v * 3 + 3); rgba[o + 3] = alpha && v < alpha.length ? alpha[v] : 255; continue; }
        const grey = n < 3, level = (k) => at(x * n + k) * (255 / max);
        for (let k = 0; k < 3; k++) rgba[o + k] = level(grey ? 0 : k);
        rgba[o + 3] = color === 4 ? level(1) : color === 6 ? level(3) : 255;
      }
    }
    return { width, height, rgba };
  } catch { return null; }
}

/// The picture as an app icon: whole, centred, 256 x 256. Small pixel art stays sharp. Null when it can't be read.
export function iconOf(png) {
  const from = decodePng(png);
  if (!from) return null;
  const scale = SIDE / Math.max(from.width, from.height);
  const w = Math.max(1, Math.round(from.width * scale)), h = Math.max(1, Math.round(from.height * scale));
  const left = (SIDE - w) >> 1, top = (SIDE - h) >> 1, out = Buffer.alloc(SIDE * SIDE * 4);
  // How much of each source pixel falls in each icon pixel.
  const shares = (to, size) => Array.from({ length: to }, (_, i) => {
    const a = i * size / to, b = (i + 1) * size / to, list = [];
    for (let k = Math.floor(a); k < Math.min(size, Math.ceil(b - 1e-9)); k++) list.push([k, Math.min(b, k + 1) - Math.max(a, k)]);
    return list;
  });
  const xs = shares(w, from.width), ys = shares(h, from.height);
  ys.forEach((rows, y) => xs.forEach((cols, x) => {
    let r = 0, g = 0, b = 0, a = 0, all = 0;
    for (const [sy, wy] of rows) for (const [sx, wx] of cols) {
      const o = (sy * from.width + sx) * 4, part = wx * wy, seen = part * from.rgba[o + 3];
      r += from.rgba[o] * seen; g += from.rgba[o + 1] * seen; b += from.rgba[o + 2] * seen; a += seen; all += part;
    }
    const o = ((y + top) * SIDE + x + left) * 4;
    if (a > 0) { out[o] = Math.round(r / a); out[o + 1] = Math.round(g / a); out[o + 2] = Math.round(b / a); out[o + 3] = Math.round(a / all); }
  }));
  return encodePng(SIDE, SIDE, out);
}
