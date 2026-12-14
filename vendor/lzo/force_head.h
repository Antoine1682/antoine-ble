#ifndef FORCE_HEAD_H
#define FORCE_HEAD_H
/* 64-bit HEAD3 so wasm32 matches the LP64 liblzo hash (product does not wrap at 2^32). */
#define HEAD3(b,p) \
    ((unsigned)(((unsigned long long)0x9f5f * (unsigned long long)((((((unsigned long long)(b)[(p)] << 5) ^ (unsigned)(b)[(p)+1]) << 5) ^ (unsigned)(b)[(p)+2]))) >> 5) & (SWD_HSIZE-1))
#endif
