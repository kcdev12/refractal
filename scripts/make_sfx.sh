#!/usr/bin/env bash
# Builds the game's sound effects from CC0 Freesound samples in assets/audiosource/
# (HQ previews, see CREDITS.md). Needs ffmpeg.  Output: public/audio/sfx/*.mp3
set -euo pipefail
cd "$(dirname "$0")/.."
src=assets/audiosource
out=public/audio/sfx
tmp="$(mktemp -d)"
mkdir -p "$out"

# Peak-normalise $1 to -1 dBFS, write $2.
norm() {
  local peak
  peak=$(ffmpeg -hide_banner -i "$1" -af volumedetect -f null - 2>&1 | sed -n 's/.*max_volume: \(-\?[0-9.]*\) dB/\1/p')
  ffmpeg -loglevel error -y -i "$1" -af "volume=$(echo "-1 - ($peak)" | bc)dB" -ac 1 -ar 44100 -b:a 128k "$2"
}

# Gun: glass crack transient + sci-fi laser body + pitched-up glass ping as the shimmer ring.
ffmpeg -loglevel error -y -i $src/fs267889.mp3 -i $src/fs351429.mp3 -i $src/fs879786.mp3 -filter_complex "\
[0]atrim=0:0.10,afade=t=out:st=0.04:d=0.06,highpass=f=1500,volume=1.2[crack];\
[1]atrim=0.24:0.75,asetpts=PTS-STARTPTS,highpass=f=250,afade=t=out:st=0.25:d=0.26[zap];\
[2]asetrate=44100*1.25,aresample=44100,atrim=0:0.7,afade=t=out:st=0.3:d=0.4,volume=0.55,adelay=12[ring];\
[crack][zap][ring]amix=inputs=3:normalize=0,atrim=0:0.7" "$tmp/gun.wav"
norm "$tmp/gun.wav" $out/gun.mp3

# Lightning: firework end-of-burst crackle (no whistle).
ffmpeg -loglevel error -y -i $src/fs750682.mp3 -af "atrim=0.05:1.67,asetpts=PTS-STARTPTS,highpass=f=300,afade=t=out:st=1.2:d=0.4" "$tmp/l.wav"
norm "$tmp/l.wav" $out/lightning.mp3

# Mandelbrot: a sharp glass crack, then a rustle of shards skittering and settling. No ringing.
ffmpeg -loglevel error -y -i $src/fs267889.mp3 -i $src/fs221536.mp3 -filter_complex "\
[0]atrim=0:0.14,afade=t=out:st=0.05:d=0.09,highpass=f=900,volume=1.3[crack];\
[1]atrim=0.25:1.6,asetpts=PTS-STARTPTS,highpass=f=500,afade=t=in:d=0.04,afade=t=out:st=0.8:d=0.55,volume=18,adelay=70[rustle];\
[crack][rustle]amix=inputs=2:normalize=0" "$tmp/m.wav"
norm "$tmp/m.wav" $out/mandelbrot.mp3

# Paint: two wet splats layered.
ffmpeg -loglevel error -y -i $src/fs719131.mp3 -i $src/fs495118.mp3 -filter_complex "\
[0]volume=1[a];[1]atrim=0.06:0.5,asetpts=PTS-STARTPTS,adelay=25,volume=0.8[b];[a][b]amix=inputs=2:normalize=0" "$tmp/p.wav"
norm "$tmp/p.wav" $out/paint.mp3

# Plume: long magic glitter + glass shimmer.
ffmpeg -loglevel error -y -i $src/fs211624.mp3 -i $src/fs361704.mp3 -filter_complex "\
[0]atrim=0.1:7.5,asetpts=PTS-STARTPTS,afade=t=in:d=0.2,afade=t=out:st=5:d=2.4[g];\
[1]atrim=0.5:6.5,asetpts=PTS-STARTPTS,volume=0.7,afade=t=out:st=4:d=2[s];[g][s]amix=inputs=2:normalize=0" "$tmp/pl.wav"
norm "$tmp/pl.wav" $out/plume.mp3

# Black hole: deep sub drop with a reversed sparkle whoosh sucking inward on top.
ffmpeg -loglevel error -y -i $src/fs879281.mp3 -i $src/fs877981.mp3 -filter_complex "\
[0]atrim=0:3.2,afade=t=out:st=2:d=1.2[sub];\
[1]atrim=0:1.6,areverse,highpass=f=400,volume=0.5,afade=t=in:d=0.3[suck];\
[sub][suck]amix=inputs=2:normalize=0" "$tmp/bh.wav"
norm "$tmp/bh.wav" $out/blackhole.mp3

# Pickup collected: spacey power-up blip.
ffmpeg -loglevel error -y -i $src/fs220173.mp3 -af "afade=t=out:st=0.7:d=0.3" "$tmp/pu.wav"
norm "$tmp/pu.wav" $out/pickup.mp3

# Upgrade lands on the gun: item pickup chime.
ffmpeg -loglevel error -y -i $src/fs735168.mp3 -af "atrim=0:1.5,afade=t=out:st=0.9:d=0.6" "$tmp/up.wav"
norm "$tmp/up.wav" $out/upgrade.mp3

# Beam hum: a 2 s slice of a tractor-beam loop (played looped / cut to the beam time in game).
ffmpeg -loglevel error -y -i $src/fs883865.mp3 -af "atrim=1:3,asetpts=PTS-STARTPTS" "$tmp/beam.wav"
norm "$tmp/beam.wav" $out/beam.mp3

# Voxel critter destroyed: crunchy 8-bit explosion.
ffmpeg -loglevel error -y -i $src/fs878324.mp3 -af "afade=t=out:st=0.8:d=0.4" "$tmp/cr.wav"
norm "$tmp/cr.wav" $out/critter.mp3

# Hurt (a critter reached you): heavy synth bass impact.
ffmpeg -loglevel error -y -i $src/fs475005.mp3 -af "atrim=0:1.6,afade=t=out:st=0.9:d=0.7" "$tmp/hurt.wav"
norm "$tmp/hurt.wav" $out/hurt.mp3

# Game over: retro game-over tune.
ffmpeg -loglevel error -y -i $src/fs533034.mp3 -af "afade=t=out:st=4.2:d=0.6" "$tmp/go.wav"
norm "$tmp/go.wav" $out/gameover.mp3

# Tier pulse (combo 3): a soft starry UI click, quiet and short.
ffmpeg -loglevel error -y -i $src/fs876009.mp3 -af "afade=t=out:st=0.5:d=0.5" "$tmp/tier.wav"
norm "$tmp/tier.wav" $out/tier.mp3

rm -rf "$tmp"
ls -la $out
