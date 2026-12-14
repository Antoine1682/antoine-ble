#include <lzo/lzo1x.h>

lzo_voidp lzo_memcpy(lzo_voidp dst, const lzo_voidp src, lzo_uint len) {
    unsigned char *d = (unsigned char *)dst;
    const unsigned char *s = (const unsigned char *)src;
    for (lzo_uint i = 0; i < len; i++) d[i] = s[i];
    return dst;
}
lzo_voidp lzo_memset(lzo_voidp dst, int c, lzo_uint len) {
    unsigned char *d = (unsigned char *)dst;
    unsigned char v = (unsigned char)c;
    for (lzo_uint i = 0; i < len; i++) d[i] = v;
    return dst;
}
lzo_voidp lzo_memmove(lzo_voidp dst, const lzo_voidp src, lzo_uint len) {
    unsigned char *d = (unsigned char *)dst;
    const unsigned char *s = (const unsigned char *)src;
    if (d == s || len == 0) return dst;
    if (d < s) for (lzo_uint i = 0; i < len; i++) d[i] = s[i];
    else for (lzo_uint i = len; i > 0; i--) d[i - 1] = s[i - 1];
    return dst;
}
int lzo_memcmp(const lzo_voidp a, const lzo_voidp b, lzo_uint len) {
    const unsigned char *x = (const unsigned char *)a;
    const unsigned char *y = (const unsigned char *)b;
    for (lzo_uint i = 0; i < len; i++) if (x[i] != y[i]) return (int)x[i] - (int)y[i];
    return 0;
}

extern unsigned char __heap_base[];
__attribute__((export_name("heap_base")))
int heap_base(void) { return (int)(unsigned long)__heap_base; }
__attribute__((export_name("wrk_size")))
int wrk_size(void) { return (int)LZO1X_999_MEM_COMPRESS; }
__attribute__((export_name("lzo999")))
int lzo999(unsigned char *in, unsigned int in_len,
           unsigned char *out, unsigned int out_cap,
           unsigned char *wrk) {
    lzo_uint out_len = out_cap;
    int err = lzo1x_999_compress(in, (lzo_uint)in_len, out, &out_len, wrk);
    if (err) return -err;
    return (int)out_len;
}
