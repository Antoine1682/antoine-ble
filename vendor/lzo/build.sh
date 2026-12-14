#!/bin/sh
# Rebuild js/lzo999.wasm from liblzo 2.10 (GPLv2). Needs clang and lld with wasm-ld.
set -eu
ROOT=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
SRC=$(mktemp -d)
trap 'rm -rf "$SRC"' EXIT
curl -fsSL -o "$SRC/lzo.tar.gz" https://www.oberhumer.com/opensource/lzo/download/lzo-2.10.tar.gz
tar -xzf "$SRC/lzo.tar.gz" -C "$SRC"
cd "$SRC/lzo-2.10"
clang --target=wasm32-unknown-unknown -O2 -nostdlib -DNDEBUG -DLZO_CFG_FREESTANDING \
  -DLZO_OPT_UNALIGNED16=1 \
  -include "$ROOT/vendor/lzo/force_head.h" \
  -I include -I src \
  -Wl,--no-entry \
  -Wl,--export-memory \
  -Wl,--export=lzo999 -Wl,--export=wrk_size -Wl,--export=heap_base \
  -Wl,--initial-memory=3145728 \
  -Wl,-z,stack-size=131072 \
  -o "$ROOT/js/lzo999.wasm" \
  src/lzo1x_9x.c "$ROOT/vendor/lzo/wrap.c" "$ROOT/vendor/lzo/libc.c"
echo "wrote $ROOT/js/lzo999.wasm"
