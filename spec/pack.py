# Rebuild RAW4TFT container: recompute header MD5 (0x1C..0x2C, over payload) + sparse CRC32 (0x10), then NinebotTEA encrypt (classic TEA, public default key).
import sys,hashlib,struct
sys.path.insert(0,'.')
from ninebottea_ref import NinebotTEA
from raw4crc import raw4_crc
def pack(dec):
    d=bytearray(dec); off=struct.unpack_from('<I',d,0x18)[0]; size=struct.unpack_from('<I',d,0xc)[0]
    assert off==0x400 and len(d)==off+size
    d[0x1c:0x2c]=hashlib.md5(bytes(d[off:])).digest()
    struct.pack_into('<I',d,0x10,raw4_crc(bytes(d)))
    return bytes(NinebotTEA().encrypt(bytearray(d))), bytes(d)
if __name__=='__main__':
    orig=open('../stock/user/FIRM.bin.enc','rb').read()
    dec=bytearray(open('../analysis/dec_tea.bin','rb').read())
    dec[0x10:0x14]=b'\0'*4; dec[0x1c:0x2c]=b'\0'*16   # wipe checks, force full recompute
    enc,_=pack(dec)
    print('orig sha256',hashlib.sha256(orig).hexdigest()); print('rebuilt    ',hashlib.sha256(enc).hexdigest()); print('IDENTICAL',enc==orig)
