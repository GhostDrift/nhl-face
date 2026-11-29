#!/bin/sh
# Builds the watch's own C code, src/c/face_data.c, for this computer and runs its
# tests, then builds the fake watch test/phone.js runs. Needs gcc, and a `pebble build`
# first for the message keys.
set -e
cd "$(dirname "$0")/../.."
OUT=build/test-c
mkdir -p "$OUT"
KEYS=build/src/message_keys.auto.c
if [ ! -f "$KEYS" ]; then
  echo "No $KEYS: run \`pebble build\` first." >&2
  exit 1
fi
CC="${CC:-gcc}"
FLAGS="-std=c11 -Wall -Wextra -Werror -Isrc/c -Ibuild/include -Itest/c"
$CC $FLAGS -o "$OUT/face_data_test" src/c/face_data.c "$KEYS" test/c/message.c test/c/face_data_test.c
$CC $FLAGS -o "$OUT/fake_watch" src/c/face_data.c "$KEYS" test/c/message.c test/c/fake_watch.c
"$OUT/face_data_test"
