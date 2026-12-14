#!/usr/bin/env python3
"""Verify built name zips: zip layout, TEA decrypt/trailer, header MD5/CRC/size/version, info.json md5,
diff vs v9 (only asset slot / appended area, pointers and header checksums), asset container checks,
and decoding through the firmware's own LZO image decoder in Unicorn. Also writes bottom-area previews."""
import hashlib, json, os, struct, sys, zipfile, zlib
import numpy as np
from PIL import Image, ImageDraw, ImageFont
import lzo
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from ninebottea_ref import NinebotTEA
from raw4crc import raw4_crc
from emu_name_decode import decode_label

V9ZIP = '/workspace/g3-display/custom-out/v9/G3_BLE_0.4.5_Antoine_Topo_v9.zip'
ASSET_OFF, SLOT_END = 0x1CC1FC, 0x1CC960
PTRS = set(range(0x1C1F10, 0x1C1F14)) | set(range(0x129B0, 0x129B4))
HDRS = set(range(0x0C, 0x10)) | set(range(0x10, 0x14)) | set(range(0x1C, 0x2C))
v9zip = zipfile.ZipFile(V9ZIP); v9enc = v9zip.read('FIRM.bin.enc'); v9 = bytes(NinebotTEA().decrypt(v9enc))

def zpi_check(dec):
    a = struct.unpack_from('<I', dec, 0x1C1F10)[0]; o = 0x400 + a - 0x0C028400
    lw_ptr = struct.unpack_from('<I', dec, 0x129B0)[0]; lwo = 0x400 + lw_ptr - 0x0C028400
    core_len = struct.unpack_from('<I', dec, lwo)[0]
    core = dec[o:o + core_len]
    r = dict(asset_file_offset=hex(o), length_word_offset=hex(lwo), core_len=core_len)
    r['magic_LZPI'] = core[:4] == b'LZPI' and core[4:8] == b'\x0c\x06\x08\x00'
    w, h = struct.unpack_from('<HH', core, 8); r['wh'] = [w, h]
    sig = core[12:24]; r['minilzo_sig'] = sig == b'\x89miniLZO\r\n\x1a\n'
    f0, csize, cchk, usize, uchk, hchk = struct.unpack_from('<6I', core, 24)
    comp = core[48:]
    r['len_fields'] = f0 == 0x24 and len(comp) == csize and usize == w * h * 4
    r['adler_comp'] = zlib.adler32(comp) == cchk
    raw = lzo.decompress(comp, False, usize)
    r['adler_raw'] = zlib.adler32(raw) == uchk
    r['adler_hdr'] = zlib.adler32(sig + core[24:44]) == hchk
    r['footer_ok'] = dec[o + core_len] == 1 and all(b == 0 for b in dec[o + core_len + 1:lwo]) and lwo % 4 == 0
    r['csize'] = csize
    return r, raw

def check(path, expect_raw=None):
    out = {'zip': os.path.basename(path)}
    z = zipfile.ZipFile(path)
    names = z.namelist()
    out['zip_entries'] = names
    out['zip_root_only_3'] = sorted(names) == ['FIRM.bin.enc', 'info.json', 'params.txt']
    out['zip_testzip'] = z.testzip() is None
    enc = z.read('FIRM.bin.enc')
    dec = bytes(NinebotTEA().decrypt(enc))   # raises if trailer checksum bad
    out['tea_decrypt_and_trailer'] = True
    size = struct.unpack_from('<I', dec, 0x0C)[0]; off = struct.unpack_from('<I', dec, 0x18)[0]
    out['magic'] = dec[:7] == b'RAW4TFT'
    out['size_field_ok'] = off == 0x400 and len(dec) == off + size
    out['dec_len_mod8'] = len(dec) % 8
    out['md5_ok'] = hashlib.md5(dec[off:]).digest() == dec[0x1C:0x2C]
    out['crc_ok'] = raw4_crc(dec) == struct.unpack_from('<I', dec, 0x10)[0]
    out['version'] = hex(struct.unpack_from('<I', dec, 0x2C)[0])
    out['enc_len'] = len(enc); out['enc_under_1900000'] = len(enc) < 1900000
    out['zip_len'] = os.path.getsize(path)
    info = json.loads(z.read('info.json'))
    out['info_md5_matches_enc'] = info['firmware']['md5']['enc'] == hashlib.md5(enc).hexdigest()
    out['params_same_as_v9'] = z.read('params.txt') == v9zip.read('params.txt')
    n = min(len(dec), len(v9))
    diff = [i for i in range(n) if dec[i] != v9[i]]
    outside = [i for i in diff if not (ASSET_OFF <= i < SLOT_END or i in PTRS or i in HDRS)]
    out['diff_vs_v9_bytes_in_common_part'] = len(diff)
    out['diff_vs_v9_outside_asset_slot_pointers_headers'] = len(outside)
    out['firm_identical_to_v9'] = enc == v9enc
    out['pointer_dsc'] = hex(struct.unpack_from('<I', dec, 0x1C1F10)[0])
    out['pointer_len'] = hex(struct.unpack_from('<I', dec, 0x129B0)[0])
    if len(dec) != len(v9): out['appended_bytes'] = len(dec) - len(v9)
    r, raw = zpi_check(dec); out['asset'] = r
    res, px = decode_label(dec)
    out['emu'] = {k: res[k] for k in ('dsc_data_size', 'dsc_data', 'length_word', 'info_res', 'info_cf', 'info_w', 'info_h', 'open_res', 'allocs', 'log_calls')}
    b = np.frombuffer(raw, np.uint8).reshape(24, 64, 4)
    if px is not None:
        bb = b.astype(int)
        c = (bb[..., 2] >> 3) << 11 | (bb[..., 1] >> 2) << 5 | (bb[..., 0] >> 3)
        exp = np.dstack([c & 255, c >> 8, bb[..., 3]]).astype(np.uint8)
        out['emu_output_format'] = 'RGB565 little-endian + alpha'
        out['emu_pixels_equal_expected_rgb565a'] = bool((px == exp).all())
    else:
        out['emu_pixels_equal_expected_rgb565a'] = False
    if expect_raw is not None:
        out['container_raw_equals_rendered_pixels'] = raw == expect_raw
    ok = all([out['zip_root_only_3'], out['zip_testzip'], out['magic'], out['size_field_ok'], out['md5_ok'], out['crc_ok'],
              out['version'] == '0x45', out['enc_under_1900000'], out['info_md5_matches_enc'], out['params_same_as_v9'],
              len(outside) == 0,
              r['magic_LZPI'], r['minilzo_sig'], r['len_fields'], r['adler_comp'], r['adler_raw'], r['adler_hdr'], r['footer_ok'],
              res['info_res'] == 1 and res['open_res'] == 1 and res['info_w'] == 64 and res['info_h'] == 24,
              out['emu_pixels_equal_expected_rgb565a']])
    out['PASS'] = bool(ok)
    return out, dec, raw, px

def preview(raw, label, path):
    base = Image.open('/workspace/g3-display/custom-out/v9/previews/home_drive_antoine_no_bottom_icons.png').convert('RGBA')
    sys.path.insert(0, '/workspace/g3-display/work')
    from topo import from565
    topo = from565(np.load('/workspace/g3-display/work/v7/topo_decoded_by_firmware.npy')).astype(np.uint8)
    bg = base.copy()
    bg.paste(Image.fromarray(topo[296:320, 88:152]).convert('RGBA'), (88, 296))   # restore background under the old label
    b = np.frombuffer(raw, np.uint8).reshape(24, 64, 4)
    lab = Image.fromarray(b[..., [2, 1, 0, 3]], 'RGBA')
    bg.alpha_composite(lab, (88, 296))
    crop = bg.crop((0, 232, 240, 320)).resize((480, 176), Image.NEAREST)
    zoom = lab.resize((256, 96), Image.NEAREST)
    canvas = Image.new('RGBA', (480, 176 + 110), (20, 20, 20, 255))
    canvas.alpha_composite(crop, (0, 0))
    canvas.alpha_composite(zoom, (8, 182))
    ImageDraw.Draw(canvas).text((276, 220), label, fill=(255, 255, 255, 255), font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 16))
    canvas.save(path)
    return bg

if __name__ == '__main__':
    from name_render import render_bgra
    tests = [('Antoine', 'tests/Antoine.zip'), ('Max', 'tests/Max.zip'), ('Lukas', 'tests/Lukas.zip'),
             ('Maximilian-A', 'tests/Maximilian_A.zip'), ('\u00c4\u00d6\u00dc\u00e4\u00f6\u00fc\u00df', 'tests/AOUaous_umlauts.zip'),
             ('\u00c4\u00d6\u00dc\u00e4\u00f6\u00fc\u00df', 'tests/AOUaous_umlauts_literal_lzo.zip')]
    report = []; fulls = []
    for name, p in tests:
        exp = render_bgra(os.path.join(HERE, 'fonts', 'Montserrat-VariableFont_wght.ttf'), name)[0].tobytes()
        out, dec, raw, px = check(os.path.join(HERE, p), exp)
        out['name'] = name
        report.append(out)
        tag = os.path.splitext(os.path.basename(p))[0]
        fulls.append((tag, preview(raw, tag, os.path.join(HERE, 'tests', 'preview_bottom_' + tag + '.png'))))
        print(json.dumps(out, ensure_ascii=False))
    W = Image.new('RGBA', (240 * len(fulls) + 4 * (len(fulls) + 1), 320 + 8), (30, 30, 30, 255))
    for i, (t, im) in enumerate(fulls): W.alpha_composite(im, (4 + i * 244, 4))
    W.save(os.path.join(HERE, 'tests', 'preview_overview_all.png'))
    json.dump(report, open(os.path.join(HERE, 'tests', 'verify_report.json'), 'w'), indent=1, ensure_ascii=False)
    print('ALL PASS' if all(r['PASS'] for r in report) else 'SOME FAIL')
