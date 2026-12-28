#!/bin/bash
# Compiles everything in the Arduino core, and any other files named, with our compiler and with the real avr-gcc 7.3.0. The assembly has to be the same.
# Usage: compare.sh <work folder of build.sh> <file.cpp>…
set -e; HERE=$(dirname "$(readlink -f "$0")"); B=$1; shift; A=/usr/share/arduino/hardware/arduino/avr; T=$(mktemp -d)
for f in $A/cores/arduino/*.cpp "$@"; do
  n=$(basename "$f" .cpp)
  avr-g++ -mmcu=atmega328p -DF_CPU=16000000L -DARDUINO=10819 -DARDUINO_AVR_UNO -DARDUINO_ARCH_AVR -Os -w -ffunction-sections -fdata-sections -std=gnu++11 -fpermissive -fno-exceptions -fno-threadsafe-statics \
    -I$A/cores/arduino -I$A/variants/standard ${LIBS:-} -S "$f" -o "$T/$n.s" &
done; wait
node "$HERE/compare.mjs" "$B/out" "$T" $A/cores/arduino/*.cpp "$@"
rm -r "$T"
