"""Decode the bottom-label image of a built firmware through the firmware's own custom LZO image decoder
(lv_custom_lzo.c: info 0x0C0AB3C4, open 0x0C0AB2A8, close 0x0C0AB296) in the Unicorn emulator, after running the
firmware's own boot-time descriptor init (0x0C03A26C) that fills w/h and data_size of RAM descriptor 0x200055A4."""
import struct, sys
import numpy as np
from unicorn import *
from unicorn.arm_const import *

INFO = 0x0C0AB3C4; OPEN = 0x0C0AB2A8; CLOSE = 0x0C0AB296; DSC_INIT = 0x0C03A26C
ALLOC = 0x0C0C8014; LOG = 0x0C0C7DE8; BUFGET = 0x0C0C8084; BUFREL = 0x0C0C8184
CRIT = (0x0C05953C, 0x0C059558)
SYS_ALLOC = 0x0C06BAB0; SYS_FREE = 0x0C06BB5C   # system heap allocator used by the LZO decoder (heap not initialised in the emulator)
RET = 0x0C000100

def decode_label(dec):
    P = dec[0x400:]
    mu = Uc(UC_ARCH_ARM, UC_MODE_THUMB)
    mu.mem_map(0x0C000000, 0x400000); mu.mem_write(0x0C028400, P)
    mu.mem_map(0x20000000, 0x200000)
    heap = [0x20120000]; allocs = []; logs = []
    def hook(uc, a, size, ud):
        if a in (ALLOC, BUFGET):
            n = uc.reg_read(UC_ARM_REG_R0); p = heap[0]; heap[0] = (p + n + 15) & ~15; allocs.append(n)
            uc.reg_write(UC_ARM_REG_R0, p); uc.reg_write(UC_ARM_REG_PC, uc.reg_read(UC_ARM_REG_LR))
        elif a == SYS_ALLOC:
            n = uc.reg_read(UC_ARM_REG_R0); p = heap[0]; heap[0] = (p + n + 15) & ~15; allocs.append(n)
            uc.mem_write(p, b'\0' * n)
            uc.reg_write(UC_ARM_REG_R0, p); uc.reg_write(UC_ARM_REG_PC, uc.reg_read(UC_ARM_REG_LR))
        elif a == SYS_FREE:
            uc.reg_write(UC_ARM_REG_PC, uc.reg_read(UC_ARM_REG_LR))
        elif a == BUFREL:
            uc.reg_write(UC_ARM_REG_PC, uc.reg_read(UC_ARM_REG_LR))
        elif a == LOG:
            logs.append(hex(uc.reg_read(UC_ARM_REG_LR))); uc.reg_write(UC_ARM_REG_PC, uc.reg_read(UC_ARM_REG_LR))
        elif a in CRIT:
            uc.reg_write(UC_ARM_REG_R0, 0); uc.reg_write(UC_ARM_REG_PC, uc.reg_read(UC_ARM_REG_LR))
    for a in (ALLOC, BUFGET, BUFREL, LOG, SYS_ALLOC, SYS_FREE) + CRIT:
        mu.hook_add(UC_HOOK_CODE, hook, begin=a, end=a)
    def call(fn, args):
        sp = 0x20190000 - 0x100
        mu.reg_write(UC_ARM_REG_SP, sp); mu.reg_write(UC_ARM_REG_LR, RET | 1)
        for r, v in zip((UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_R3), args): mu.reg_write(r, v)
        mu.emu_start(fn | 1, RET, count=20000000)
        return mu.reg_read(UC_ARM_REG_R0)
    rd = lambda a, n=4: int.from_bytes(bytes(mu.mem_read(a, n)), 'little')
    # flash init copy of RAM descriptor 0x200055A4 (file offset 0x1C1F08)
    RAMDSC = 0x200055A4
    mu.mem_write(RAMDSC, dec[0x1C1F08:0x1C1F08 + 12])
    len_word_ptr = struct.unpack_from('<I', dec, 0x129B0)[0]
    length = struct.unpack_from('<I', dec, 0x400 + len_word_ptr - 0x0C028400)[0]
    call(DSC_INIT, (RAMDSC, length))
    h = rd(RAMDSC); ds = rd(RAMDSC + 4); data = rd(RAMDSC + 8)
    res = dict(dsc_header=hex(h), dsc_cf=h & 31, dsc_w=(h >> 10) & 0x7FF, dsc_h=(h >> 21) & 0x7FF, dsc_data_size=ds,
               dsc_data=hex(data), length_word_ptr=hex(len_word_ptr), length_word=length)
    DECODER = 0x20100000; DD = 0x20100100; HDROUT = 0x20100200
    mu.mem_write(HDROUT, b'\0' * 4)
    r_info = call(INFO, (DECODER, RAMDSC, HDROUT))
    ih = rd(HDROUT)
    res.update(info_res=r_info, info_cf=ih & 31, info_w=(ih >> 10) & 0x7FF, info_h=(ih >> 21) & 0x7FF)
    mu.mem_write(DD, b'\0' * 0x40)
    mu.mem_write(DD + 0, struct.pack('<I', DECODER)); mu.mem_write(DD + 4, struct.pack('<I', RAMDSC))
    mu.mem_write(DD + 0x10, b'\x00'); mu.mem_write(DD + 0x14, struct.pack('<I', ih))
    r_open = call(OPEN, (DECODER, DD))
    img = rd(DD + 0x18)
    res.update(open_res=r_open, img_data=hex(img), allocs=list(allocs), log_calls=list(logs))
    W, H = res['info_w'], res['info_h']
    px = None
    if r_open == 1 and img and W == 64 and H == 24:
        b = np.frombuffer(bytes(mu.mem_read(img, W * H * 4)), np.uint8).reshape(H, W, 4)
        # the decoder converts cf 5 output in place to LVGL 16-bit true colour: RGB565 little-endian + alpha byte
        px = np.frombuffer(bytes(mu.mem_read(img, W * H * 3)), np.uint8).reshape(H, W, 3).copy()
        call(CLOSE, (DECODER, DD))
    return res, px

if __name__ == '__main__':
    sys.path.insert(0, '/workspace/g3-display/name-tool-spec')
    from ninebottea_ref import NinebotTEA
    dec = bytes(NinebotTEA().decrypt(open(sys.argv[1], 'rb').read()))
    res, px = decode_label(dec)
    print(res, None if px is None else (px.shape, px[..., 2].max()))
