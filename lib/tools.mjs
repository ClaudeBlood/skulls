// SPDX-License-Identifier: MIT OR Apache-2.0
// The programs that sign and send, and the wallet they use. Each download is pinned by SHA-256.
// Everything lives in ~/.nft-launcher, never in this folder, so a wallet can't be committed.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { sha256 } from './lgx.mjs';
import { HELPER as V6_HELPER } from './v6.mjs';

export const HOME = process.env.NFT_LAUNCHER_HOME || join(homedir(), '.nft-launcher');
export const SYSTEM = { 'darwin-arm64': 'darwin-arm64', 'linux-x64': 'linux-amd64' }[`${process.platform}-${process.arch}`];
// The wallet helper inside the released Logos Pioneers 0.10.4 package.
const V5_HELPER = {
  version: '0.10.4',
  url: 'https://github.com/jefdiesel/lp0001-nft-gate/releases/download/pioneers-0.10.4/logos_pioneers-0.10.4.lgx',
  sha256: '82e93800f5f30526742b7447ffa5ec401dd7912eb27f71bf65173aafa182629e',
  helper: {
    'darwin-arm64': 'ad9bcfbce92232f43a082209d1f7686382c37a35194ef5c9c02b01ae19df4803',
    'linux-amd64': 'e442fff6100238fd94df95366c16abb00a4329d5553d557907eafd5648996007',
  },
};
// lezreg's installer; it checks lezreg and RISC Zero's r0vm 3.1.0 itself.
const LEZREG = {
  url: 'https://github.com/jefdiesel/lez-program-registry/releases/download/v0.2.4/install.sh',
  sha256: '4a2e678a800269ba51abe25db4268d0c667a8e1bca192f60cdb96fec32064291', version: '0.2.4',
};
const lezregHome = join(HOME, 'tools', 'lezreg-' + LEZREG.version);
export const bin = join(lezregHome, 'bin');
let pin, helper;
/// Which wallet helper to run: generative collections need the one that knows mint v6.
export function helperFor(type) {
  pin = type === 'generative' && V6_HELPER ? V6_HELPER : V5_HELPER;
  helper = join(HOME, 'tools', 'helper-' + pin.version);
}
helperFor('');

export async function download(url, want, to) {
  let b;
  for (let i = 1; !b; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(600000) });
      if (!r.ok) throw new Error(`it answered ${r.status}`);
      b = Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (i === 3) throw new Error(`Couldn't download ${url}: ${e.cause && e.cause.code ? e.cause.code : e.message}`);
      await new Promise((ok) => setTimeout(ok, 5000 * i));
    }
  }
  if (sha256(b) !== want) throw new Error(`The download of ${url} isn't the expected file. Nothing was installed.`);
  writeFileSync(to, b);
}

/// Runs a program. {code, out, err}. `show` gets each line of its messages.
export function run(cmd, args, { env = {}, cwd, show, input } = {}) {
  return new Promise((done, fail) => {
    // Tools run in ~/.nft-launcher: a crashed one leaves its memory dump there, never in the folder that is published.
    mkdirSync(HOME, { recursive: true, mode: 0o700 });
    const p = spawn(cmd, args, { cwd: cwd || HOME, env: { ...process.env, ...env }, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    if (input !== undefined) p.stdin.end(input);
    p.stdout.on('data', (d) => { out += d; if (show) show(String(d)); });
    p.stderr.on('data', (d) => { err += d; if (show) show(String(d)); });
    p.on('error', (e) => fail(new Error(e.code === 'ENOENT' ? `${cmd} isn't installed.` : e.message)));
    p.on('close', (code) => done({ code, out, err }));
  });
}

export async function install(say) {
  if (!SYSTEM) throw new Error('Launching needs a Mac with Apple silicon or a Linux x86_64 computer.');
  mkdirSync(join(HOME, 'tools'), { recursive: true, mode: 0o700 });
  if (!existsSync(helper)) {
    say('Getting the wallet helper (15 MB)…');
    const tmp = join(HOME, 'tools', 'tmp-' + randomBytes(4).toString('hex'));
    mkdirSync(tmp);
    try {
      await download(pin.url, pin.sha256, join(tmp, 'p.tgz'));
      const path = `variants/${SYSTEM}/qml/bundled/pioneers`;
      const r = await run('tar', ['xzf', join(tmp, 'p.tgz'), '-C', tmp, path]);
      if (r.code !== 0 || sha256(readFileSync(join(tmp, path))) !== pin.helper[SYSTEM]) throw new Error('The wallet helper isn\'t the expected file. Nothing was installed.');
      chmodSync(join(tmp, path), 0o755);
      const works = await run(join(tmp, path), ['--version']);
      if (works.code !== 0) throw new Error(/GLIBC/.test(works.err) ? 'This Linux is too old for the Logos tools. They need Ubuntu 24.04, or another system with glibc 2.39 or newer.' : `The wallet helper doesn't run here: ${works.err.trim().split('\n')[0]}`);
      renameSync(join(tmp, path), helper);
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  }
  if (!['lezreg', 'r0vm'].every((f) => existsSync(join(bin, f)))) {
    say('Getting the prover and the Registry tool…');
    const script = join(HOME, 'tools', 'install-lezreg.sh');
    await download(LEZREG.url, LEZREG.sha256, script);
    const r = await run('sh', [script, '--version', LEZREG.version, '--with-r0vm'], { env: { LEZREG_HOME: lezregHome } });
    if (r.code !== 0 || !existsSync(join(bin, 'r0vm')) || !existsSync(join(bin, 'lezreg'))) throw new Error(`The tools couldn't be installed:\n${(r.out + r.err).trim().split('\n').slice(-6).join('\n')}`);
  }
}

// ── The launch wallet: one for each app, on this computer only ──────────────

/// `lane`: one of the extra wallets that store pictures side by side; 0 is the launch wallet.
export function wallet(app, lane = 0) {
  const dir = join(HOME, 'wallets', app, ...(lane ? [`lane-${lane}`] : [])), pw = join(dir, 'password');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!existsSync(pw)) writeFileSync(pw, randomBytes(24).toString('hex') + '\n', { mode: 0o600, flag: 'wx' });
  const env = {
    LEE_WALLET_HOME_DIR: join(dir, 'wallet'), LEE_WALLET_PASSWORD: readFileSync(pw, 'utf8').trim(), GATE_NETWORK: 'lez-testnet',
    RISC0_SERVER_PATH: join(bin, 'r0vm'), RISC0_PROVER: 'ipc', PATH: bin + delimiter + process.env.PATH,
  };
  return { dir, env, progress: join(HOME, 'wallets', app, 'progress'), log: join(dir, 'log.txt') };
}

/// One command of the wallet helper; its JSON answer.
export async function help(w, args) {
  const r = await run(helper, args[0] === 'mint' ? args : ['app', ...args], { env: w.env });
  appendFileSync(w.log, `${new Date().toISOString()} ${args[0]} ${args[1] || ''} -> ${r.code}\n${r.err}\n`, { mode: 0o600 });
  if (r.code !== 0) {
    const why = r.err.trim().split('\n').filter((l) => /\S/.test(l)).slice(-3).join('\n').replace(/^Error: /m, '');
    throw new Error(why || `The wallet helper stopped (${r.code}).`);
  }
  if (args[0] === 'mint') return r.out;
  return JSON.parse(r.out.trim().split('\n').pop());
}
/// Pays a wallet that was never used: only its first key can receive.
export async function payNew(w, from, firstKey, amount) {
  const r = await run(join(bin, 'lezreg'), ['--network', 'testnet', 'wallet', '--yes', 'auth-transfer', 'send', '--from', `Public/${from}`, '--to-initial-key', firstKey, '--amount', String(amount)], { env: w.env });
  appendFileSync(w.log, `${new Date().toISOString()} pay -> ${r.code}\n${r.code ? r.err : ''}\n`, { mode: 0o600 });
  if (r.code !== 0) throw new Error(r.err.trim().split('\n').pop() || 'The payment stopped.');
}
