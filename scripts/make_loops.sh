#!/usr/bin/env bash
# Builds the quiet positional loops (one per crystal type, the critter pulse, the shoreline)
# from CC0 Freesound samples in assets/audiosource/ (see CREDITS.md). Needs ffmpeg.
# Output: public/audio/loops/*.ogg  (mono, loudness-matched, seamless loop seam)
set -euo pipefail
cd "$(dirname "$0")/.."
src=assets/audiosource
out=public/audio/loops
tmp="$(mktemp -d)"
mkdir -p "$out"

# loop IN START LEN XFADE FILTERS OUT: take LEN s from START (+XFADE extra), crossfade the
# extra tail into the head so the loop has no click, loudness-normalise, write mono Ogg.
loop() {
  local in=$1 st=$2 len=$3 x=$4 fx=$5 o=$6
  ffmpeg -loglevel error -y -i "$in" -af "atrim=$st:$(echo "$st + $len + $x" | bc),asetpts=PTS-STARTPTS,aformat=channel_layouts=mono,aresample=44100,$fx" "$tmp/seg.wav"
  ffmpeg -loglevel error -y -i "$tmp/seg.wav" -i "$tmp/seg.wav" -i "$tmp/seg.wav" -filter_complex "\
[0]atrim=0:$x,asetpts=PTS-STARTPTS,afade=t=in:d=$x[h];\
[1]atrim=$len:$(echo "$len + $x" | bc),asetpts=PTS-STARTPTS,afade=t=out:d=$x[t];\
[h][t]amix=inputs=2:normalize=0,aformat=sample_fmts=fltp[head];\
[2]atrim=$x:$len,asetpts=PTS-STARTPTS,aformat=sample_fmts=fltp[body];\
[head][body]concat=n=2:v=0:a=1" "$tmp/raw.wav"
  # loudnorm in two passes would be exact; one pass is close enough for quiet beds.
  ffmpeg -loglevel error -y -i "$tmp/raw.wav" -af "loudnorm=I=-20:TP=-2:LRA=11,aresample=44100" -c:a libvorbis -q:a 3 "$out/$o.ogg"
}

# Lightning: crackling electric arc bed.
loop $src/fs871766.mp3 0.5 8 1 "highpass=f=200" lightning
# Mandelbrot: atonal crystal chime texture.
loop $src/fs772279.mp3 6 12 1.5 "highpass=f=300" mandelbrot
# Paint: soft liquid bubbling.
loop $src/fs521392.mp3 0 10 1 "lowpass=f=4000" paint
# Black hole: deep rumbling drone.
loop $src/fs875512.mp3 5 12 1.5 "lowpass=f=1500" blackhole
# Ocean: waves on the shore (level 1's shoreline).
loop $src/fs852826.mp3 0 19.5 1.5 "anull" ocean

# Warp tunnel: hyperspace travel bed.
loop $src/fs883852.mp3 0.5 13 1.5 "anull" warp
# Level 2 deck: the alien ship's idle engine hum.
loop $src/fs883868.mp3 1 16 2 "lowpass=f=3000" shipdeck
# Level 3: a far-off battle (rolling distant explosions).
loop $src/fs320788.mp3 4 30 3 "anull" battle
# Desert: a steady wind bed, and a gustier wind (several emitters placed around the player).
loop $src/fs697217.mp3 1 36 3 "highpass=f=60" wind
loop $src/fs645305.mp3 2 50 4 "highpass=f=80" gust

# Crawler: a fast skittering bug, layered with spider steps, low-passed so it creeps along the ground.
ffmpeg -loglevel error -y -i $src/fs266014.mp3 -i $src/fs408572.mp3 -filter_complex "\
[0]aformat=channel_layouts=mono,aresample=44100,atrim=0:2.4,asetpts=PTS-STARTPTS[a];\
[1]aformat=channel_layouts=mono,aresample=44100,atrim=0:2.4,asetpts=PTS-STARTPTS,volume=0.6[b];\
[a][b]amix=inputs=2:normalize=0,lowpass=f=5000" "$tmp/crawl.wav"
loop "$tmp/crawl.wav" 0 2 0.3 "highpass=f=120" crawler

# Serpent: a deep rumble under the sand (positional), low-passed and slowed.
ffmpeg -loglevel error -y -i $src/fs563628.mp3 -af "aformat=channel_layouts=mono,atrim=4:10.5,asetrate=44100*0.8,aresample=44100" "$tmp/serpent.wav"
loop "$tmp/serpent.wav" 0 5 0.5 "lowpass=f=900" serpent

# Boss: a looped robot walk (servo grind), pitched down for size.
ffmpeg -loglevel error -y -i $src/fs729437.mp3 -af "aformat=channel_layouts=mono,asetrate=44100*0.8,aresample=44100,aloop=loop=3:size=55125,atrim=0:4.6" "$tmp/boss.wav"
loop "$tmp/boss.wav" 0 4 0.4 "lowpass=f=6000" boss

# Critter: a slow heartbeat pitched down, over a low-passed electronic pounding = a low menacing pulse.
ffmpeg -loglevel error -y -i $src/fs877805.mp3 -i $src/fs232115.mp3 -filter_complex "\
[0]aformat=channel_layouts=mono,atrim=0:1.8,asetrate=44100*0.8,aresample=44100,aloop=loop=1:size=99225,atrim=0:4.5[hb];\
[1]aformat=channel_layouts=mono,aresample=44100,atrim=0.5:5.0,asetpts=PTS-STARTPTS,lowpass=f=350,afade=t=in:d=0.3,afade=t=out:st=4.2:d=0.3,volume=0.35[pd];\
[hb][pd]amix=inputs=2:normalize=0,loudnorm=I=-18:TP=-2,aresample=44100" -c:a libvorbis -q:a 3 "$tmp/c.ogg"
ffmpeg -loglevel error -y -i "$tmp/c.ogg" -c copy "$out/critter.ogg"

rm -rf "$tmp"
ls -l "$out"
