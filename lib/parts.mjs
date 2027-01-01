// SPDX-License-Identifier: MIT OR Apache-2.0
// Generative collections: pictures put together from parts. parts/ has a folder for each trait and a
// picture for each value; traits.csv says which values each copy has. All of it goes on chain as one
// picture, a cover with the parts and the copies written inside (docs/PARTS.md).
import { deflateSync, inflateSync } from 'node:zlib';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, encodePng, imageInfo, pngChunk } from './collection.mjs';
import { decodePng } from './icon.mjs';
import { pieces } from '../template/qml/logic.mjs';

export const FORMAT = 'nft-parts/v1';
const KEY = 'nft-parts';
const order = (a, b) => a.localeCompare(b, 'en', { numeric: true });
const shown = (f) => !f.startsWith('.');

const cache = new Map();
function picture(path) {
  const at = statSync(path), old = cache.get(path), mark = `${at.mtimeMs} ${at.size}`;
  if (old && old.mark === mark) return old;
  const bytes = readFileSync(path), info = imageInfo(bytes);
  const now = { mark, bytes, art: info && info.type === 'png' ? decodePng(bytes) : null };
  cache.set(path, now);
  return now;
}

/// parts/<1 Background>/<Dusk>.png, bottom folder first. "Dusk#12.png" is twelve times as likely as
/// "Ink.png" when the copies are mixed; "None#40.png" stands for nothing there. "Ivory (No jaw).png"
/// is Ivory on a copy that also has No jaw.
export function readParts(dir) {
  const root = join(dir, 'parts'), problems = [];
  const layers = (existsSync(root) ? readdirSync(root, { withFileTypes: true }) : []).filter((f) => f.isDirectory() && shown(f.name)).map((f) => f.name).sort(order)
    .map((folder) => ({ folder, name: folder.replace(/^\d+[\s._-]+/, '').trim(), values: [], weights: [], none: 0, pictures: [] }));
  const raw = layers.map((l) => readdirSync(join(root, l.folder)).filter((f) => shown(f) && /\.png$/i.test(f)).sort(order).map((file) => {
    const [, name, weight] = /^(.*?)(?:#(\d{1,6}))?\.png$/i.exec(file);
    return { file, name: name.trim(), weight: weight === undefined ? null : Number(weight) };
  }));
  const names = new Set(raw.flat().map((f) => f.name));
  let side = null;
  layers.forEach((l, n) => {
    const look = (f) => { const m = /^(.+) \((.+)\)$/.exec(f.name); return m && names.has(m[1]) && names.has(m[2]) ? { value: m[1], when: m[2] } : { value: f.name, when: '' }; };
    for (const f of raw[n]) {
      const { value, when } = look(f), at = `parts/${l.folder}/${f.file}`;
      if (value === 'None') { l.none = f.weight ?? 1; continue; }
      const p = picture(join(root, l.folder, f.file));
      if (!p.art) { problems.push(`${at} isn't a PNG this can read (save it without interlacing).`); continue; }
      if (!side) side = { width: p.art.width, height: p.art.height, at };
      else if (p.art.width !== side.width || p.art.height !== side.height) problems.push(`${at} is ${p.art.width} × ${p.art.height}, and ${side.at} is ${side.width} × ${side.height}. Every part is a whole picture of the same size.`);
      let v = l.values.indexOf(value);
      if (v < 0) { v = l.values.push(value) - 1; l.weights.push(1); }
      if (!when && f.weight !== null) l.weights[v] = f.weight;
      if (l.pictures.some((x) => x.value === v && x.when === when)) problems.push(`${at}: this part is there twice.`);
      l.pictures.push({ value: v, when, file: at, bytes: p.bytes, art: p.art });
    }
    l.values.forEach((value, v) => { if (!l.pictures.some((x) => x.value === v && !x.when)) problems.push(`parts/${l.folder}: "${value}" needs a picture called ${value}.png too.`); });
    if (!l.values.length) problems.push(`parts/${l.folder} has no PNG pictures in it.`);
  });
  if (new Set(layers.map((l) => l.name)).size !== layers.length || layers.some((l) => !l.name)) problems.push('Every folder in parts/ needs its own name.');
  const files = layers.flatMap((l, n) => raw[n].map((f) => `parts/${l.folder}/${f.file}`));
  return { layers, files, problems, width: side ? side.width : 0, height: side ? side.height : 0 };
}

/// Deals out the traits: as many copies as asked, no two alike, by the weights. The same seed gives the same copies.
export function mix(parts, copies, seed, never = []) {
  let s = [...`${seed}`].reduce((h, c) => Math.imul(h ^ c.codePointAt(0), 0x01000193) >>> 0, 0x811c9dc5);
  const random = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const rows = [], seen = new Set();
  for (let tries = 0; rows.length < copies; tries++) {
    if (tries > copies * 200 + 10000) throw new Error(`Only ${rows.length} different copies came out of these parts. Add parts, or ask for fewer copies.`);
    const row = parts.layers.map((l) => {
      let at = random() * (l.none + l.weights.reduce((a, b) => a + b, 0));
      for (let v = 0; v < l.values.length; v++) { at -= l.weights[v]; if (at < 0) return l.values[v]; }
      return '';
    });
    const has = (rule) => { const [k, ...v] = rule.split(':'); const n = parts.layers.findIndex((l) => l.name === k.trim()); return n >= 0 && row[n] === v.join(':').trim(); };
    const key = JSON.stringify(row);
    if (seen.has(key) || never.some((pair) => pair.every(has))) continue;
    seen.add(key); rows.push(row);
  }
  return rows;
}

/// What goes on chain, as plain data. `rows` has a value's place in its layer, or -1 for nothing.
export const recipe = (collection, parts, rows, names) => ({
  format: FORMAT, collection, width: parts.width, height: parts.height,
  layers: parts.layers.map((l) => ({ name: l.name, values: l.values, pictures: l.pictures.map((p) => [p.value, p.when, p.bytes.toString('base64')]) })),
  rows, ...(names.some(Boolean) ? { names } : {}),
});

/// Draws copies of a recipe. Also checks a file read back from the chain.
export function drawer(r) {
  if (r.format !== FORMAT) throw new Error(`This is not ${FORMAT}.`);
  const art = r.layers.map((l) => l.pictures.map((p) => decodePng(Buffer.from(p[2], 'base64'))));
  const plan = pieces({ ...r, layers: r.layers.map((l, n) => ({ ...l, pictures: l.pictures.map((p, i) => [p[0], p[1], [n, i]]) })) });
  return (number) => {
    const out = Buffer.alloc(r.width * r.height * 4);
    for (const [n, i] of plan[number].pictures) {
      const from = art[n][i].rgba;
      for (let o = 0; o < out.length; o += 4) {
        const a = from[o + 3];
        if (a === 0) continue;
        if (a === 255 || out[o + 3] === 0) { from.copy(out, o, o, o + 4); continue; }
        const under = out[o + 3] * (255 - a) / 255, all = a + under;
        for (let k = 0; k < 3; k++) out[o + k] = Math.round((from[o + k] * a + out[o + k] * under) / all);
        out[o + 3] = Math.round(all);
      }
    }
    return out;
  };
}

/// The first copies side by side: what wallets show for the collection.
function cover(r, draw) {
  const across = r.rows.length >= 16 ? 4 : r.rows.length >= 4 ? 2 : 1, most = Math.max(r.width, r.height);
  const up = Math.max(1, Math.floor(128 / most)), down = Math.max(1, Math.ceil(most / 256));
  const w = Math.floor(r.width * up / down), h = Math.floor(r.height * up / down), W = w * across, out = Buffer.alloc(W * h * across * 4);
  for (let n = 0; n < across * across; n++) {
    const one = draw(n), left = (n % across) * w, top = Math.floor(n / across) * h;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = ((y + top) * W + x + left) * 4, sum = [0, 0, 0, 0];
      for (let j = 0; j < down; j++) for (let i = 0; i < down; i++) {
        const f = ((Math.floor(y / up) * down + j) * r.width + Math.floor(x / up) * down + i) * 4, a = one[f + 3];
        for (let k = 0; k < 3; k++) sum[k] += one[f + k] * a;
        sum[3] += a;
      }
      for (let k = 0; k < 3; k++) out[o + k] = sum[3] ? Math.round(sum[k] / sum[3]) : 0;
      out[o + 3] = Math.round(sum[3] / (down * down));
    }
  }
  return encodePng(W, h * across, out);
}

/// The one file of a generative collection.
export function pack(r, draw) {
  const png = cover(r, draw);
  const text = Buffer.concat([Buffer.from(`${KEY}\0\x01\0\0\0`, 'latin1'), deflateSync(Buffer.from(JSON.stringify(r)), { level: 9 })]);
  return Buffer.concat([png.subarray(0, 33), pngChunk('iTXt', text), png.subarray(33)]);
}
export function unpack(png) {
  const head = `${KEY}\0\x01\0\0\0`;
  for (let i = 8; i + 12 <= png.length;) {
    const len = png.readUInt32BE(i);
    if (png.toString('latin1', i + 4, i + 8) === 'iTXt' && png.toString('latin1', i + 8, i + 8 + head.length) === head) {
      if (crc32(png.subarray(i + 4, i + 8 + len)) !== png.readUInt32BE(i + 8 + len)) throw new Error('The file is damaged.');
      return JSON.parse(inflateSync(png.subarray(i + 8 + head.length, i + 8 + len), { maxOutputLength: 64 * 1024 * 1024 }).toString('utf8'));
    }
    i += 12 + len;
  }
  return null;
}
