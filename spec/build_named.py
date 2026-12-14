#!/usr/bin/env python3
"""Reference builder: v9 theme base + name -> flashable zip (FIRM.bin.enc, info.json, params.txt).

usage:
  python3 build_named.py "Max" [-o out.zip] [--base theme_base.bin | --from-stock stock_FIRM.bin.enc --diff stock_to_v9_theme.diff]
  python3 build_named.py --asset-bgra pixels.raw ...   (use pre-rendered 64x24 BGRA pixels, e.g. from a browser canvas)

Only the bottom-label image (the 'Antoine' ZPI asset) changes; everything else is v9.
"""
import argparse, hashlib, io, json, os, re, struct, sys, unicodedata, zipfile, zlib
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from pack import pack                      # MD5 + sparse CRC + NinebotTEA (byte-identical rebuild proven)
from ninebottea_ref import NinebotTEA

BASE = 0x0C028400; HDR = 0x400
ASSET_OFF = 0x1CC1FC          # 'L' of the v9 name asset
SLOT_END = 0x1CC960           # first byte of the topo cave (slot = ASSET_OFF .. SLOT_END-1, 1892 B)
DSC_PTR_OFF = 0x1C1F10        # u32: address of the asset ('L')
LEN_PTR_OFF = 0x129B0         # u32: address of the u32 length word that follows the asset blob
SIZE_LIMIT = 1_900_000        # FIRM.bin.enc must stay below this
MAX_CHARS = 12
ALLOWED = re.compile(r"^[A-Za-z0-9 '\-.\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF]+$")
DISPLAY = "BLE 0.4.5 Antoine Topo v9"

def addr_of(off): return BASE + off - HDR

def normalize_name(name):
    name = unicodedata.normalize('NFC', name)
    name = re.sub(r'\s+', ' ', name).strip()
    if not name: raise ValueError('empty name')
    if len(name) > MAX_CHARS: raise ValueError(f'name longer than {MAX_CHARS} characters')
    if not ALLOWED.match(name): raise ValueError('name contains characters that are not allowed')
    return name

def load_base(base=None, stock_enc=None, diff=None):
    if stock_enc and diff:
        st = bytes(NinebotTEA().decrypt(open(stock_enc, 'rb').read()))
        b = open(diff, 'rb').read()
        if b[:1] == b'\x78': b = zlib.decompress(b)
        assert b[:8] == b'G3NDIFF1', 'bad diff magic'
        sl, tl, n = struct.unpack_from('<III', b, 8); assert sl == len(st)
        out = bytearray(st) + b'\0' * (tl - sl); p = 20
        for _ in range(n):
            o, l = struct.unpack_from('<II', b, p); p += 8
            out[o:o + l] = b[p:p + l]; p += l
        out[sl:] = b[p:p + tl - sl]
        return out
    return bytearray(open(base or os.path.join(HERE, 'theme_base.bin'), 'rb').read())

def lzo1x_literal_only(data):
    """Valid LZO1X stream that stores data as one literal run (what a browser can emit without an LZO library)."""
    n = len(data); out = bytearray()
    if n <= 238: out.append(n + 17)
    else:
        out.append(0); t = n - 18
        while t > 255: out.append(0); t -= 255
        out.append(t)
    out += data + b'\x11\x00\x00'
    return bytes(out)

def compress(raw, mode):
    if mode == 'literal': return lzo1x_literal_only(raw)
    import lzo
    return lzo.compress(raw, 9, False)      # LZO1X-999, same as the v7 build

def make_blob(raw_bgra, comp):
    assert len(raw_bgra) == 64 * 24 * 4
    sig = b'\x89miniLZO\r\n\x1a\n'
    f5 = struct.pack('<5I', 0x24, len(comp), zlib.adler32(comp), len(raw_bgra), zlib.adler32(raw_bgra))
    core = b'LZPI\x0c\x06\x08\x00' + struct.pack('<HH', 64, 24) + sig + f5 + struct.pack('<I', zlib.adler32(sig + f5)) + comp
    core_len = len(core)
    blob = core + b'\x01' + b'\0' * ((4 - (core_len + 1) % 4) % 4) + struct.pack('<I', core_len)
    return blob, core_len

def insert_asset(d, blob, core_len):
    slot_cap = SLOT_END - ASSET_OFF
    if len(blob) <= slot_cap:
        d[ASSET_OFF:SLOT_END] = blob + b'\0' * (slot_cap - len(blob))
        asset_addr = addr_of(ASSET_OFF); where = 'slot'
    else:
        d[ASSET_OFF:SLOT_END] = b'\0' * slot_cap   # old slot unused; clear it so both base paths give identical files
        while len(d) % 4: d += b'\0'
        start = len(d); d += blob
        while len(d) % 8 != 4: d += b'\0'
        asset_addr = addr_of(start); where = 'appended'
    len_word_addr = asset_addr + len(blob) - 4
    struct.pack_into('<I', d, DSC_PTR_OFF, asset_addr)
    struct.pack_into('<I', d, LEN_PTR_OFF, len_word_addr)
    struct.pack_into('<I', d, 0x0C, len(d) - HDR)
    return d, where, asset_addr, len_word_addr

def make_zip(enc, path=None):
    info = ('{\n    "schemaVersion": 1,\n    "firmware": {\n        "displayName": "%s",\n        "model": "g3",\n'
            '        "enforceModel": false,\n        "type": "BLE",\n        "compatible": [\n            "g3_BLE"\n        ],\n'
            '        "encryption": "encrypted",\n        "md5": {\n            "enc": "%s"\n        }\n    }\n}\n') % (DISPLAY, hashlib.md5(enc).hexdigest())
    params = DISPLAY + '\n'
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('FIRM.bin.enc', enc)
        z.writestr('info.json', info.encode())
        z.writestr('params.txt', params.encode())
    if path: open(path, 'wb').write(buf.getvalue())
    return buf.getvalue(), info, params

def build(name=None, raw_bgra=None, base=None, stock_enc=None, diff=None, compress_mode='lzo9',
          font=os.path.join(HERE, 'fonts', 'Montserrat-VariableFont_wght.ttf')):
    d = load_base(base, stock_enc, diff)
    info = {}
    if raw_bgra is None:
        from name_render import render_bgra
        name = normalize_name(name)
        bgra, px, fits = render_bgra(font, name)
        if not fits: raise ValueError('name does not fit the 64x24 box even at the minimum size')
        raw_bgra = bgra.tobytes(); info.update(name=name, font_px=px)
    assert len(raw_bgra) == 64 * 24 * 4
    comp = compress(raw_bgra, compress_mode)
    blob, core_len = make_blob(raw_bgra, comp)
    d, where, a, lw = insert_asset(d, blob, core_len)
    enc, dec = pack(d)
    z, infojson, params = make_zip(enc)
    info.update(placement=where, asset_addr=hex(a), length_word_addr=hex(lw), csize=len(comp), core_len=core_len,
                blob_len=len(blob), enc_len=len(enc), zip_len=len(z), under_limit=len(enc) < SIZE_LIMIT)
    return z, enc, dec, info

if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('name', nargs='?')
    ap.add_argument('-o', '--out')
    ap.add_argument('--base'); ap.add_argument('--from-stock'); ap.add_argument('--diff')
    ap.add_argument('--asset-bgra', help='raw 6144-byte 64x24 BGRA file instead of rendering the name')
    ap.add_argument('--compress', choices=['lzo9', 'literal'], default='lzo9')
    a = ap.parse_args()
    raw = open(a.asset_bgra, 'rb').read() if a.asset_bgra else None
    z, enc, dec, info = build(a.name, raw, a.base, a.from_stock, a.diff, a.compress)
    out = a.out or f"G3_BLE_0.4.5_Topo_v9_{re.sub(r'[^A-Za-z0-9_-]', '_', info.get('name', 'custom'))}.zip"
    open(out, 'wb').write(z)
    info['out'] = out
    print(json.dumps(info, indent=1, ensure_ascii=False))
    if len(enc) >= SIZE_LIMIT: sys.exit('FIRM.bin.enc too large')
