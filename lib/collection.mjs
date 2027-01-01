// SPDX-License-Identifier: MIT OR Apache-2.0
// The collection as its maker wrote it: collection.json, traits.csv and art/. Everything is
// checked here, before anything is sent or built.
import { deflateSync } from 'node:zlib';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from './lgx.mjs';

export const LIMITS = {
  // A list of pictures is a file of at most 128 KB, about 64 bytes a picture.
  items: 2000, pioneersItems: 1000, copies: 11111, side: 2048, seriesBytes: 256 * 1024, editionBytes: 1024 * 1024,
  totalBytes: 60 * 1024 * 1024, name: 64, description: 280, traits: 20, traitText: 48,
};
export const DEFAULTS = {
  name: '', description: '', by: '', app: '', version: '1.0.0', type: 'series', copies: 100, visibility: 'public',
};
const CPP = new Set(('auto bool break case catch char class concept const continue default delete do double else enum '
  + 'explicit export extern false float for friend goto if inline int long mutable namespace new noexcept not nullptr '
  + 'operator or private protected public register requires return short signed sizeof static struct switch template '
  + 'this throw true try typedef typeid typename union unsigned using virtual void volatile while xor').split(' '));

// ── traits.csv ──────────────────────────────────────────────────────────────

export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false, any = false;
  const t = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) {
      if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"' && cell === '') { quoted = true; any = true; }
    else if (c === ',') { row.push(cell); cell = ''; any = true; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      if (any || cell !== '') { row.push(cell); rows.push(row); }
      row = []; cell = ''; any = false;
    } else { cell += c; any = true; }
  }
  if (quoted) throw new Error('traits.csv: a quote (") is never closed.');
  if (any || cell !== '') { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim()));
}
export const toCsv = (rows) => rows.map((r) => r.map((c) => /[",\r\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c).join(',')).join('\n') + '\n';

// ── Pictures ────────────────────────────────────────────────────────────────

/// {type, width, height}, or null when the bytes are no picture we take.
export function imageInfo(b) {
  if (b.length > 32 && b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) && b.toString('latin1', 12, 16) === 'IHDR') {
    return { type: 'png', width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  }
  if (b.length > 10 && /^GIF8[79]a/.test(b.toString('latin1', 0, 6))) return { type: 'gif', width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  if (b.length > 30 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const kind = b.toString('latin1', 12, 16);
    if (kind === 'VP8X') return { type: 'webp', width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
    if (kind === 'VP8 ') return { type: 'webp', width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') { const n = b.readUInt32LE(21); return { type: 'webp', width: 1 + (n & 0x3fff), height: 1 + ((n >>> 14) & 0x3fff) }; }
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { type: 'jpg', width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  return null;
}

let crcTable;
export function crc32(b) {
  if (!crcTable) crcTable = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
export function pngChunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), 8 + data.length);
  return out;
}
export const TRAITS_KEY = 'nft-traits';
/// The PNG with its name and traits written inside it, so they are stored on chain with the picture.
export function pngWithTraits(png, info) {
  const text = Buffer.concat([Buffer.from(TRAITS_KEY + '\0\0\0\0\0', 'latin1'), Buffer.from(JSON.stringify(info))]);
  return Buffer.concat([png.subarray(0, 33), pngChunk('iTXt', text), png.subarray(33)]);
}
export function traitsInPng(png) {
  for (let i = 8; i + 12 <= png.length;) {
    const len = png.readUInt32BE(i), head = TRAITS_KEY + '\0\0\0\0\0';
    if (png.toString('latin1', i + 4, i + 8) === 'iTXt' && png.toString('latin1', i + 8, i + 8 + head.length) === head) {
      return JSON.parse(png.toString('utf8', i + 8 + head.length, i + 8 + len));
    }
    i += 12 + len;
  }
  return null;
}
/// A plain RGBA PNG (used for the example art).
export function encodePng(width, height, rgba) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', head), pngChunk('IDAT', deflateSync(raw, { level: 9 })), pngChunk('IEND', Buffer.alloc(0))]);
}

// ── Reading and checking ────────────────────────────────────────────────────

export const PICTURE = /\.(png|jpe?g|gif|webp)$/i;
export const artFiles = (dir) => existsSync(join(dir, 'art'))
  ? readdirSync(join(dir, 'art')).filter((f) => PICTURE.test(f) && !f.startsWith('.') && f !== 'icon.png')
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true })) : [];

export function readSettings(dir) {
  let raw;
  try { raw = JSON.parse(readFileSync(join(dir, 'collection.json'), 'utf8')); }
  catch (e) { throw new Error(`collection.json can't be read: ${e.message}`); }
  return { ...DEFAULTS, ...raw };
}
export function readRows(dir) {
  const path = join(dir, 'traits.csv');
  const rows = existsSync(path) ? parseCsv(readFileSync(path, 'utf8')) : [];
  return rows.length ? rows : [['file', 'name']];
}
export function writeSettings(dir, settings, rows) {
  writeFileSync(join(dir, 'collection.json'), JSON.stringify(settings, null, 2) + '\n');
  writeFileSync(join(dir, 'traits.csv'), toCsv(rows));
}

const CONTROL = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/;
const bytes = (s) => Buffer.byteLength(s, 'utf8');

/// {settings, items, icon, problems, notes}. Nothing goes on while `problems` isn't empty.
export function load(dir) {
  const problems = [], notes = [];
  const bad = (m) => problems.push(m);
  const s = readSettings(dir);
  for (const k of ['name', 'description', 'by', 'app', 'version', 'type', 'visibility', 'lns', 'repo']) {
    if (s[k] === undefined) continue;
    if (typeof s[k] !== 'string') { bad(`"${k}" must be text.`); s[k] = ''; }
    s[k] = s[k].trim();
    if (CONTROL.test(s[k])) bad(`"${k}" has a line break or a hidden character in it.`);
  }
  if (s.name === '' || bytes(s.name) > LIMITS.name) bad(`Give the collection a name (1 to ${LIMITS.name} bytes).`);
  if (bytes(s.description) > LIMITS.description) bad(`The description is longer than ${LIMITS.description} bytes.`);
  if (!/^[a-z][a-z0-9_]{2,27}$/.test(s.app) || CPP.has(s.app)) bad('"app" is the app\'s own id: 3 to 28 small letters, digits or _, starting with a letter (like night_garden).');
  if (s.by === '' || bytes(s.by) > 64) bad('"by" says who made it (1 to 64 bytes).');
  if (!/^\d+\.\d+\.\d+$/.test(s.version)) bad('"version" looks like 1.0.0.');
  if (s.lns && !/^[a-z0-9](?:[a-z0-9]|-(?!-)){0,30}[a-z0-9]$|^[a-z0-9]$/.test(s.lns)) bad('"lns" is a Logos name you hold, like alice.');
  if (s.repo && !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(s.repo)) bad('"repo" is a GitHub address like https://github.com/you/your-collection.');
  if (s.type !== 'series' && s.type !== 'editions') bad('"type" is "series" (each copy has its own picture) or "editions" (every copy has the same picture).');
  if (s.sample !== undefined && typeof s.sample !== 'boolean') bad('"sample" is true or false.');
  if (s.visibility === 'private') bad('Private collections come in a later version. Set "visibility" to "public" for now.');
  else if (s.visibility !== 'public') bad('"visibility" is "public". Private comes in a later version.');
  for (const k of ['price', 'allowlist', 'limit']) if (s[k]) bad(`"${k}" isn't possible yet: every collection is free and open to anyone. Remove it.`);

  const series = s.type !== 'editions';
  const rows = readRows(dir);
  const head = rows[0];
  if (head[0] !== 'file' || head[1] !== 'name') bad('traits.csv starts with the columns file,name and then one column for each trait.');
  const kinds = head.slice(2);
  if (kinds.length > LIMITS.traits) bad(`At most ${LIMITS.traits} traits.`);
  if (kinds.some((k) => k === '') || new Set(kinds).size !== kinds.length) bad('Every trait column in traits.csv needs its own name.');
  const files = artFiles(dir);
  const listed = new Set();
  const items = [];
  let total = 0;
  const add = (file, name, values, where) => {
    if (listed.has(file)) return bad(`${where}: ${file} is listed twice.`);
    listed.add(file);
    if (!files.includes(file)) return bad(`${where}: there is no picture art/${file}.`);
    const data = readFileSync(join(dir, 'art', file));
    const info = imageInfo(data);
    const most = series ? LIMITS.seriesBytes : LIMITS.editionBytes;
    if (!info) return bad(`art/${file} isn't a PNG, JPEG, GIF or WebP picture.`);
    if (info.width < 1 || info.height < 1 || info.width > LIMITS.side || info.height > LIMITS.side) return bad(`art/${file} is ${info.width} × ${info.height}. The most is ${LIMITS.side} pixels a side.`);
    const traits = {};
    kinds.forEach((k, i) => { if (values[i]) traits[k] = values[i]; });
    for (const text of [name, ...Object.keys(traits), ...Object.values(traits)]) {
      if (CONTROL.test(text) || [...text].length > LIMITS.traitText) bad(`${where}: "${text.slice(0, 30)}…" is too long (${LIMITS.traitText} letters at most) or has a hidden character in it.`);
    }
    const number = items.length + 1;
    const shown = name || (series ? `${s.name} #${number}` : s.name);
    const own = traitsInPngSafe(data, info);
    if (own) return bad(`art/${file} already carries traits from another launch. Use the original picture.`);
    const stored = info.type === 'png' ? pngWithTraits(data, { collection: s.name, name: shown, ...(series ? { number } : {}), traits }) : data;
    if (stored.length > most) return bad(`art/${file} is ${Math.ceil(stored.length / 1024)} KB. The most is ${most / 1024} KB.`);
    total += stored.length;
    items.push({ number, file, name: shown, traits, type: info.type, width: info.width, height: info.height, bytes: stored, sha256: sha256(stored) });
  };
  rows.slice(1).forEach((r, i) => {
    if (r.length > head.length) bad(`traits.csv line ${i + 2} has more cells than the first line.`);
    add(r[0], r[1] || '', r.slice(2), `traits.csv line ${i + 2}`);
  });
  const rest = files.filter((f) => !listed.has(f));
  if (series) {
    rest.forEach((f) => add(f, '', [], `art/${f}`));
    if (rest.length && rows.length > 1) notes.push(`${rest.length} picture(s) aren't in traits.csv. They come last, without traits.`);
    if (items.length > LIMITS.items) bad(`A series has at most ${LIMITS.items} pictures. This one has ${items.length}.`);
    else if (items.length > LIMITS.pioneersItems) notes.push(`Logos Pioneers 0.11.0 shows no picture beside a claimed copy when a series has more than ${LIMITS.pioneersItems}. Claiming works, and your own app shows every picture.`);
    if (files.length === 0) bad('Put at least one picture in art/.');
    s.copies = items.length;
  } else {
    if (rows.length === 1 && files.length) add(files[0], '', [], `art/${files[0]}`);
    if (files.length !== 1) bad(`Editions use exactly one picture in art/. There ${files.length === 1 ? 'is' : 'are'} ${files.length}.`);
    if (!Number.isInteger(s.copies) || s.copies < 1 || s.copies > LIMITS.copies) bad(`"copies" is a whole number from 1 to ${LIMITS.copies}.`);
  }
  if (total > LIMITS.totalBytes) bad(`The pictures are ${Math.ceil(total / 1048576)} MB together. The most is ${LIMITS.totalBytes / 1048576} MB.`);
  if (items.some((i) => i.type !== 'png') && kinds.length) notes.push('Traits are written inside PNG pictures, so they are on chain too. For other kinds of picture they are only in the app.');

  let icon = null;
  if (existsSync(join(dir, 'art', 'icon.png'))) {
    icon = readFileSync(join(dir, 'art', 'icon.png'));
    const info = imageInfo(icon);
    if (!info || info.type !== 'png' || icon.length > 512 * 1024) { bad('art/icon.png must be a PNG of at most 512 KB.'); icon = null; }
  } else {
    const first = items.find((i) => i.type === 'png');
    icon = first ? first.bytes : null;
  }
  return { settings: s, items, icon, total, problems, notes, kinds };
}
function traitsInPngSafe(data, info) { try { return info.type === 'png' ? traitsInPng(data) : null; } catch { return null; } }

/// What can't change any more once the collection is on chain.
export const frozen = (c) => sha256(JSON.stringify([c.settings.name, c.settings.description, c.settings.type, c.settings.copies, c.items.map((i) => i.sha256)]));
