// SPDX-License-Identifier: MIT OR Apache-2.0
// What a generative collection needs: mint program v6, which draws its pieces, and the wallet helper
// that knows it. Without either, "create" refuses a generative collection before anything is sent or paid.

/// Mint program v6 on the testnet.
export const PROGRAM = 'Go15JrG42mH6MdKfA82b27XD7sAdCRHF8GzbsKAoa6oL';
/// The Logos Pioneers package that has the helper, pinned as in tools.mjs.
export const HELPER = {
  version: '0.12.0',
  url: 'https://github.com/jefdiesel/lp0001-nft-gate/releases/download/pioneers-0.12.0/logos_pioneers-0.12.0.lgx',
  sha256: 'da2d1b110ff7b3393dd8a620cfa16c342e76ca3f84ef4cf549db41e879e4286b',
  helper: {
    'darwin-arm64': '5e357b816865dbb187c7fbf9f6d6656519cbd2ac5732fb548ffcf8de1733cfcf',
    'linux-amd64': '3b3f7cf55dc4ada3e3564ca4f703c3d50a5334f21038edbe0b1bb2b98c34b43e',
  },
};
/// The helper's command for a new collection, and the words it needs beyond those for v5.
export const INIT = 'collection-init';
export const INIT_MORE = ['--random'];
