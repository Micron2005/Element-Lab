#!/bin/bash
# What the real avr-gcc 7.3.0 says about each file of a folder, for the tests of the explanations.
# Usage: scripts/uno/mistakes.sh <folder with .cpp files> (needs gcc-avr, avr-libc and arduino-core-avr)
A=/usr/share/arduino/hardware/arduino/avr
for f in "$1"/*.cpp; do
  avr-g++ -mmcu=atmega328p -DF_CPU=16000000L -DARDUINO=10819 -DARDUINO_AVR_UNO -DARDUINO_ARCH_AVR -Os -std=gnu++11 -fpermissive -fno-exceptions -fno-threadsafe-statics -fno-diagnostics-show-caret \
    -Wparentheses -Woverflow -Wreturn-type -Wuninitialized -Wmisleading-indentation -Wempty-body -Wdiv-by-zero -I$A/cores/arduino -I$A/variants/standard -c "$f" -o /dev/null 2> "${f%.cpp}.txt"
done
