// SPDX-License-Identifier: MIT OR Apache-2.0
// The Logos Storage node that holds a listing's file until the Registry's own node has a copy.
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { HOME, SYSTEM, download, run } from './tools.mjs';

const VERSION = '0.6.1';
const SHA256 = {
  'darwin-arm64': '9b55adbb78b0f5cfb0ac6948e3c3c2a1fa5b6d202e9481e92b61f9dd555953d7',
  'linux-amd64': 'a73f3d35e0e54254b648034542d09e9b3765039261356f700d97755e3a1f9b00',
};
// The nodes to join through. Their ids change, and Storage 0.6 has no list of its own: Logos's
// page is asked first, and the copy below (2026-12-31) is for when it doesn't answer.
const FLEET = 'https://fleets.logos.co/logos-test/storage-network.json';
const NODES = [
  'spr:CiUIAhIhA7UtihCBBJeqGrXgdakMwFq6zKED3cWgWjhlBqTfllcQEgIDARqNAQonACUIAhIhA7UtihCBBJeqGrXgdakMwFq6zKED3cWgWjhlBqTfllcQEOmAqtkGGgoKCASygIzOBh-GGlAKTgSygIzOBh-GgYDAAUEDtS2KEIEEl6oateB1qQzAWrrMoQPdxaBaOGUGpN-WVxD0ld-2JcU34pY8urc-Lce2JWwuxeJ_EDGlQQ1xHOdzVCpHMEUCIQDyq7sTO1_5dbfRLekd9aPRPzyfHFpGeCV4eryFd57IUgIgf2Bu5Y9mq_HvgQemY-qbPoLxGr1t6I5rpBJD60tani4',
  'spr:CiUIAhIhAwixRoHN4RLnR62fcWIRcpybD54gjg0vfxA7G-muSvtgEgIDARqNAQonACUIAhIhAwixRoHN4RLnR62fcWIRcpybD54gjg0vfxA7G-muSvtgENKFqtkGGgoKCASB1N0sBh-GGlAKTgSB1N0sBh-GgYDAAUEDCLFGgc3hEudHrZ9xYhFynJsPniCODS9_EDsb6a5K-2CbGl6bK3dR_T6C_7-HMDmViHYXpK5JYYkgIlnc9SH4cypHMEUCIQDlJdnwMdFW3UIcfLomVHvRGWBgs-pzzXD_WVpOSt_bNwIgYvh0foVmHPGyqGDrSFFkaOJHa0LOmLrl574JqMWCx1M',
  'spr:CiUIAhIhA7aM0sHSsXhCvRvl28m1WvcZ2KGQimKrgAh8iEMIPa2REgIDARqNAQonACUIAhIhA7aM0sHSsXhCvRvl28m1WvcZ2KGQimKrgAh8iEMIPa2REJeCqtkGGgoKCAQiRjzJBh-GGlAKTgQiRjzJBh-GgYDAAUEDtozSwdKxeEK9G-XbybVa9xnYoZCKYquACHyIQwg9rZGeRXjq33IIpAIH465YSZxtLVPyw1ef-fVSiyAuK3BERSpHMEUCIQCcg-G6r61wMbR2nZ58rh-QqDBi5LYXQISUN1HPJs93DAIgSw1qHTbYLkhMVFRx-Slk_mIEnwZtCRJkJRWOLNNVUoc',
  'spr:CiUIAhIhAoapQCLFC5jeoMjpAjh-wqVTnsLppe8O05uw1exCvOztEgIDARqNAQonACUIAhIhAoapQCLFC5jeoMjpAjh-wqVTnsLppe8O05uw1exCvOztEIKHqtkGGgoKCAQie7b-Bh-GGlAKTgQie7b-Bh-GgYDAAUEChqlAIsULmN6gyOkCOH7CpVOewuml7w7Tm7DV7EK87O0O0YXeKwVYG9pC_a8Ub06EPH1U-C9Nxl5uXZH34IDpdSpHMEUCIQCSRytmuJ0aOLjxA6Q4w9sYxdxGglb7QD64nINTzOuJpwIgamgITdKFgUwbmn8Er6XFIvBt9-HFVf8DnSC9Y8EkDYQ',
  'spr:CiUIAhIhA9teslW2Lpx3o4Rncwhw5mXDTGw8Q6eKgbKZB1rM6p4SEgIDARqNAQonACUIAhIhA9teslW2Lpx3o4Rncwhw5mXDTGw8Q6eKgbKZB1rM6p4SEKr_qdkGGgoKCAQvTKi6Bh-GGlAKTgQvTKi6Bh-GgYDAAUED216yVbYunHejhGdzCHDmZcNMbDxDp4qBspkHWszqnhIjWQPVRoBkghp98VVercVw4i6k16xTxbxFUEdgYf6WLipHMEUCIQCRGGn4TN3mpJcYT5alu9dSQk4Qy6Mh1ObBMyUwLZ14KAIgFyMncDZ7g5ZWfWVic2Yq4am_R9crbMX2_sFKAlUGtvs',
  'spr:CiUIAhIhAhBfO86F6lK4ptIezkvT9y1R4ZYHiEY-VkEr6kccm1mnEgIDARqNAQonACUIAhIhAhBfO86F6lK4ptIezkvT9y1R4ZYHiEY-VkEr6kccm1mnEO-DqtkGGgoKCAQvTLKkBh-GGlAKTgQvTLKkBh-GgYDAAUECEF87zoXqUrim0h7OS9P3LVHhlgeIRj5WQSvqRxybWaeBHMia231GLLZYwmlgEJimy5JVIoRkao-iMAOrcFYiHypHMEUCIQC9TmroOLjrycU6sDNolz2tUWwf85xBfJxv5vTy5Xdm9QIgPVhPGeQRugoaPGZr4ZCvBUfy12bXT7_Vw9b9eLJAIwM',
];
const PORTS = { api: 18790, listen: 18770 };
const STORAGE = `http://127.0.0.1:${PORTS.api}/api/storage/v1`;
const program = join(HOME, 'tools', `logos-storage-${VERSION}`);

/// One file of a zip, by name.
export function unzip(zip, name) {
  let p = zip.lastIndexOf(Buffer.from('504b0506', 'hex'));
  if (p < 0) throw new Error('This isn\'t a zip file.');
  const count = zip.readUInt16LE(p + 10);
  p = zip.readUInt32LE(p + 16);
  for (let i = 0; i < count; i++) {
    const size = zip.readUInt16LE(p + 28);
    if (zip.toString('utf8', p + 46, p + 46 + size) === name) {
      const at = zip.readUInt32LE(p + 42);
      const from = at + 30 + zip.readUInt16LE(at + 26) + zip.readUInt16LE(at + 28);
      const bytes = zip.subarray(from, from + zip.readUInt32LE(p + 20));
      return zip.readUInt16LE(p + 10) === 8 ? inflateRawSync(bytes) : Buffer.from(bytes);
    }
    p += 46 + size + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
  }
  throw new Error(`The zip has no ${name}.`);
}
/// The addresses in Logos's list, or none if it isn't a list of them.
export function nodesIn(list) {
  const found = Array.isArray(list) ? list.map((n) => n && n.spr).filter((s) => typeof s === 'string' && /^spr:[\w-]{40,2000}$/.test(s)) : [];
  return found.slice(0, 20);
}
async function nodes() {
  try {
    const found = nodesIn(await (await fetch(FLEET, { signal: AbortSignal.timeout(15000) })).json());
    if (found.length) return found;
  } catch { /* the copy below does */ }
  return NODES;
}
async function get(say) {
  if (existsSync(program)) return;
  say('Getting the Logos Storage node…');
  mkdirSync(join(HOME, 'tools'), { recursive: true, mode: 0o700 });
  const name = `logos-storage-${SYSTEM}-v${VERSION}`, tmp = `${program}.${process.pid}`;
  try {
    await download(`https://github.com/logos-storage/logos-storage-nim/releases/download/v${VERSION}/${name}.zip`, SHA256[SYSTEM], tmp);
    writeFileSync(tmp, unzip(readFileSync(tmp), name));
    chmodSync(tmp, 0o755);
    if ((await run(tmp, ['--version'])).code === 0) renameSync(tmp, program);
  } finally { rmSync(tmp, { force: true }); }
}
/// How many addresses the node has for others to fetch from, or -1 if it isn't running.
async function reachable() {
  try { return (await (await fetch(`${STORAGE}/debug/info`, { signal: AbortSignal.timeout(5000) })).json()).addrs.length; } catch { return -1; }
}
/// The node's API for lezreg 0.2.3, which refuses a /debug/info over 256 KB: a 0.6 node lists
/// every peer there and passes that. This answers with the two parts lezreg reads, and hands on the rest.
export async function shortInfo(api) {
  const server = createServer((q, a) => {
    const up = request(new URL(api).origin + q.url, { method: q.method, headers: q.headers }, async (r) => {
      if (!q.url.endsWith('/debug/info') || r.statusCode !== 200) { a.writeHead(r.statusCode, r.headers); r.pipe(a); return; }
      try {
        const parts = [];
        for await (const b of r) parts.push(b);
        const { id, addrs } = JSON.parse(Buffer.concat(parts));
        a.writeHead(200, { 'content-type': 'application/json' }); a.end(JSON.stringify({ id, addrs }));
      } catch { a.writeHead(502).end(); }
    });
    up.on('error', () => { if (a.headersSent) a.destroy(); else a.writeHead(502).end(); });
    q.pipe(up);
  });
  await new Promise((ok, no) => { server.on('error', no); server.listen(0, '127.0.0.1', ok); });
  server.unref(); // It ends with the launcher.
  return `http://127.0.0.1:${server.address().port}${new URL(api).pathname}`;
}
export const storageApi = () => shortInfo(STORAGE);
/// Starts a storage node others can reach. Says why not when it can't.
export async function storage(say) {
  if (await reachable() > 0) return '';
  try { await get(say); } catch (e) { return `the Logos Storage node couldn't be installed (${e.message})`; }
  if (!existsSync(program)) return 'this computer can\'t run the Logos Storage node';
  say('Starting a Logos Storage node, so others can read your listing. This can take 3 minutes…');
  let mine;
  if (await reachable() < 0) {
    const data = join(HOME, 'storage-0.6');
    mkdirSync(data, { recursive: true, mode: 0o700 });
    const log = openSync(join(data, 'node.log'), 'a', 0o600);
    mine = spawn(program, [...(await nodes()).map((s) => `--bootstrap-node=${s}`), `--data-dir=${data}`, `--api-port=${PORTS.api}`, `--listen-port=${PORTS.listen}`, '--block-ttl=315360000'],
      { cwd: HOME, detached: true, stdio: ['ignore', log, log] });
    mine.on('error', () => {});
    mine.unref();
    writeFileSync(join(data, 'node.pid'), String(mine.pid || ''));
  }
  for (let i = 0; i < 36; i++) {
    await new Promise((ok) => setTimeout(ok, 5000));
    if (await reachable() > 0) return '';
    if (mine && (mine.exitCode !== null || mine.signalCode !== null)) return 'the Logos Storage node didn\'t start';
  }
  if (mine) mine.kill(); // Only the one started just now.
  return 'the Logos Storage node couldn\'t join its network';
}
