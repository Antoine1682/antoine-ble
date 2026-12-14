# antoine-ble name tool: build specification

Goal: a static page (antoine1682.github.io/antoine-ble) with a black background, the label "Name eingeben", a text field and an "Erstellen" button. It downloads a flashable zip of the v9 theme in which the bottom label ("Antoine") shows the typed name. Everything runs in the browser.

Reference implementation: `build_named.py` (Python). `verify_named.py` + `emu_name_decode.py` check the results. Nothing here has been flashed or tested on a scooter.

## 0. Files in this folder

| file | purpose |
|---|---|
| SPEC.md | this document |
| theme_base.bin | v9 **decrypted** image (RAW4TFT header + payload), 1,888,060 B. **Contains the full firmware.** |
| theme_base.json | offsets of the name-asset slot, the two pointers and the header fields |
| stock_to_v9_theme.diff / .zlib / .diff.json | compact diff stock-dec -> v9-dec without the asset slot and the recomputed header fields (96,210 B raw, 59,258 B zlib) |
| build_named.py | reference: base + name -> zip |
| name_render.py | reference renderer (Pillow), reproduces the v9 "Antoine" pixels exactly |
| pack.py, raw4crc.py, ninebottea_ref.py | copies of the proven packing tools from work/ (unchanged) |
| verify_named.py, emu_name_decode.py | verification incl. the firmware's own image decoder in Unicorn |
| fonts/Montserrat-VariableFont_wght.ttf, fonts/OFL-Montserrat.txt | Montserrat (variable weight), SIL OFL 1.1 |
| tests/ | test zips, bottom-area previews, verify_report.txt/.json |

## 1. Packing (source of truth: pack.py, raw4crc.py, ninebottea_ref.py)

All integers are little-endian.

### 1.1 Decrypted image layout
- 0x000..0x3FF: RAW4TFT header. Magic `RAW4TFT\0` at 0x00.
- 0x0C u32: payload size = len(decrypted) - 0x400.
- 0x10 u32: sparse CRC32 (see 1.3).
- 0x18 u32: data offset = 0x400.
- 0x1C..0x2B: MD5 of the payload (bytes 0x400 .. end).
- 0x2C u32: version 0x45 (unchanged).
- 0x400..: payload. Payload address = 0x0C028400 + (file_offset - 0x400).

### 1.2 Steps
1. Start from the decrypted v9 image (`theme_base.bin`), or rebuild it from stock + diff (section 4).
2. Insert the new name asset (section 2.4). If the payload length changes, update the u32 at 0x0C.
3. MD5: `dec[0x1C:0x2C] = MD5(dec[0x400:])`.
4. CRC: `dec[0x10:0x14] = raw4_crc(dec)` (it reads size and offset from the header, so do step 2 first).
5. NinebotTEA encrypt (1.4), which adds the trailer.
6. Build info.json, params.txt and the zip (1.5).

`pack(dec)` does steps 3 to 5 and returns (encrypted, decrypted_with_updated_header). It asserts that offset == 0x400 and len == 0x400 + size.

### 1.3 Sparse CRC32 (raw4_crc, from the firmware routine at 0x0C023A88)
Standard CRC-32 (zlib.crc32) over a sampled byte string:
- If off + size <= 0x1000: CRC of the whole payload.
- Otherwise, with start = off and end = off + size (file offsets):
  1. the bytes at start, start+0x1000, start+0x2000, ... while pos < end (first byte of each 4 KiB step);
  2. the bytes at p, p+0x1000, ... where p = ((start + 0xFFF) & ~0xFFF) - 1, while end > pos (last byte of each 4 KiB page; with start = 0x400 this is 0xFFF, 0x1FFF, ...);
  3. the tail bytes from (end & ~0xFFF) to end-1.
- Page rule: the sampling is aligned to 4 KiB boundaries of the file. The name asset sits at 0x1CC1FC and, when appended, at the end of the file. Either way it is covered only through the sampled bytes and the tail, so the CRC must always be recomputed, never patched.

### 1.4 Cipher and trailer (NinebotTEA, classic TEA variant)
- Input = decrypted image. Pad with zero bytes to a multiple of 4. If the length is then a multiple of 8, add 4 more zero bytes. (All our images have decrypted length % 8 == 4, so no padding is added.)
- Append a 4-byte checksum: s = sum of the u32 words of the padded data; checksum = swap16(s) XOR 0xFFFFFFFF, stored little-endian.
- Encrypt in 8-byte blocks, CBC, IV = 0: block = plaintext XOR previous ciphertext (IV for the first block); TEA 32 rounds, delta 0x9E3779B9.
- Key: `FE 80 1C B2 D1 EF 41 A6 A4 17 31 F5 A0 68 24 F0`, read as four little-endian u32 words. After every 1024 encrypted bytes, each key byte k[i] becomes (k[i] + i) & 0xFF.
- Encrypted length = decrypted length + 4.

### 1.5 info.json, params.txt, zip
info.json (UTF-8, 4-space indent, `\n` line ends, trailing newline; 353 B for v9):
```
{
    "schemaVersion": 1,
    "firmware": {
        "displayName": "BLE 0.4.5 Antoine Topo v9",
        "model": "g3",
        "enforceModel": false,
        "type": "BLE",
        "compatible": [
            "g3_BLE"
        ],
        "encryption": "encrypted",
        "md5": {
            "enc": "<md5 hex of FIRM.bin.enc, the encrypted file>"
        }
    }
}
```
Only `md5.enc` changes between builds. params.txt = `BLE 0.4.5 Antoine Topo v9\n` (26 B), unchanged.

zip: exactly three entries at the root, in this order: `FIRM.bin.enc`, `info.json`, `params.txt`. No folders, no zip comment. Deflate is used by v9; store also works, but deflate keeps the zip near the enc size. Zip timestamps do not matter (the Antoine test zip has identical contents but different container bytes).

Suggested download name: `G3_BLE_0.4.5_Topo_v9_<name>.zip`, with characters outside A-Z a-z 0-9 _ - replaced.

## 2. The name asset

### 2.1 Where it is
- The bottom label is the stock "ninebot" logo image object 0x20012F6C at (88, 296), 64x24. Its image descriptor is in RAM at 0x200055A4. The flash init copy of that descriptor is at file offset 0x1C1F08: header u32 = 0x2 (cf 2), data_size u32 = 0 (filled at boot), data pointer u32 at **0x1C1F10**.
- v7 replaced the stock logo with an "Antoine" image stored in the appended area. v8/v9 keep the same asset bytes.
- In v9 the asset starts at **file offset 0x1CC1FC** (address 0x0C1F41FC). The slot runs to 0x1CC960, where the topo background cave begins: **1892 B**. The v9 asset uses 1888 B; the last 4 B are zero padding.
- The boot code (ldr literal at 0x0C03A9B0, **file offset 0x129B0**) reads a u32 length word stored right after the asset blob and writes it into data_size. In v9 it points to 0x0C1F4958 (file offset 0x1CC958), value 0x75B = core_len.
- Nothing else points or branches into the slot.

### 2.2 Container format ("LZPI" / ZPI, miniLZO)
```
offset  size  content
0       4     'L' 'Z' 'P' 'I'                (type tag 'L' + "ZPI")
4       4     0C 06 08 00                    (fixed)
8       2     width  = 64
10      2     height = 24
12      12    89 6D 69 6E 69 4C 5A 4F 0D 0A 1A 0A   ("\x89miniLZO\r\n\x1a\n")
24      4     0x24
28      4     csize = compressed size
32      4     adler32(compressed bytes)
36      4     usize = 6144
40      4     adler32(uncompressed bytes)
44      4     adler32(bytes 12..43)           (signature + the five u32 before it)
48      csize LZO1X stream (raw miniLZO, no size header), decompresses to 64*24*4 bytes BGRA
-- end of "core"; core_len = 48 + csize --
core_len 1    0x01
then          zero padding until the next offset is 4-byte aligned: (4 - (core_len+1) % 4) % 4 zeros
then    4     u32 core_len                   (the length word)
```
Pixels: B, G, R, A, 8 bits each, row-major, top row first.

The firmware checks the "LZPI" magic and header bytes 5/6 (0x06 <= 6, 0x08 == 8) and takes w/h from the ZPI header. The decoder output is cf 5 (true colour with alpha), 64x24, converted to RGB565 + alpha. Whether the adler32 values are checked was not traced; always write correct ones.

LZO1X: any valid LZO1X stream is fine. v7 used LZO1X-999 (python-lzo level 9), and recompressing the v9 pixels at level 9 gives byte-identical data. A browser without an LZO library can emit a **literal-only** stream (`build_named.lzo1x_literal_only`): for n = 6144 it is `00` + 23 zero bytes + `0xF3`, then the 6144 data bytes, then `11 00 00` (end marker), 6173 B. General rule for a first literal run of n bytes: n <= 238 -> byte n+17; n > 238 -> 0x00, then zero bytes and a final byte encoding n-18 (each 0x00 stands for 255).

### 2.3 Look and rendering
- Font: Montserrat, weight 700 (Bold). v7 used the variable Montserrat with axis 700 at 15 px. The shipped font renders "Antoine" pixel-identically.
- Colour: white text with a faint light-grey (200,200,200) glow; transparent background.
- Pipeline (name_render.py):
  1. Draw the text on a 4x canvas (256x96), centred horizontally and vertically using the ink bounding box.
  2. Start at 15 px. If the ink width is more than 60 px, reduce by 0.25 px steps down to 6 px.
  3. Downscale to 64x24 (Pillow LANCZOS) to get the text alpha `a`.
  4. glow = clip(1.6 * gaussian_blur(a, sigma 1.2), 0, 1); alpha = max(a, 0.30 * glow).
  5. colour = mix(grey 200, white 255, a / alpha); store BGRA.
- Placement on screen is fixed by the firmware: the 64x24 box at (88, 296), so centring inside the box centres it on screen.

**Browser canvas recipe** (visual match, not pixel-identical to Pillow):
```js
await document.fonts.load('700 60px Montserrat');
const W=64, H=24, S=4;
const big = new OffscreenCanvas(W*S, H*S), b = big.getContext('2d');
let px = 15;
const width = p => { b.font = `700 ${p*S}px Montserrat`; const m = b.measureText(name);
  return m.actualBoundingBoxLeft + m.actualBoundingBoxRight; };
while (px > 6 && width(px) > 60*S) px -= 0.25;
if (width(px) > 60*S) reject; // does not fit
b.clearRect(0,0,W*S,H*S); b.fillStyle = '#fff'; b.textBaseline = 'alphabetic';
b.font = `700 ${px*S}px Montserrat`;
const m = b.measureText(name);
const tw = m.actualBoundingBoxLeft + m.actualBoundingBoxRight, th = m.actualBoundingBoxTop + m.actualBoundingBoxBottom;
b.fillText(name, (W*S - tw)/2 + m.actualBoundingBoxLeft, (H*S - th)/2 + m.actualBoundingBoxTop);
// downscale with high quality into 64x24 and read alpha
const small = new OffscreenCanvas(W,H), s = small.getContext('2d', {willReadFrequently:true});
s.imageSmoothingEnabled = true; s.imageSmoothingQuality = 'high';
s.drawImage(big, 0, 0, W, H);
const a = s.getImageData(0,0,W,H).data; // alpha channel = text alpha
// optional glow: separable gaussian sigma 1.2 on alpha (radius 4), glow = min(1, 1.6*blur),
// alpha = max(a, 0.3*glow), grey = a/alpha*255 + (1-a/alpha)*200  -> BGRA bytes
```
Without the glow the label is plain white, which is still fine and close to the current look. Canvas resampling differs from LANCZOS, so browser output will differ slightly from the reference. That is acceptable as long as the container, checksums and size rules hold.

### 2.4 Placement rules
Let blob = asset including footer and length word.
- If len(blob) <= 1892: write blob at 0x1CC1FC, fill the rest of the slot with zeros. Set 0x1C1F10 = 0x0C1F41FC and 0x129B0 = address of the length word (0x0C1F41FC + len(blob) - 4). The file length stays the same.
- Otherwise: clear the slot (zeros), append the blob at the end of the file (4-byte aligned; the v9 end is already aligned), then pad with zeros until len % 8 == 4. Set 0x1C1F10 = address of the appended blob and 0x129B0 = address of its length word. Update the payload size at 0x0C.

### 2.5 Input rules
- Normalise to NFC, trim, collapse whitespace.
- Allowed: A-Z, a-z, 0-9, space, `-`, `.`, `'`, and Latin-1 letters U+00C0..U+00FF except × and ÷ (includes Ä Ö Ü ä ö ü ß and accents).
- Length: 1 to **12** characters.
- If the name does not fit at 6 px (e.g. "WWWWWWWWW"), reject it with a message. "Antoine" renders at 14.25 px, "Maximilian-A" (12 chars) at 8.5 px.

### 2.6 Size budget (limit: FIRM.bin.enc < 1,900,000 B)
| case | FIRM.bin.enc | zip |
|---|---|---|
| v9 / Antoine | 1,888,064 | 1,889,179 |
| names that fit the slot (LZO1X-999) | 1,888,064 | about 1,889,179 |
| appended, LZO1X-999 (e.g. ÄÖÜäöüß, csize 2043) | 1,890,160 | 1,891,276 |
| appended, literal-only LZO (absolute worst case, csize 6173) | **1,894,296** | **1,895,411** |

Worst case over all inputs: literal-only appended, enc 1,894,296 B (margin 5,704) and zip 1,895,411 B (margin 4,589). Both stay under 1,900,000. Random pixel noise compresses to the same 6173 B, so this bound holds for any 64x24 image.

## 3. Base data
- `theme_base.bin`: the full decrypted v9 image. The name slot is marked in `theme_base.json`. It contains the full firmware, so do not publish it on a public GitHub page without checking licensing.
- Alternative: `stock_to_v9_theme.diff`. The page decrypts the user's stock FIRM.bin.enc and applies the diff. Format: magic `G3NDIFF1`, u32 stock_len, u32 target_len, u32 n_segments, then n_segments × {u32 offset, u32 length, bytes}, then the appended bytes target[stock_len:]. Applying it gives v9 with the slot and header fields 0x0C, 0x10 and 0x1C left as in stock (zeros beyond the stock length). The builder then writes the asset, the pointers and the size, and pack() recomputes MD5/CRC. Verified: stock + diff + v9 slot + v9 header fields == v9 decrypted, and build_named.py --from-stock produces the same zip contents as the theme_base path. The diff still contains firmware-derived bytes.

## 4. Test results (tests/verify_report.txt)
All six test zips PASS: zip has the 3 root entries, TEA trailer OK, size field OK, MD5 OK, sparse CRC OK, version 0x45, info.json md5 matches, params.txt identical to v9, container magic/checksums/footer OK, and the firmware decoder (Unicorn: boot descriptor init 0x0C03A26C, info 0x0C0AB3C4, open 0x0C0AB2A8) returns 64x24 with pixels equal to the expected RGB565+alpha of the rendered image.

| name | placement | FIRM.bin.enc | result |
|---|---|---|---|
| Antoine | slot | 1,888,064 | **FIRM.bin.enc, info.json and params.txt byte-identical to v9** |
| Max | slot | 1,888,064 | differs from v9 only in slot, length pointer and header checksums |
| Lukas | slot | 1,888,064 | same |
| Maximilian-A (12 chars, long) | slot | 1,888,064 | same, shrunk to 8.5 px |
| ÄÖÜäöüß | appended | 1,890,160 | same, plus 2096 appended bytes |
| ÄÖÜäöüß, literal-only LZO | appended | 1,894,296 | same |

## 5. Risks
- Nothing has been flashed. The appended placement (asset moved to the end of the file) is new and only checked in the emulator.
- The browser canvas will not reproduce the Pillow pixels exactly (small visual differences only).
- Literal-only LZO makes the file about 6 KB larger; it is still under the limit.
- theme_base.bin and the diff contain firmware code/data. Publishing them on a public page has the same licensing concern as publishing the firmware.
- Stock must be the BLE 0.4.5 Compat file. The page should check the stock decrypted sha256 (see diff json) before applying the diff.
