// SPDX-License-Identifier: MIT OR Apache-2.0
// Reads from the Logos LEZ testnet. Nothing here signs or sends.
import { decodeMint, viewBytes } from '../template/qml/logic.mjs';
import * as V6 from './v6.mjs';

export const NET = {
  rpc: 'https://testnet.lez.logos.co',
  mint: 'A87cJcWrp5w4t5ttMogoz6b43TKdTnFGgcBfnAeUAjj2',   // mint v5, immutable: series and editions
  nft: 'DCRRy1brERFcJyHeUXHi84MLrwBB2gxM53kuT9Wxmw6w',    // Logos's reference NFT program
  native: '11111111111111111111111111111111',
  faucet: 'https://lez.itsremi.app/faucet/launch',         // pays by the size of the art, once for each account
  faucet2: 'https://lez.nameswallet.app/official',         // 30,000,000, once for each account
};

export async function rpc(method, params, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(NET.rpc, {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      const v = await r.json();
      if (v.error) throw new Error(v.error.message || 'the network refused the read');
      return v.result;
    } catch (e) {
      if (i >= tries) throw new Error(`The Logos testnet can't be read right now (${e.message}). Try again in a minute.`);
      await new Promise((ok) => setTimeout(ok, 1500 * i));
    }
  }
}
const state = async (account, program) => viewBytes(await rpc('getAccountView', [{ account_id: account, program_account_id: program }]), program);

export async function balance(account) {
  const b = await state(account, NET.native);
  return b && b.length >= 16 ? Buffer.from(b.slice(0, 16)).reduceRight((n, x) => n * 256n + BigInt(x), 0n) : 0n;
}
/// The mint program a kind of collection is made with. Generative ones need v6, which draws the rows.
export const mintOf = (type) => type === 'generative'
  ? { id: V6.PROGRAM, init: V6.INIT, more: V6.INIT_MORE, ready: Boolean(V6.PROGRAM && V6.HELPER) }
  : { id: NET.mint, init: 'collection-init', more: [], ready: true };
/// {name, uri, copies, minted} of a collection, or null when the account is empty.
export async function collection(config, type) {
  const b = await state(config, mintOf(type).id);
  return b && b.length ? decodeMint(b) : null;
}
