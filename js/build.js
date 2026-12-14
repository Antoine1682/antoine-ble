// Browser/Node builder: decrypted v9 image + 64x24 BGRA pixels -> flashable zip.
// Faithful port of spec/build_named.py (literal LZO and liblzo LZO1X-999).

import { md5, md5Hex } from './md5.js';

export const DISPLAY = 'BLE 0.4.5 Antoine Topo v9';
export const NAME_ERROR = "Nur 1 bis 12 Zeichen: Buchstaben, Zahlen, Leerzeichen, - . '";
const BASE = 0x0C028400;
const HDR = 0x400;
const ASSET_OFF = 0x1CC1FC;
const SLOT_END = 0x1CC960;
const DSC_PTR_OFF = 0x1C1F10;
const LEN_PTR_OFF = 0x129B0;
const PIXELS = 64 * 24 * 4;
const ALLOWED = /^[A-Za-z0-9 '\-.\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF]+$/u;

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

let lzo999 = null;

export function normalizeName(name) {
  const cleaned = String(name).normalize('NFC').replace(/\s+/gu, ' ').trim();
  const chars = [...cleaned];
  if (chars.length < 1 || chars.length > 12 || !ALLOWED.test(cleaned)) {
    throw new Error(NAME_ERROR);
  }
  return cleaned;
}

export function safeName(name) {
  return name.replace(/[^A-Za-z0-9_-]/g, '_');
}

export function zipFilename(name) {
  return `G3_BLE_0.4.5_${safeName(name)}_Topo_v9.zip`;
}

export function crc32(data) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function adler32(data) {
  let a = 1;
  let b = 0;
  const MOD = 65521;
  for (let i = 0; i < data.length; i++) {
    a += data[i];
    b += a;
    if ((i & 0xfff) === 0xfff) {
      a %= MOD;
      b %= MOD;
    }
  }
  a %= MOD;
  b %= MOD;
  return ((b << 16) | a) >>> 0;
}

export function lzo1xLiteralOnly(data) {
  const n = data.length;
  const prefix = [];
  if (n <= 238) prefix.push(n + 17);
  else {
    prefix.push(0);
    let t = n - 18;
    while (t > 255) {
      prefix.push(0);
      t -= 255;
    }
    prefix.push(t);
  }
  const out = new Uint8Array(prefix.length + n + 3);
  out.set(prefix);
  out.set(data, prefix.length);
  out[out.length - 3] = 0x11;
  out[out.length - 2] = 0x00;
  out[out.length - 1] = 0x00;
  return out;
}

export async function initLzo(wasmBytes) {
  const { instance } = await WebAssembly.instantiate(wasmBytes);
  const ex = instance.exports;
  const wrkSize = ex.wrk_size();
  const inOff = ex.heap_base();
  const outOff = (inOff + 8192 + 15) & ~15;
  const wrkOff = (outOff + 16384 + 15) & ~15;
  if (wrkOff + wrkSize > ex.memory.buffer.byteLength) {
    throw new Error('LZO-Speicher reicht nicht');
  }
  lzo999 = (data) => {
    const mem = new Uint8Array(ex.memory.buffer);
    mem.fill(0, wrkOff, wrkOff + wrkSize);
    mem.set(data, inOff);
    const n = ex.lzo999(inOff, data.length, outOff, 16000, wrkOff);
    if (n <= 0) throw new Error('LZO-Kompression fehlgeschlagen');
    return mem.slice(outOff, outOff + n);
  };
}

export function compress(raw, mode) {
  if (mode === 'literal') return lzo1xLiteralOnly(raw);
  if (mode === 'lzo9' || mode === 'lzo999') {
    if (!lzo999) throw new Error('LZO nicht geladen');
    return lzo999(raw);
  }
  throw new Error('unbekannter Kompressionsmodus');
}

function u32le(n) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n >>> 0, true);
  return b;
}

function concat(parts) {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function makeBlob(rawBgra, comp) {
  if (rawBgra.length !== PIXELS) throw new Error('Pixelpuffer muss 6144 Bytes sein');
  const sig = new Uint8Array([0x89, 0x6d, 0x69, 0x6e, 0x69, 0x4c, 0x5a, 0x4f, 0x0d, 0x0a, 0x1a, 0x0a]);
  const f5 = concat([
    u32le(0x24),
    u32le(comp.length),
    u32le(adler32(comp)),
    u32le(rawBgra.length),
    u32le(adler32(rawBgra)),
  ]);
  const magic = new Uint8Array([0x4c, 0x5a, 0x50, 0x49, 0x0c, 0x06, 0x08, 0x00, 64, 0, 24, 0]);
  const hdrAdler = u32le(adler32(concat([sig, f5])));
  const core = concat([magic, sig, f5, hdrAdler, comp]);
  const coreLen = core.length;
  const pad = (4 - ((coreLen + 1) % 4)) % 4;
  const blob = concat([core, new Uint8Array([0x01]), new Uint8Array(pad), u32le(coreLen)]);
  return { blob, coreLen };
}

function addrOf(off) {
  return (BASE + off - HDR) >>> 0;
}

export function insertAsset(base, blob) {
  const slotCap = SLOT_END - ASSET_OFF;
  let out;
  let assetOff;
  let where;
  if (blob.length <= slotCap) {
    out = new Uint8Array(base);
    out.set(blob, ASSET_OFF);
    out.fill(0, ASSET_OFF + blob.length, SLOT_END);
    assetOff = ASSET_OFF;
    where = 'slot';
  } else {
    const cleared = new Uint8Array(base);
    cleared.fill(0, ASSET_OFF, SLOT_END);
    let len = cleared.length;
    while (len % 4) len++;
    let total = len + blob.length;
    while (total % 8 !== 4) total++;
    out = new Uint8Array(total);
    out.set(cleared);
    out.set(blob, len);
    assetOff = len;
    where = 'appended';
  }
  const assetAddr = addrOf(assetOff);
  const lenWordAddr = (assetAddr + blob.length - 4) >>> 0;
  const view = new DataView(out.buffer);
  view.setUint32(DSC_PTR_OFF, assetAddr, true);
  view.setUint32(LEN_PTR_OFF, lenWordAddr, true);
  view.setUint32(0x0c, out.length - HDR, true);
  return { dec: out, where, assetAddr, lenWordAddr };
}

function pageDown(x) {
  return (x & ~0xfff) >>> 0;
}

export function raw4crc(d) {
  const view = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const off = view.getUint32(0x18, true);
  const size = view.getUint32(0x0c, true);
  const start = off;
  const end = start + size;
  if (off + size <= 0x1000) return crc32(d.subarray(off, off + size));
  const samples = [];
  let pos = start;
  while (true) {
    samples.push(d[pos]);
    pos += 0x1000;
    if (end <= pos) break;
  }
  pos = pageDown(start + 0xfff) - 1;
  while (end > pos) {
    samples.push(d[pos]);
    pos += 0x1000;
  }
  const t0 = pageDown(end);
  const tail = d.subarray(t0, end);
  const s = new Uint8Array(samples.length + tail.length);
  s.set(samples);
  s.set(tail, samples.length);
  return crc32(s);
}

function updateKey(k) {
  const b = new Uint8Array(16);
  const v = new DataView(b.buffer);
  v.setUint32(0, k[0], true);
  v.setUint32(4, k[1], true);
  v.setUint32(8, k[2], true);
  v.setUint32(12, k[3], true);
  for (let i = 0; i < 16; i++) b[i] = (b[i] + i) & 0xff;
  return [
    v.getUint32(0, true),
    v.getUint32(4, true),
    v.getUint32(8, true),
    v.getUint32(12, true),
  ];
}

export function teaEncrypt(data) {
  let padded = data.length + ((4 - (data.length % 4)) % 4);
  if (padded % 8 === 0) padded += 4;
  const total = padded + 4;
  const buf = new Uint8Array(total);
  buf.set(data);
  const view = new DataView(buf.buffer);
  let sum = 0;
  for (let i = 0; i < padded; i += 4) sum += view.getUint32(i, true);
  const low = sum % 4294967296;
  const swapped = (((low >>> 16) & 0xffff) | ((low & 0xffff) << 16)) >>> 0;
  view.setUint32(padded, (swapped ^ 0xffffffff) >>> 0, true);

  const words = new Uint32Array(buf.buffer);
  const out = new Uint32Array(total / 4);
  let key = [0xB21C80FE, 0xA641EFD1, 0xF53117A4, 0xF02468A0];
  let prevY = 0;
  let prevZ = 0;
  let processed = 0;
  const delta = 0x9E3779B9;
  for (let i = 0; i < out.length; i += 2) {
    if (processed === 1024) {
      key = updateKey(key);
      processed = 0;
    }
    let y = (words[i] ^ prevY) >>> 0;
    let z = (words[i + 1] ^ prevZ) >>> 0;
    let s = 0;
    const k0 = key[0], k1 = key[1], k2 = key[2], k3 = key[3];
    for (let r = 0; r < 32; r++) {
      s = (s + delta) >>> 0;
      y = (y + ((((z << 4) >>> 0) + k0) ^ (z + s) ^ (((z >>> 5) + k1) >>> 0))) >>> 0;
      z = (z + ((((y << 4) >>> 0) + k2) ^ (y + s) ^ (((y >>> 5) + k3) >>> 0))) >>> 0;
    }
    out[i] = y;
    out[i + 1] = z;
    prevY = y;
    prevZ = z;
    processed += 8;
  }
  return new Uint8Array(out.buffer);
}

export function pack(dec) {
  const d = new Uint8Array(dec);
  const view = new DataView(d.buffer);
  const off = view.getUint32(0x18, true);
  const size = view.getUint32(0x0c, true);
  if (off !== 0x400 || d.length !== off + size) {
    throw new Error(`Bildheader passt nicht (off=${off}, len=${d.length}, size=${size})`);
  }
  d.set(md5(d.subarray(off)), 0x1c);
  view.setUint32(0x10, raw4crc(d), true);
  return { enc: teaEncrypt(d), dec: d };
}

function infoJson(enc) {
  const md5enc = md5Hex(enc);
  return `{
    "schemaVersion": 1,
    "firmware": {
        "displayName": "${DISPLAY}",
        "model": "g3",
        "enforceModel": false,
        "type": "BLE",
        "compatible": [
            "g3_BLE"
        ],
        "encryption": "encrypted",
        "md5": {
            "enc": "${md5enc}"
        }
    }
}
`;
}

function dosTimeDate(date) {
  const t = ((date.getHours() & 31) << 11) | ((date.getMinutes() & 63) << 5) | ((date.getSeconds() >> 1) & 31);
  const d = (((date.getFullYear() - 1980) & 127) << 9) | (((date.getMonth() + 1) & 15) << 5) | (date.getDate() & 31);
  return [t, d];
}

export function makeZip(enc, when = new Date(2026, 0, 1, 0, 0, 0)) {
  const info = infoJson(enc);
  const params = DISPLAY + '\n';
  const enc8 = new TextEncoder();
  const files = [
    { name: 'FIRM.bin.enc', data: enc },
    { name: 'info.json', data: enc8.encode(info) },
    { name: 'params.txt', data: enc8.encode(params) },
  ];
  const [time, date] = dosTimeDate(when);
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const f of files) {
    const name = enc8.encode(f.name);
    const crc = crc32(f.data);
    const local = new Uint8Array(30 + name.length + f.data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, time, true);
    lv.setUint16(12, date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, f.data.length, true);
    lv.setUint32(22, f.data.length, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);
    local.set(f.data, 30 + name.length);
    locals.push(local);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, date, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, f.data.length, true);
    cv.setUint32(24, f.data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    centrals.push(central);
    offset += local.length;
  }
  const cdSize = centrals.reduce((n, c) => n + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);
  return { zip: concat([...locals, ...centrals, eocd]), info, params };
}

export function buildFromPixels(base, rawBgra, mode = 'lzo999') {
  const pixels = rawBgra instanceof Uint8Array ? rawBgra : new Uint8Array(rawBgra);
  if (pixels.length !== PIXELS) throw new Error('Pixelpuffer muss 6144 Bytes sein');
  const comp = compress(pixels, mode);
  const { blob, coreLen } = makeBlob(pixels, comp);
  const inserted = insertAsset(base, blob);
  const packed = pack(inserted.dec);
  const zipped = makeZip(packed.enc);
  return {
    zip: zipped.zip,
    enc: packed.enc,
    dec: packed.dec,
    infoJson: zipped.info,
    params: zipped.params,
    placement: inserted.where,
    assetAddr: inserted.assetAddr,
    lenWordAddr: inserted.lenWordAddr,
    csize: comp.length,
    coreLen,
    blobLen: blob.length,
    encLen: packed.enc.length,
  };
}
