// Byte-identity tests for the JS builder against spec/tests and spec/build_named.py.
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { md5Hex } from '../js/md5.js';
import {
  NAME_ERROR,
  adler32,
  buildFromPixels,
  crc32,
  initLzo,
  lzo1xLiteralOnly,
  normalizeName,
  zipFilename,
} from '../js/build.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = '/tmp/js-zips';
mkdirSync(outDir, { recursive: true });

function fail(msg) {
  console.error('FAIL', msg);
  process.exit(1);
}
function assert(cond, msg) {
  if (!cond) fail(msg);
}

function py(code, args = [], input) {
  return execFileSync('python3', ['-c', code, ...args], {
    cwd: root,
    input,
    maxBuffer: 32 * 1024 * 1024,
  });
}

function zipEntry(zipPath, name) {
  return py(
    'import sys,zipfile; sys.stdout.buffer.write(zipfile.ZipFile(sys.argv[1]).read(sys.argv[2]))',
    [zipPath, name],
  );
}

function pixelsFromZip(zipPath) {
  return py(`
import sys, struct, zipfile
sys.path.insert(0, 'spec')
from ninebottea_ref import NinebotTEA
import lzo
dec = bytes(NinebotTEA().decrypt(zipfile.ZipFile(sys.argv[1]).read('FIRM.bin.enc')))
o = 0x1CC1FC
csize = struct.unpack_from('<I', dec, o + 28)[0]
usize = struct.unpack_from('<I', dec, o + 36)[0]
raw = lzo.decompress(dec[o + 48:o + 48 + csize], False, usize)
sys.stdout.buffer.write(raw)
`, [zipPath]);
}

function pythonEnc(pixelPath, mode) {
  return py(`
import sys
sys.path.insert(0, 'spec')
from build_named import build
raw = open(sys.argv[1], 'rb').read()
z, enc, dec, info = build(raw_bgra=raw, base='assets/theme_base.bin', compress_mode=sys.argv[2])
open(sys.argv[3], 'wb').write(enc)
sys.stdout.write(info['placement'] + ' ' + str(len(enc)))
`, [pixelPath, mode, pixelPath + '.pyenc']);
}

const base = readFileSync(join(root, 'assets/theme_base.bin'));
assert(base.length === 1888060, 'theme_base.bin size');

assert(md5Hex(new Uint8Array()) === 'd41d8cd98f00b204e9800998ecf8427e', 'md5 empty');
assert(md5Hex(new TextEncoder().encode('abc')) === '900150983cd24fb0d6963f7d28e17f72', 'md5 abc');
const big = readFileSync(join(root, 'assets/theme_base.bin'));
assert(md5Hex(big) === createHash('md5').update(big).digest('hex'), 'md5 theme_base');

const adlerHello = py(`import sys,zlib; sys.stdout.write(str(zlib.adler32(b'hello') & 0xffffffff))`);
assert(adler32(new TextEncoder().encode('hello')) === Number(adlerHello), 'adler32');
const crcHello = py(`import sys,zlib; sys.stdout.write(str(zlib.crc32(b'hello') & 0xffffffff))`);
assert(crc32(new TextEncoder().encode('hello')) === Number(crcHello), 'crc32');

const lit = lzo1xLiteralOnly(new Uint8Array(6144));
assert(lit.length === 6173, 'literal length ' + lit.length);
assert(lit[0] === 0 && lit[25] === 0x06 && lit[lit.length - 3] === 0x11, 'literal framing');

assert(normalizeName('  Max  ') === 'Max', 'normalize trim');
assert(normalizeName('ÄÖÜ') === 'ÄÖÜ', 'normalize umlaut');
let threw = false;
try { normalizeName('!!!'); } catch (e) { threw = e.message === NAME_ERROR; }
assert(threw, 'reject invalid name');
threw = false;
try { normalizeName('Maximilian-AB'); } catch (e) { threw = e.message === NAME_ERROR; }
assert(threw, 'reject 13 chars');
assert(zipFilename('Max') === 'G3_BLE_0.4.5_Max_Topo_v9.zip', 'filename');
assert(zipFilename('Ä Ö') === 'G3_BLE_0.4.5_____Topo_v9.zip', 'filename safe ' + zipFilename('Ä Ö'));

await initLzo(readFileSync(join(root, 'js/lzo999.wasm')));

function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function checkPair(label, pixels, mode, expectEnc) {
  const built = buildFromPixels(base, pixels, mode);
  const encOk = sameBytes(built.enc, expectEnc);
  if (!encOk) {
    let i = 0;
    const n = Math.min(built.enc.length, expectEnc.length);
    for (; i < n; i++) if (built.enc[i] !== expectEnc[i]) break;
    fail(`${label} enc mismatch at ${i} lens ${built.enc.length} vs ${expectEnc.length} placement ${built.placement}`);
  }
  console.log('PASS', label, built.placement, 'enc', built.encLen, 'csize', built.csize);
  return built;
}

for (const name of ['Antoine', 'Max']) {
  const zipPath = join(root, 'spec/tests', `${name}.zip`);
  const pixels = pixelsFromZip(zipPath);
  const refEnc = zipEntry(zipPath, 'FIRM.bin.enc');
  const refInfo = zipEntry(zipPath, 'info.json');
  const refParams = zipEntry(zipPath, 'params.txt');
  const built = checkPair(`${name} lzo999`, pixels, 'lzo999', refEnc);
  assert(sameBytes(Buffer.from(built.infoJson), refInfo), `${name} info.json`);
  assert(sameBytes(Buffer.from(built.params), refParams), `${name} params`);
  assert(built.placement === 'slot', `${name} should sit in the slot`);
  const pixPath = join(outDir, `${name}.bgra`);
  writeFileSync(pixPath, pixels);
  const pyLit = pythonEnc(pixPath, 'literal');
  const litEnc = readFileSync(pixPath + '.pyenc');
  const litBuilt = checkPair(`${name} literal`, pixels, 'literal', litEnc);
  assert(litBuilt.placement === 'appended', `${name} literal should append (${pyLit})`);
  writeFileSync(join(outDir, `${name}.zip`), built.zip);
  writeFileSync(join(outDir, `${name}.bgra`), pixels);
  writeFileSync(join(outDir, `${name}_literal.zip`), litBuilt.zip);
  writeFileSync(join(outDir, `${name}_literal.bgra`), pixels);
}

const random = randomBytes(6144);
const randPath = join(outDir, 'noise.bgra');
writeFileSync(randPath, random);
for (const mode of ['lzo9', 'literal']) {
  pythonEnc(randPath, mode);
  const expect = readFileSync(randPath + '.pyenc');
  const built = checkPair(`noise ${mode}`, random, mode === 'lzo9' ? 'lzo999' : 'literal', expect);
  assert(built.encLen < 1900000, 'size limit');
}

const rendered = [
  ['Lukas', 'lzo9', 'slot', 'Lukas_lzo9'],
  ['Maximilian-A', 'lzo9', 'slot', 'Maximilian-A_lzo9'],
  ['ÄÖÜäöüß', 'lzo9', 'appended', 'umlaut_lzo9'],
  ['ÄÖÜäöüß', 'literal', 'appended', 'umlaut_literal'],
];
for (const [name, mode, expectWhere, tag] of rendered) {
  const pixPath = join(outDir, `${tag}.bgra`);
  py(`
import sys
sys.path.insert(0, 'spec')
from name_render import render_bgra
bgra, px, fits = render_bgra('assets/fonts/Montserrat-VariableFont_wght.ttf', sys.argv[1])
assert fits, 'does not fit'
open(sys.argv[2], 'wb').write(bgra.tobytes())
print(px)
`, [name, pixPath]);
  const pixels = readFileSync(pixPath);
  pythonEnc(pixPath, mode);
  const expect = readFileSync(pixPath + '.pyenc');
  const built = checkPair(`${name} ${mode}`, pixels, mode === 'lzo9' ? 'lzo999' : 'literal', expect);
  assert(built.placement === expectWhere, `${name} ${mode} placement ${built.placement}`);
  assert(built.encLen < 1900000, 'size limit');
  writeFileSync(join(outDir, `${tag}.zip`), built.zip);
}

const report = py(`
import os, sys
sys.path.insert(0, 'spec')
import verify_named
cases = [
    ('Antoine.zip', 'Antoine.bgra'),
    ('Max.zip', 'Max.bgra'),
    ('Antoine_literal.zip', 'Antoine_literal.bgra'),
    ('Lukas_lzo9.zip', 'Lukas_lzo9.bgra'),
    ('Maximilian-A_lzo9.zip', 'Maximilian-A_lzo9.bgra'),
    ('umlaut_lzo9.zip', 'umlaut_lzo9.bgra'),
    ('umlaut_literal.zip', 'umlaut_literal.bgra'),
]
ok = True
for zname, rname in cases:
    raw = open(os.path.join(sys.argv[1], rname), 'rb').read()
    out, dec, got, px = verify_named.check(os.path.join(sys.argv[1], zname), raw)
    flag = 'PASS' if out['PASS'] and out.get('container_raw_equals_rendered_pixels') else 'FAIL'
    if flag != 'PASS':
        ok = False
    print(flag, zname, 'placement_ptr', out['pointer_dsc'], 'enc', out['enc_len'],
          'outside', out['diff_vs_v9_outside_asset_slot_pointers_headers'],
          'emu', out['emu_pixels_equal_expected_rgb565a'], 'asset_off', out['asset']['asset_file_offset'])
    if flag != 'PASS':
        print(out)
print('ALL', 'PASS' if ok else 'FAIL')
sys.exit(0 if ok else 1)
`, [outDir]);
process.stdout.write(report);
console.log('node_test OK');
