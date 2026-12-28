#!/bin/bash
# Builds the Arduino Uno compiler (GNU C++ 7.3.0 for AVR, with the GNU assembler and linker) as WebAssembly.
# Usage: build.sh <folder with the unpacked sources> <work folder>
# Needs Emscripten 3.1.6, gcc, bison, flex and texinfo. In every source config.sub and config.guess are replaced by those of
# binutils 2.42, so that they know WebAssembly. GCC is the chip maker's own version, as in the Arduino program: from
# https://archive.ubuntu.com/ubuntu/pool/universe/g/gcc-avr, with patches 01 and 03 of the Debian package and unpacked as gcc-7.3.0-atmel3.7.0:
#   ba26c46e04e5c291b1565df60406dca8b262f126295f01d8b923832b50f6c03d  gcc-avr_7.3.0+Atmel3.7.0.orig.tar.xz
#   29b18376f9a22d94882f7e331e653f698fd6317743f1b3e81b01c8f539ac9d85  gcc-avr_7.3.0+Atmel3.7.0-1.debian.tar.xz
# The others are from https://ftp.gnu.org/gnu:
#   f6e4d41fd5fc778b06b7891457b3620da5ecea1006c6a4a41ae998109f85a800  binutils/binutils-2.42.tar.xz
#   a3c2b80201b89e68616f4ad30bc66aee4927c3ce50e33929ca819d5c43538898  gmp/gmp-6.3.0.tar.xz
#   277807353a6726978996945af13e52829e3abd7a9a5b7fb2793894e18f1fcbb2  mpfr/mpfr-4.2.1.tar.xz
#   ab642492f5cf882b74aa0cb730cd410a81edcdbec895183ce930e706c1c759b8  mpc/mpc-1.3.1.tar.gz
set -euo pipefail
HERE=$(dirname "$(readlink -f "$0")")
SRC=$1; B=$2; H=wasm32-unknown-linux-gnu; P=x86_64-pc-linux-gnu
J=${JOBS:-4}
# Emscripten has these, though it does not say so.
export ac_cv_func_psignal=yes ac_cv_func_strsignal=yes ac_cv_func_getrlimit=yes ac_cv_func_setrlimit=yes
export HOST_CC=gcc CC_FOR_BUILD=gcc CXX_FOR_BUILD=g++ CFLAGS=-O2 CXXFLAGS=-O2
mkdir -p "$B/b" "$B/log"
lib() { # name, extra
  local n=$1; shift
  [ -e "$B/log/$n.done" ] && return
  mkdir -p "$B/b/$n"; cd "$B/b/$n"
  emconfigure "$SRC/$n"-*/configure --host=$H --build=$P --disable-shared --prefix="$B/num" "$@" >"$B/log/$n.log" 2>&1
  emmake make -j"$J" install >>"$B/log/$n.log" 2>&1
  touch "$B/log/$n.done"
}
case ${3:-all} in
  num|all) lib gmp --disable-assembly; lib mpfr --with-gmp="$B/num"; lib mpc --with-gmp="$B/num" --with-mpfr="$B/num";;&
  bin|all) [ -e "$B/log/binutils.done" ] || { mkdir -p "$B/b/binutils"; cd "$B/b/binutils"
    emconfigure "$SRC"/binutils-*/configure --host=$H --build=$P --target=avr --disable-nls --disable-gdb --disable-werror --disable-plugins --disable-shared --disable-gprof --disable-gprofng --without-zstd --without-debuginfod >"$B/log/binutils.log" 2>&1
    emmake make -j"$J" all-gas all-ld MAKEINFO=true >>"$B/log/binutils.log" 2>&1; touch "$B/log/binutils.done"; };;&
  gcc|all) [ -e "$B/log/gcc.done" ] || { mkdir -p "$B/b/gcc"; cd "$B/b/gcc"
    CFLAGS="-O2 -Wno-everything" CXXFLAGS="-O2 -std=gnu++98 -Wno-everything" CXXFLAGS_FOR_BUILD="-O1 -std=gnu++98 -fpermissive -w" CFLAGS_FOR_BUILD="-O1 -w" \
    emconfigure "$SRC"/gcc-*/configure --host=$H --build=$P --target=avr --enable-languages=c++ --disable-nls --disable-lto --disable-plugin --disable-bootstrap --disable-shared --disable-libssp --disable-libcc1 --disable-werror --without-isl --without-zlib --with-gmp="$B/num" --with-mpfr="$B/num" --with-mpc="$B/num" >"$B/log/gcc.log" 2>&1
    emmake make -j"$J" all-gcc MAKEINFO=true >>"$B/log/gcc.log" 2>&1; touch "$B/log/gcc.done"; };;
esac
# The three tools, each with its loader. The rest of the build leaves out their main function, so they are linked again here.
case ${3:-all} in link|all)
  mkdir -p "$B/out"; emcc -O2 -c "$HERE/entry.c" -o "$B/entry.o"
  tool() { # name, folder, target to ask make for
    cd "$B/b/$2"; rm -f "$3" "$3.wasm"
    local parts; parts=$(emmake make V=1 "$3" 2>&1 | tr -d '\\' | tr '\n' ' ' | grep -o -- "-o $3 .*" | sed "s/.* -o $3 //; s/make.*//" | tr ' ' '\n' | grep -E '\.(o|a)$|^-l|^-L' | tr '\n' ' ')
    em++ -O2 -s MODULARIZE=1 -s EXPORT_ES6=1 -s USE_ES6_IMPORT_META=0 -s ENVIRONMENT=web,worker -s ALLOW_MEMORY_GROWTH=1 -s TOTAL_STACK=8388608 -s INITIAL_MEMORY=33554432 -s FORCE_FILESYSTEM=1 \
      -s EXPORTED_FUNCTIONS=_start,_malloc -s EXPORTED_RUNTIME_METHODS=FS,stringToUTF8,HEAP32 -o "$B/out/$1.mjs" "$B/entry.o" $parts
  }
  tool cc1plus gcc/gcc cc1plus & tool as binutils/gas as-new & tool ld binutils/ld ld-new & wait;;
esac
