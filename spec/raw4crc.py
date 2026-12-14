import zlib,struct
def raw4_crc(d, base=0):
    off=struct.unpack_from('<I',d,0x18)[0]; size=struct.unpack_from('<I',d,0xc)[0]
    start=base+off; end=start+size
    D=lambda i: d[i-base]
    if off+size<=0x1000:
        return zlib.crc32(d[off:off+size])
    s=bytearray()
    pos=start
    while True:
        s.append(D(pos)); pos+=0x1000
        if end<=pos: break
    pos=((start+0xfff)&~0xfff)-1
    while end>pos:
        s.append(D(pos)); pos+=0x1000
    t0=(end&~0xfff)
    s+=d[t0-base:end-base]
    return zlib.crc32(bytes(s))
if __name__=='__main__':
    d=open('../analysis/dec_tea.bin','rb').read()
    print(hex(raw4_crc(d)), 'stored', hex(struct.unpack_from('<I',d,0x10)[0]))
