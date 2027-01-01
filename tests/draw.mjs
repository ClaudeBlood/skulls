// SPDX-License-Identifier: MIT OR Apache-2.0
// The draw of docs/PARTS.md, to check the page against the mint program's own test vectors.
import { createHash } from 'node:crypto';

const sha = (...b) => { const h = createHash('sha256'); b.forEach((x) => h.update(x)); return h.digest(); };
export const roundOf = (t) => Math.ceil((t + 30000 - 1692803367000) / 3000) + 1;
export const randomness = (signature) => sha(signature);

/// The rows of claims 1, 2, 3…; `claims` has {hash, randomness} of each one's block and round.
export function deal(config, copies, claims) {
  const pool = Array.from({ length: copies }, (_, i) => i);
  return claims.map((c, k) => {
    const n = Buffer.alloc(8), left = copies - k, limit = Math.floor(2 ** 32 / left) * left;
    n.writeBigUInt64LE(BigInt(k + 1));
    let seed = sha('lez-draw/v1', config, n, c.hash, c.randomness), at = 0;
    while (seed.readUInt32LE(at) >= limit) { at += 4; if (at === 32) { seed = sha(seed); at = 0; } }
    const i = seed.readUInt32LE(at) % left, row = pool[i];
    pool[i] = pool[left - 1]; pool.pop();
    return row;
  });
}
