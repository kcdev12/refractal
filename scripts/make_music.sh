#!/usr/bin/env bash
# Builds the seamless background loop from a CC0 Freesound pad (see CREDITS.md).
# Takes the steady middle section and crossfades its tail into its own head, so
# the last sample flows straight into the first. Opus decodes without the MP3
# start gap, so the AudioBufferSourceNode loop is seamless.
set -euo pipefail
cd "$(dirname "$0")/.."
src=assets/audiosource/fs588181.mp3
ffmpeg -loglevel error -y -i $src -i $src -filter_complex "\
[0]atrim=14:165,asetpts=PTS-STARTPTS[body];\
[1]atrim=6:14,asetpts=PTS-STARTPTS[head];\
[body][head]acrossfade=d=8:c1=qsin:c2=qsin,loudnorm=I=-20:TP=-2" \
  -ar 48000 -c:a libopus -b:a 96k public/audio/music/ambient.ogg
ffprobe -v error -show_entries format=duration,size -of default=nw=1 public/audio/music/ambient.ogg
