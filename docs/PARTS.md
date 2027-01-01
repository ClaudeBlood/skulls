# nft-parts/v1

A generative collection is one file: a PNG with the parts, the table of copies and how they fit together inside it. The collection's `uri` on chain points at that file. Any wallet can show the PNG, which is a cover with the first copies side by side. A wallet that reads this page can draw every copy.

## Where it is

The PNG has one `iTXt` chunk, right after `IHDR`, with keyword `nft-parts`. Its data is:

| Bytes | What |
|---|---|
| `nft-parts` and a zero byte | keyword |
| `1` | compressed |
| `0` | zlib |
| two zero bytes | no language, no translated keyword |
| the rest | UTF-8 JSON, zlib-compressed |

Check the chunk's CRC, and set a limit on the unpacked size (the launcher takes 64 MB at most). Names and traits are the maker's text: show them as plain text.

## The JSON

```json
{
  "format": "nft-parts/v1",
  "collection": "Skulls",
  "width": 24, "height": 24,
  "layers": [
    { "name": "Bone", "values": ["Ivory", "Gold"],
      "pictures": [[0, "", "<base64 PNG>"], [0, "No jaw", "<base64 PNG>"], [1, "", "<base64 PNG>"]] },
    { "name": "Jaw", "values": ["Square", "No jaw"], "pictures": [[0, "", "…"], [1, "", "…"]] }
  ],
  "rows": [[0, 1], [1, -1]],
  "names": ["", "Goldie"]
}
```

- `layers` go from the bottom up. A layer is a trait: `name` is the trait, `values` what it can be.
- `pictures` are `[value, when, png]`. `value` is a place in `values`. `when` is `""`, or a value of another layer. Each value has one picture with `when` `""`. Each PNG is `width` by `height`.
- `rows` is the table: one row for each copy, with one number for each layer, a place in its `values` or `-1` for nothing.
- `names` may be missing. Row r is called `names[r]`, or `<collection> #<r + 1>` when that is missing or empty.

Rows count from 0.

## Drawing a row

For each layer from the bottom up:

1. `-1`: draw nothing, and the copy doesn't have that trait.
2. Otherwise look for a picture of that value whose `when` is the value the row has in another layer. With more than one, go through the row's other traits from the bottom up for each picture, in the order of `pictures`, and take the first that fits.
3. Without one, take the picture whose `when` is `""`.

Lay it over what is there, in plain sRGB numbers with straight alpha. With `a` the new pixel's alpha and `b` the alpha already there, both 0 to 255: where `a` is 0, keep what is there; where `a` is 255 or `b` is 0, take the new pixel. Otherwise `under = b (255 - a) / 255`, the alpha is `a + under`, each colour is `(new a + old under) / (a + under)`, and both are rounded to the nearest whole number after each layer. Start from clear.

`drawer` in [lib/parts.mjs](../lib/parts.mjs) does this, and a test fixes its result.

## Which copy has which row

Copies are numbered 1, 2, 3… as they are claimed. **Number n is not row n - 1.** The row is drawn after the claim, so nobody can know it beforehand, and every reader works out the same one. Logos Pioneers does it for other apps: its core's `draws(config)` and `draw_row(config, number)`.

To work it out yourself, for a collection with config account `config` and N copies:

**1. The block.** The mint program keeps the id of the block that holds each claim, in pages of 128. The page of claim n is the account the program derives from SHA-256(`"lp0001/pioneers/mint/draws/v1:"`, config, page as u32), with page `(n - 1) / 128` rounded down. Its bytes 37..41 are how many entries it has, and entry `i = (n - 1) % 128` is the u64 at `41 + 8 i`. Numbers are little endian. `getBlock` gives the block: bytes 0..8 are its id (check it), 40..72 its hash, 72..80 its timestamp `t` in milliseconds. Its last byte is its state; until that is 2, final, the block can still be replaced, and its claims are then drawn again.

**2. The public random number.** It is a round of [drand](https://drand.love)'s quicknet, chain `52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971`: the first that comes out at least 30 seconds after the block.

```
round = ceil((t + 30000 - 1692803367000) / 3000) + 1
```

`randomness` is SHA-256 of the round's 48 signature bytes. Work it out from the signature, and check the signature with quicknet's public key, so no server has to be trusted.

**3. The seed.**

```
seed(n) = SHA-256("lez-draw/v1" || config (32 bytes) || n as u64, little endian || block hash || randomness)
```

**4. The deal.** Start with `pool = [0, 1, …, N - 1]`. For claims 1, 2, 3… in order:

1. `r = N - n + 1` rows are left. `limit = floor(2^32 / r) * r`.
2. Read seed(n) as eight little endian u32 words. Take the first word `w` below `limit`. If none is, replace the 32 bytes by their SHA-256 and go on.
3. `i = w mod r`. The row of claim n is `pool[i]`. Put `pool[r - 1]` in `pool[i]` and drop the last entry.

So a row depends only on the claims up to it, and no row comes up twice. [tests/draw.mjs](../tests/draw.mjs) is the deal in 20 lines, and `tests/draw-v1.json` has cases to check a reader with.

## What the draw can't do

- The table is public. Near the end people can work out which pieces are left, and the last one is known.
- Whoever makes the blocks could influence a draw. Nobody else can.
