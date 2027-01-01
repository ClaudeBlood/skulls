#!/usr/bin/env node
// SPDX-License-Identifier: MIT OR Apache-2.0
// node tests/run.mjs    No packages, no network, nothing sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as C from '../lib/collection.mjs';
import { decodePng, iconOf } from '../lib/icon.mjs';
import { deflateRawSync, deflateSync } from 'node:zlib';
import { hashes, pack, readTree, sha256, tar } from '../lib/lgx.mjs';
import * as L from '../template/qml/logic.mjs';
import { about, buildApp, formLink, readme, title } from '../launch.mjs';
import { nodesIn, shortInfo, unzip } from '../lib/storage.mjs';
import { handler } from '../setup/server.mjs';
import { example, lantern } from './example.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = [];
const folder = () => { const d = mkdtempSync(join(tmpdir(), 'nftl-')); tmp.push(d); return d; };
test.after(() => tmp.forEach((d) => rmSync(d, { recursive: true, force: true })));
const made = (type, count, extra) => { const d = folder(); example(d, type, count, extra); return d; };

test('a series and editions load', () => {
  const s = C.load(made('series'));
  assert.deepEqual(s.problems, []);
  assert.equal(s.settings.copies, 12);
  assert.deepEqual(s.items[0].traits, { Glass: 'Amber', Night: 'Dusk', Flame: 'Low' });
  assert.equal(s.items[4].name, 'Lanterns #5');
  const e = C.load(made('editions'));
  assert.deepEqual(e.problems, []);
  assert.equal(e.settings.copies, 25);
  assert.equal(e.items[0].name, 'Lanterns');
});
test('what can\'t be launched is refused in words', () => {
  const refuses = (extra, type, words) => assert.match(C.load(made(type || 'series', undefined, extra)).problems.join('\n'), words);
  refuses({ visibility: 'private' }, '', /later version/);
  refuses({ price: 5 }, '', /isn't possible yet/);
  refuses({ allowlist: ['x'] }, '', /isn't possible yet/);
  refuses({ name: '' }, '', /a name/);
  refuses({ name: 'x'.repeat(65) }, '', /a name/);
  refuses({ name: 'a\nb' }, '', /hidden character/);
  refuses({ app: 'Bad-Name' }, '', /app/);
  refuses({ app: 'class' }, '', /app/);
  refuses({ copies: 0 }, 'editions', /copies/);
  refuses({ copies: 11112 }, 'editions', /copies/);
  refuses({ copies: '5' }, 'editions', /copies/);
  refuses({ repo: 'https://evil.example/x/y' }, '', /GitHub/);
  const d = made('series');
  writeFileSync(join(d, 'art', 'lantern-3.png'), 'not a picture');
  assert.match(C.load(d).problems.join(), /lantern-3\.png isn't/);
  writeFileSync(join(d, 'traits.csv'), 'file,name\n../collection.json,x\nlantern-1.png,a\nlantern-1.png,b\n');
  const p = C.load(d).problems.join('\n');
  assert.match(p, /there is no picture/); assert.match(p, /listed twice/);
  assert.match(C.load(made('editions', 2)).problems.join(), /exactly one picture/);
});
test('traits.csv keeps commas, quotes and other scripts', () => {
  const rows = [['file', 'name', 'A'], ['a.png', 'x, "y"', 'été'], ['b.png', '', '']];
  assert.deepEqual(C.parseCsv(C.toCsv(rows)), rows);
  assert.deepEqual(C.parseCsv('\uFEFFfile,name\r\na.png,b\r\n'), [['file', 'name'], ['a.png', 'b']]);
  assert.throws(() => C.parseCsv('a,"b'));
});
test('traits are written inside the PNG, which stays a good PNG', () => {
  const png = lantern(3).png, info = { name: 'Été', traits: { Glass: 'Ice' } }, out = C.pngWithTraits(png, info);
  assert.deepEqual(C.traitsInPng(out), info);
  assert.equal(C.traitsInPng(png), null);
  assert.deepEqual(C.imageInfo(out), { type: 'png', width: 32, height: 32 });
  let at = 8; const kinds = [];
  while (at < out.length) { const n = out.readUInt32BE(at); assert.equal(C.crc32(out.subarray(at + 4, at + 8 + n)), out.readUInt32BE(at + 8 + n)); kinds.push(out.toString('latin1', at + 4, at + 8)); at += 12 + n; }
  assert.deepEqual(kinds, ['IHDR', 'iTXt', 'IDAT', 'IEND']);
});
test('a change after create is noticed', () => {
  const d = made('series'), before = C.frozen(C.load(d));
  assert.equal(C.frozen(C.load(d)), before);
  const rows = C.readRows(d); rows[1][2] = 'Other';
  C.writeSettings(d, C.readSettings(d), rows);
  assert.notEqual(C.frozen(C.load(d)), before);
  C.writeSettings(d, { ...C.readSettings(d), version: '1.0.1' }, (rows[1][2] = 'Amber', rows));
  assert.equal(C.frozen(C.load(d)), before);
});

test('the package hashes have not changed', () => {
  // Values this packer gave on the day it rebuilt a released package (Zombies 0.4.1) with every
  // hash and the manifest identical. They guard against a change; they are not Logos's own output.
  const v = JSON.parse(readFileSync(join(ROOT, 'tests', 'lgx-vector.json')));
  assert.deepEqual(hashes(Object.fromEntries(Object.entries(v.assets).map(([p, b]) => [p, Buffer.from(b)])), { 'darwin-arm64': { 'qml/a.qml': Buffer.from('a') }, 'linux-amd64': { 'qml/a.qml': Buffer.from('a') } }), v.hashes);
});
const app = (d) => buildApp(C.load(d), { config: '8BarYWtk4qp7bnenJspmy6vKbXTeNaf5PFpRuFQArvx8' });
test('the app: same bytes each time, both systems, every picture, its data', async () => {
  const d = made('series', 3, { description: 'Quotes " and \u2028 \\ stay.' }), a = app(d);
  assert.equal(sha256(a.bytes), sha256(app(d).bytes));
  assert.equal(a.manifest.hashes['variants/darwin-arm64'], a.manifest.hashes['variants/linux-amd64']);
  const dir = folder();
  writeFileSync(join(dir, 'a.lgx'), a.bytes);
  execFileSync('tar', ['xzf', 'a.lgx'], { cwd: dir });
  const tree = readTree(join(dir, 'variants', 'linux-amd64'));
  assert.equal(Object.keys(tree).filter((f) => f.startsWith('qml/art/')).length, 3);
  assert.equal(JSON.parse(tree['metadata.json']).name, 'lanterns_example');
  writeFileSync(join(dir, 'data.mjs'), tree['qml/data.mjs']);
  const data = await import(join(dir, 'data.mjs'));
  assert.equal(data.COLLECTION.description, 'Quotes " and \u2028 \\ stay.');
  assert.deepEqual(data.ITEMS[1].traits, [['Glass', 'Rose'], ['Night', 'Dusk'], ['Flame', 'Tall']]);
});
test('the icon is always a 256 x 256 PNG, whatever the art', () => {
  const size = (b) => { const i = C.imageInfo(b); return [i.type, i.width, i.height].join(); };
  for (const [w, h] of [[32, 32], [256, 256], [700, 300], [1, 9]]) assert.equal(size(iconOf(C.encodePng(w, h, Buffer.alloc(w * h * 4, 200)))), 'png,256,256');
  // Pixel art stays sharp and keeps its colours; a tall picture is centred on nothing.
  const two = decodePng(iconOf(C.encodePng(2, 1, Buffer.from([255, 0, 0, 255, 0, 0, 255, 255]))));
  const at = (x, y) => [...two.rgba.subarray((y * 256 + x) * 4, (y * 256 + x) * 4 + 4)].join();
  assert.equal(at(127, 128), '255,0,0,255'); assert.equal(at(128, 128), '0,0,255,255'); assert.equal(at(5, 5), '0,0,0,0');
  // A palette picture, four colours, two bits a pixel.
  const head = Buffer.from([0, 0, 0, 4, 0, 0, 0, 1, 2, 3, 0, 0, 0]);
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), C.pngChunk('IHDR', head), C.pngChunk('PLTE', Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])),
    C.pngChunk('tRNS', Buffer.from([255, 0])), C.pngChunk('IDAT', deflateSync(Buffer.from([0, 0b00011011]))), C.pngChunk('IEND', Buffer.alloc(0))]);
  assert.equal([...decodePng(png).rgba].join(), '1,2,3,255,4,5,6,0,7,8,9,255,10,11,12,255');
  assert.equal(iconOf(Buffer.from('not a picture, but long enough to look for a header in it')), null);
  const app = buildApp(C.load(made('series')), { config: 'x' });
  assert.equal(size(app.icon), 'png,256,256');
});
test('a long file name goes in the tar\'s prefix, or is refused', () => {
  assert.doesNotThrow(() => tar({ ['a'.repeat(90) + '/' + 'b'.repeat(90)]: Buffer.from('x') }));
  assert.throws(() => tar({ ['a'.repeat(200)]: Buffer.from('x') }));
});

test('the collection account is read as it is on chain', () => {
  const raw = [...Buffer.from(readFileSync(join(ROOT, 'tests', 'zombies-config.hex'), 'utf8').trim(), 'hex')];
  const got = L.decodeMint(raw);
  assert.equal(got.name, 'Zombies'); assert.equal(got.copies, 10000);
  assert.equal(got.uri, 'cid://zz3MgqSM4z6K4Zy4bhjTiBm2LRTYtN77KeSBaZQrayhEprfS29we1');
  assert.ok(got.minted >= 2555 && got.free && got.open);
  for (const n of [0, 1, 150, 199, 210]) assert.equal(L.decodeMint(raw.slice(0, n)), null);
  assert.equal(L.decodeMint([1, ...raw.slice(1)]), null);
});
test('every claim has words of its own that the mint program takes', () => {
  const words = (p) => p.toLowerCase().replace(/3d/g, 'threed').replace(/['’]/g, '').replace(/[^a-z]+/g, ' ').trim();
  const seen = new Set();
  for (let i = 0; i < 2000; i++) {
    const p = L.claimText('Été Nº 9 '.repeat(20), Math.random);
    assert.match(p, /^[\x20-\x7e]{1,120}$/); seen.add(words(p));
  }
  assert.equal(seen.size, 2000);
  assert.match(L.claimText('夜', Math.random), /^claim [a-z]{8} [a-z]{8}$/);
});
test('what Logos Pioneers answers becomes a state', () => {
  const st = (a, b, c) => L.mintAnswer(a, b, c).state;
  assert.deepEqual(L.mintAnswer({ ok: true, data: { state: 'landed', number: 7 } }), { state: 'landed', number: 7, message: 'It’s yours: number 7.' });
  assert.equal(st({ ok: true, data: '{"state":"working"}' }), 'working');
  assert.equal(st({ ok: false, data: { state: 'cancelled' } }), 'cancelled');
  assert.equal(st({ ok: false, data: { state: 'taken' } }), 'taken');
  assert.equal(st({ ok: false, error: 'unavailable' }), 'missing');
  assert.equal(st({ ok: false, error: 'timeout' }), 'working');
  assert.equal(st(false, null, 'cancelled'), 'cancelled');
  assert.equal(st(undefined), 'no');
});
test('the app\'s code runs in Basecamp\'s Qt 6.9', () => {
  const dir = join(ROOT, 'template', 'qml');
  for (const f of readdirSync(dir)) {
    const code = readFileSync(join(dir, f), 'utf8').replace(/\/\/.*$/gm, '').replace(/"(?:[^"\\\n]|\\.)*"/g, '""');
    for (const [rule, name] of [[/\?\./, '?.'], [/\?\?/, '??'], [/=>/, '=>'], [/\.\.\./, '...'], [/\basync\b|\bawait\b|\byield\b|\bBigInt\b|\b\d+n\b/, 'async, generators or BigInt'], [/\.sort\(/, 'sort'], [/\bdelete\b/, 'delete']]) assert.ok(!rule.test(code), `${f} uses ${name}`);
  }
});

test('the setup page only answers its own address and key', async () => {
  const d = made('series', 2), key = 'k'.repeat(36);
  const server = createServer(handler(d, join(ROOT, 'launch.mjs'), key));
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ask = (path, opt = {}) => fetch(base + path, { ...opt, headers: { 'x-key': key, ...opt.headers } });
  try {
    assert.equal((await fetch(base + '/state')).status, 403);
    assert.equal((await fetch(base + '/state?key=' + key, { method: 'PUT', body: '{}' })).status, 403);
    assert.equal((await fetch(`http://localhost:${server.address().port}/state?key=${key}`)).status, 403);
    assert.match(await (await fetch(base + '/?key=' + key)).text(), /Launch an NFT collection/);
    for (const bad of ['..%2Fcollection.json', '%2e%2e%2fx.png', '.x.png', 'x.svg']) assert.equal((await ask('/art/' + bad, { method: 'PUT', body: lantern(1).png })).status, 400);
    assert.equal((await ask('/art/x.png', { method: 'PUT', body: '<svg>' })).status, 400);
    const st = await (await ask('/art/new.png', { method: 'PUT', body: lantern(5).png })).json();
    assert.ok(st.files.includes('new.png'));
    assert.equal((await ask('/run/setup', { method: 'POST' })).status, 404);
    assert.match(await (await ask('/run/check', { method: 'POST' })).text(), /A series: 3 pictures[\s\S]*\[done\]/);
    writeFileSync(join(d, 'launched.json'), '{"frozen":"x"}');
    assert.equal((await ask('/art/new.png', { method: 'DELETE' })).status, 409);
  } finally { server.close(); }
});
test('a published collection gets a README of its own', () => {
  const text = readme(C.load(made('series')).settings, 'https://raw.githubusercontent.com/a/b/main/basecamp/logos-repo.json');
  assert.match(text, /^# Lanterns\n/); assert.match(text, /logos-repo\.json/); assert.match(text, /docs\/LAUNCHER\.md/);
  assert.match(readFileSync(join(ROOT, 'README.md'), 'utf8'), /^# /);
  assert.match(readme({ ...C.DEFAULTS, name: '<img src=x>', by: '[a](b)', copies: 1 }, 'x'), /^# \\<img src=x\\>/);
});
test('a sample says so, and what is on chain stays the same', () => {
  const s = { name: 'Lamps', description: 'Small lights.', by: 'me', type: 'editions', copies: 5 };
  assert.equal(title(s), 'Lamps');
  assert.equal(about(s), 'Small lights.');
  assert.equal(title({ ...s, sample: true }), 'Lamps (sample)');
  assert.match(about({ ...s, sample: true }), /^A sample collection.* Small lights\.$/);
  assert.match(readme({ ...s, sample: true }, 'x'), /^# Lamps \(sample\)\n\nA sample collection/);
  assert.equal(C.frozen({ settings: s, items: [] }), C.frozen({ settings: { ...s, sample: true }, items: [] }));
});
test('launch.mjs: nothing is sent without a yes, and problems stop it', () => {
  const go = (d, ...a) => spawnSync(process.execPath, [join(ROOT, 'launch.mjs'), ...a], { env: { ...process.env, NFT_LAUNCHER_DIR: d, NFT_LAUNCHER_HOME: join(d, 'home') }, encoding: 'utf8' });
  const d = made('series', 2);
  let r = go(d, 'create');
  assert.equal(r.status, 1); assert.match(r.stderr, /--yes/);
  assert.ok(!readdirSync(d).includes('launched.json') && !readdirSync(d).includes('home'));
  r = go(d, 'build'); assert.equal(r.status, 1); assert.match(r.stderr, /collection first/);
  writeFileSync(join(d, 'collection.json'), '{}'); r = go(d, 'check'); assert.equal(r.status, 1); assert.match(r.stderr, /Fix this first/);
  assert.equal(go(d, 'nonsense').status, 2);
});

test('the storage node: its zip is read, and only real addresses are used', () => {
  const body = Buffer.from('node '.repeat(50)), packed = deflateRawSync(body), name = Buffer.from('logos-storage');
  const local = Buffer.alloc(30), central = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(name.length, 26);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(packed.length, 20); central.writeUInt16LE(name.length, 28);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 10); end.writeUInt32LE(30 + name.length + packed.length, 16);
  const zip = Buffer.concat([local, name, packed, central, name, end]);
  assert.deepEqual(unzip(zip, 'logos-storage'), body);
  assert.throws(() => unzip(zip, 'other'), /no other/);
  assert.throws(() => unzip(Buffer.from('no'), 'x'), /zip/);
  const good = 'spr:' + 'Ab-_9'.repeat(20);
  assert.deepEqual(nodesIn([{ spr: good }, { spr: '--nat=x' }, { spr: good + ' --x' }, null, {}]), [good]);
  assert.deepEqual(nodesIn({ error: 1 }), []);
});
test('the Registry\'s tool gets a short answer about the node, and everything else as it is', async () => {
  const node = createServer(async (q, a) => {
    if (q.url.endsWith('/debug/info')) return a.end(JSON.stringify({ id: 'me', addrs: ['/ip4/1'], table: 'x'.repeat(400000) }));
    let n = 0; for await (const b of q) n += b.length;
    a.writeHead(q.method === 'POST' ? 200 : 404); a.end(`${q.method} ${q.url} ${n}`);
  });
  await new Promise((ok) => node.listen(0, '127.0.0.1', ok));
  try {
    const api = await shortInfo(`http://127.0.0.1:${node.address().port}/api/storage/v1`);
    assert.deepEqual(await (await fetch(`${api}/debug/info`)).json(), { id: 'me', addrs: ['/ip4/1'] });
    assert.equal(await (await fetch(`${api}/data`, { method: 'POST', body: Buffer.alloc(300000) })).text(), 'POST /api/storage/v1/data 300000');
    assert.equal((await fetch(`${api}/data/x?advertise=true`)).status, 404);
  } finally { node.closeAllConnections(); node.close(); }
});
test('the Registry form link carries the app, whatever is in its name', () => {
  const u = new URL(formLink({ name: 'Cats & Dogs #1', app: 'cats_dogs', version: '1.0.0', repo: 'https://github.com/me/cats-dogs' }));
  assert.equal(u.pathname, '/jefdiesel/lez-program-registry/issues/new');
  assert.equal(u.searchParams.get('title'), 'App: Cats & Dogs #1');
  assert.equal(u.searchParams.get('module'), 'cats_dogs');
  assert.equal(u.searchParams.get('release'), 'https://github.com/me/cats-dogs/releases/tag/v1.0.0');
});

test('publish puts only the collection on GitHub, never stray files', () => {
  const base = folder(), d = join(base, 'c'), git = (...a) => execFileSync('git', a, { cwd: d, encoding: 'utf8', env });
  const env = { ...process.env, PATH: `${join(base, 'bin')}:${process.env.PATH}`, GIT_CONFIG_GLOBAL: join(base, 'gitconfig'), NFT_LAUNCHER_DIR: d, NFT_LAUNCHER_HOME: join(base, 'home') };
  execFileSync('mkdir', ['-p', d, join(base, 'bin')]);
  execFileSync('git', ['init', '-q', '--bare', join(base, 'remote.git')]);
  writeFileSync(join(base, 'gitconfig'), `[user]\n name = t\n email = t@example.com\n[url "${join(base, 'remote.git')}"]\n insteadOf = https://github.com/tester/lanterns.git\n`);
  writeFileSync(join(base, 'bin', 'gh'), '#!/bin/sh\ncase "$1 $2" in "api user") echo tester;; "release view"|"repo view") exit 1;; esac\nexit 0\n', { mode: 0o755 });
  example(d, 'series', 3);
  writeFileSync(join(d, 'collection.json'), JSON.stringify({ ...C.readSettings(d), app: 'lanterns' }));
  git('init', '-q', '-b', 'main');
  writeFileSync(join(d, '.gitignore'), 'dist/\n');
  const c = C.load(d);
  writeFileSync(join(d, 'launched.json'), JSON.stringify({ frozen: C.frozen(c), config: 'Jurd7NmEWAmia8jBYkJeL9mE3yJNHgKDiawSmThRvra' }));
  for (const f of ['core.123', 'notes.txt', 'art/unused.psd']) writeFileSync(join(d, f), 'secret');
  const r = spawnSync(process.execPath, [join(ROOT, 'launch.mjs'), 'publish', '--yes'], { env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  // Basecamp shows nothing, without a word, when the index has another shape.
  const index = JSON.parse(readFileSync(join(d, 'basecamp', 'index.json'), 'utf8'));
  assert.equal(index.schemaVersion, 2); assert.equal(index.repositoryName, 'lanterns');
  assert.equal(index.packages[0].name, 'lanterns'); assert.match(index.packages[0].versions[0].sha256, /^[0-9a-f]{64}$/);
  const sent = execFileSync('git', ['-C', join(base, 'remote.git'), 'ls-tree', '-r', '--name-only', 'main'], { encoding: 'utf8' }).trim().split('\n');
  for (const f of ['core.123', 'notes.txt', 'art/unused.psd']) { assert.ok(!sent.includes(f), f); assert.match(r.stdout, new RegExp(f.replace('.', '\\.'))); }
  for (const f of ['collection.json', 'traits.csv', 'launched.json', 'metadata.json', 'basecamp/index.json', ...c.items.map((i) => `art/${i.file}`)]) assert.ok(sent.includes(f), `${f} is missing`);
});
