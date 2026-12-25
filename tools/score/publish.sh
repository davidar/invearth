#!/bin/sh
# Render the music and encode it for the web. Opus where it plays, AAC for the rest.
set -e
cd "$(dirname "$0")"
work=${1:-$(mktemp -d)}
out=../../public/audio
mkdir -p "$out"
node render.mjs "$work" & film=$!
node render.mjs "$work" --loops & loops=$!
wait $film
wait $loops
for name in score day night wind surf; do
  rate=96k; [ "$name" = score ] && rate=144k
  ffmpeg -v error -y -i "$work/$name.wav" -c:a libopus -b:a $rate "$out/$name.ogg"
  ffmpeg -v error -y -i "$work/$name.wav" -c:a libfdk_aac -b:a $rate -movflags +faststart "$out/$name.m4a"
done
ls -l "$out"
