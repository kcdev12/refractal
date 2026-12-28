#!/usr/bin/env bash
# Builds the per-level music from CC0 Freesound tracks (see CREDITS.md).
# Each track is trimmed to its steady part, faded at both ends and
# loudness-matched (quieter than the effects). The game streams them through
# <audio> elements and crossfades track to track (and a track into itself),
# so no loop seam is baked in here.
set -euo pipefail
cd "$(dirname "$0")/.."
src=assets/audiosource
out=public/audio/music
mkdir -p $out
track() { # src start end name
  ffmpeg -loglevel error -y -i "$1" -af "atrim=$2:$3,asetpts=PTS-STARTPTS,afade=t=in:d=1.5,areverse,afade=t=in:d=3,areverse,loudnorm=I=-20:TP=-2" \
    -ar 48000 -ac 2 -c:a libopus -b:a 64k "$out/$4.ogg"
  printf '%-8s ' "$4"; ffprobe -v error -show_entries format=duration,size -of csv=p=0 "$out/$4.ogg"
}
track $src/fs588181.mp3 6 165 beach1   # dreamy pad
track $src/fs436130.mp3 6.5 171 beach2 # pentatonic pads
track $src/fs829151.mp3 2 176 beach3   # angelic atmosphere
track $src/fs686838.mp3 1 232 desert # warm, sparse desert ambient
track $src/fs473996.mp3 1.5 150.8 warp # driving space arp
track $src/fs518933.mp3 0 164 battle   # orchestral sci-fi
track $src/fs332802.mp3 0 124.8 mono   # stark drone
track $src/fs665188.mp3 0.5 203.5 city # night synthwave
track $src/fs460357.mp3 0.5 192 hills  # digital glitchy synthwave
