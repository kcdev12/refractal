#!/usr/bin/env bash
# Builds game textures from the sources in assets/texturesource/ (see CREDITS.md). Needs ffmpeg.
# Output: public/textures/sand.jpg (1024 wide), sand_n.jpg (512 wide).
set -euo pipefail
cd "$(dirname "$0")/.."
src=assets/texturesource
out=public/textures
mkdir -p "$out"
# Sand (Keith333, CC-BY 3.0): diffuse and normal map, 1024 wide.
ffmpeg -loglevel error -y -i $src/Sand2_S.jpg -vf "scale=1024:-2" -q:v 4 $out/sand.jpg
ffmpeg -loglevel error -y -i $src/Sand2_N.jpg -vf "scale=512:-2" -q:v 4 $out/sand_n.jpg
ls -l $out/sand*.jpg
