// SPDX-License-Identifier: MIT OR Apache-2.0
// Packs a Basecamp app (.lgx): a gzipped tar in the layout of Logos's own `lgx` tool, with the
// same Merkle hashes. An app made only of QML has the same files on every computer, so one run
// makes the package for Mac and Linux.
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const VARIANTS = ['darwin-arm64', 'linux-amd64'];
export const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const byBytes = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));

/// {"qml/Main.qml": Buffer, …} for every file under `dir`.
export function readTree(dir, prefix = '') {
  const out = {};
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.DS_Store') continue;
    const path = prefix + e.name;
    if (e.isDirectory()) Object.assign(out, readTree(join(dir, e.name), path + '/'));
    else if (e.isFile()) out[path] = readFileSync(join(dir, e.name));
  }
  return out;
}

const hashList = (entries) => sha256(Buffer.concat(entries.map(([path, hash]) =>
  Buffer.concat([Buffer.from(path), Buffer.from([0]), Buffer.from(hash + '\n')]))));
export const hashTree = (files) => hashList(Object.keys(files).sort(byBytes).map((p) => [p, sha256(files[p])]));

export function hashes(assets, variants) {
  const h = {};
  const names = Object.keys(variants).sort(byBytes);
  for (const v of names) h['variants/' + v] = hashTree(variants[v]);
  h.assets = hashTree(assets);
  h.variants = hashList(names.map((v) => [v, h['variants/' + v]]));
  h.root = hashList([['assets', h.assets], ['variants', h.variants]]);
  return h;
}

const sorted = (v) => Array.isArray(v) ? v.map(sorted)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort(byBytes).map((k) => [k, sorted(v[k])])) : v;

function tarHeader(path, size, dir) {
  const h = Buffer.alloc(512);
  let name = path, prefix = '';
  if (Buffer.byteLength(name) > 100) {
    const cut = path.lastIndexOf('/', 154);
    prefix = path.slice(0, cut); name = path.slice(cut + 1);
    if (cut < 0 || Buffer.byteLength(name) > 100 || Buffer.byteLength(prefix) > 155) throw new Error(`File name too long: ${path}`);
  }
  const octal = (n, len) => n.toString(8).padStart(len - 1, '0') + '\0';
  h.write(name, 0); h.write(octal(dir ? 0o755 : 0o644, 8), 100);
  h.write(octal(0, 8), 108); h.write(octal(0, 8), 116);
  h.write(octal(size, 12), 124); h.write(octal(0, 12), 136);
  h.write('        ', 148); h.write(dir ? '5' : '0', 156);
  h.write('ustar\0' + '00', 257); h.write(prefix, 345);
  let sum = 0;
  for (const b of h) sum += b;
  h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
  return h;
}

export function tar(files) {
  const entries = new Map();
  for (const path of Object.keys(files)) {
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++) entries.set(parts.slice(0, i).join('/') + '/', null);
    entries.set(path, files[path]);
  }
  const out = [];
  for (const path of [...entries.keys()].sort(byBytes)) {
    const data = entries.get(path);
    out.push(tarHeader(path, data ? data.length : 0, !data));
    if (data) out.push(data, Buffer.alloc((512 - data.length % 512) % 512));
  }
  return Buffer.concat([...out, Buffer.alloc(1024)]);
}

/// The package's bytes and manifest. `metadata` is the app's metadata.json, `files` its files.
export function pack(metadata, files, assets) {
  const variants = Object.fromEntries(VARIANTS.map((v) => [v, files]));
  const pick = {};
  for (const k of ['author', 'category', 'description', 'display_name', 'name', 'type', 'version', 'view']) pick[k] = metadata[k] || '';
  const manifest = sorted({
    ...pick, dependencies: metadata.dependencies || [], hashes: hashes(assets, variants), icon: 'assets/icon.png',
    main: {}, manifestVersion: '0.6.0', optional_dependencies: metadata.optional_dependencies || [],
  });
  const all = { 'manifest.json': Buffer.from(JSON.stringify(manifest, null, 2)) };
  for (const [p, b] of Object.entries(assets)) all['assets/' + p] = b;
  for (const v of VARIANTS) for (const [p, b] of Object.entries(files)) all[`variants/${v}/${p}`] = b;
  const gz = gzipSync(tar(all), { level: 9 });
  gz[9] = 255; // the same bytes on every system
  return { bytes: gz, manifest };
}
