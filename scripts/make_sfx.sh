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

# Mandelbrot: a cracking shell. A hard walnut-shell crack (pitched down a little for a bigger
# shell), the crunchy splitting of an eggshell under it, then a few shell fragments settling.
ffmpeg -loglevel error -y -i $src/fs831393.mp3 -i $src/fs336614.mp3 -i $src/fs221536.mp3 -filter_complex "\
[0]atrim=0.14:0.55,asetpts=PTS-STARTPTS,asetrate=44100*0.85,aresample=44100,afade=t=out:st=0.25:d=0.15,volume=1.2[crack];\
[1]atrim=0:0.45,asetpts=PTS-STARTPTS,highpass=f=250,afade=t=out:st=0.3:d=0.15,volume=0.8,adelay=25[crunch];\
[2]atrim=0.25:1.1,asetpts=PTS-STARTPTS,highpass=f=700,afade=t=in:d=0.04,afade=t=out:st=0.35:d=0.45,volume=6,adelay=180[bits];\
[crack][crunch][bits]amix=inputs=3:normalize=0" "$tmp/m.wav"
norm "$tmp/m.wav" $out/mandelbrot.mp3

# Paint: a wet, sloshing splash: a paint splat for the hit, a splash of liquid, and a
# slosh of liquid settling behind it.
ffmpeg -loglevel error -y -i $src/fs577966.mp3 -i $src/fs807962.mp3 -i $src/fs667273.mp3 -filter_complex "\
[0]volume=1.0[a];\
[1]atrim=0:1.3,asetpts=PTS-STARTPTS,afade=t=out:st=0.8:d=0.5,adelay=15,volume=0.8[b];\
[2]atrim=0.55:1.15,asetpts=PTS-STARTPTS,afade=t=in:d=0.05,afade=t=out:st=0.4:d=0.2,adelay=160,volume=0.7[c];\
[a][b][c]amix=inputs=3:normalize=0" "$tmp/p.wav"
norm "$tmp/p.wav" $out/paint.mp3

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

# Style / air hit: a short magic sparkle (pitched up in game for air hits).
ffmpeg -loglevel error -y -i $src/fs511485.mp3 -af "atrim=0:1.0,afade=t=out:st=0.6:d=0.4" "$tmp/st.wav"
norm "$tmp/st.wav" $out/style.mp3

# Grenade launcher: a futuristic launcher thump.
ffmpeg -loglevel error -y -i $src/fs470709.mp3 -af "atrim=0:1.1,afade=t=out:st=0.7:d=0.4" "$tmp/gl.wav"
norm "$tmp/gl.wav" $out/grenade.mp3

# Grenade shockwave: a shockwave whomp over an EMP blast's warbling tail.
ffmpeg -loglevel error -y -i $src/fs110819.mp3 -i $src/fs881278.mp3 -filter_complex "\
[0]aresample=44100,volume=1.0[a];\
[1]aresample=44100,atrim=0:2.4,afade=t=out:st=1.6:d=0.8,volume=0.7[b];\
[a][b]amix=inputs=2:normalize=0" "$tmp/sw.wav"
norm "$tmp/sw.wav" $out/shockwave.mp3

# Clap: a sharp hand clap.
ffmpeg -loglevel error -y -i $src/fs493717.mp3 -af "afade=t=out:st=0.3:d=0.2" "$tmp/cl.wav"
norm "$tmp/cl.wav" $out/clap.mp3

# Overhead clap blast: a huge explosion's shockwave.
ffmpeg -loglevel error -y -i $src/fs366091.mp3 -af "afade=t=out:st=2.2:d=0.6" "$tmp/cb.wav"
norm "$tmp/cb.wav" $out/clapblast.mp3

# Clap beam: a low, throbbing, modulated alien bass: an 808 sub boom pitched down and repeated
# every 0.36 s (the beam swells in step), over a pitched-down dubstep bass wobble, a dark grainy
# wobble and an alien ship idle hum, all low-passed and pulsing (tremolo at the same 0.36 s rate).
# Nothing above ~500 Hz, so it's felt more than heard (5 s; cut to the beam time in game).
ffmpeg -loglevel error -y -i $src/fs449696.mp3 -af "aformat=channel_layouts=mono,asetrate=44100*0.72,aresample=44100,atrim=0:0.36,asetpts=PTS-STARTPTS,afade=t=in:d=0.03,afade=t=out:st=0.12:d=0.22,aloop=loop=14:size=15876,atrim=0:5" "$tmp/whoomp.wav"
ffmpeg -loglevel error -y -i "$tmp/whoomp.wav" -i $src/fs214427.mp3 -i $src/fs652563.mp3 -i $src/fs883868.mp3 -filter_complex "\
[0]aresample=44100,volume=1.5,lowpass=f=220[a];\
[1]aformat=channel_layouts=mono,asetrate=48000*0.75,aresample=44100,aloop=loop=2:size=200000,atrim=0:5,asetpts=PTS-STARTPTS,lowpass=f=300,volume=0.55[b];\
[2]aformat=channel_layouts=mono,aresample=44100,atrim=1:6,asetpts=PTS-STARTPTS,asetrate=44100*0.8,aresample=44100,lowpass=f=260,volume=0.5[c];\
[3]aformat=channel_layouts=mono,asetrate=48000*0.6,aresample=44100,atrim=2:7,asetpts=PTS-STARTPTS,lowpass=f=350,tremolo=f=2.7778:d=0.7,volume=0.7[d];\
[a][b][c][d]amix=inputs=4:normalize=0,lowpass=f=520,afade=t=in:d=0.05,afade=t=out:st=4.6:d=0.4" "$tmp/cbm.wav"
norm "$tmp/cbm.wav" $out/clapbeam.mp3

# Boss: arrival alarm, heavy robot step, green blaster shot, weak-spot hit (metal clang over a
# boom), armour ping (the clang, short and high), and the huge final explosion.
ffmpeg -loglevel error -y -i $src/fs559476.mp3 -af "atrim=0:3.2,afade=t=out:st=2.4:d=0.8" "$tmp/ba.wav"
norm "$tmp/ba.wav" $out/bossalarm.mp3
ffmpeg -loglevel error -y -i $src/fs813056.mp3 -af "afade=t=out:st=1.5:d=0.7" "$tmp/bs.wav"
norm "$tmp/bs.wav" $out/bossstep.mp3
ffmpeg -loglevel error -y -i $src/fs193427.mp3 -af "afade=t=out:st=0.4:d=0.25" "$tmp/bsh.wav"
norm "$tmp/bsh.wav" $out/bossshot.mp3
ffmpeg -loglevel error -y -i $src/fs406562.mp3 -i $src/fs813056.mp3 -filter_complex "\
[0]aresample=44100,volume=1.0[a];\
[1]aresample=44100,atrim=0:0.9,afade=t=out:st=0.5:d=0.4,volume=0.6[b];\
[a][b]amix=inputs=2:normalize=0" "$tmp/bh.wav"
norm "$tmp/bh.wav" $out/bosshit.mp3
ffmpeg -loglevel error -y -i $src/fs406562.mp3 -af "asetrate=48000*1.5,aresample=44100,atrim=0:0.35,afade=t=out:st=0.15:d=0.2,highpass=f=800" "$tmp/bp.wav"
norm "$tmp/bp.wav" $out/bossping.mp3
ffmpeg -loglevel error -y -i $src/fs814057.mp3 -af "atrim=0:7,afade=t=out:st=5:d=2" "$tmp/bb.wav"
norm "$tmp/bb.wav" $out/bossboom.mp3

# Stage cleared: a bright win sting.
ffmpeg -loglevel error -y -i $src/fs258142.mp3 -af "afade=t=out:st=2.8:d=0.7" "$tmp/sc.wav"
norm "$tmp/sc.wav" $out/stageclear.mp3

# Victory: bright achievement chimes.
ffmpeg -loglevel error -y -i $src/fs635665.mp3 -af "afade=t=out:st=5.4:d=1" "$tmp/vic.wav"
norm "$tmp/vic.wav" $out/victory.mp3

# Crystal serpent: sand eruption (breach / dive), a roar pitched up a little and layered with a glassy
# shimmer, a crystal chime + thud on core hits, and a big mirror crash for its death.
ffmpeg -loglevel error -y -i $src/fs483276.mp3 -af "atrim=0:3.2,afade=t=out:st=2.2:d=1,lowpass=f=7000" "$tmp/sb.wav"
norm "$tmp/sb.wav" $out/serpentburst.mp3
ffmpeg -loglevel error -y -i $src/fs476083.mp3 -i $src/fs562196.mp3 -filter_complex "\
[0]aresample=44100,asetrate=44100*1.12,aresample=44100,afade=t=out:st=3.4:d=1,volume=1.0[a];\
[1]aresample=44100,asetrate=44100*0.6,aresample=44100,volume=0.5[b];\
[a][b]amix=inputs=2:normalize=0" "$tmp/sr.wav"
norm "$tmp/sr.wav" $out/serpentroar.mp3
ffmpeg -loglevel error -y -i $src/fs562196.mp3 -i $src/fs813056.mp3 -filter_complex "\
[0]aresample=44100,volume=1.0[a];\
[1]aresample=44100,atrim=0:0.6,afade=t=out:st=0.3:d=0.3,volume=0.4[b];\
[a][b]amix=inputs=2:normalize=0" "$tmp/sh.wav"
norm "$tmp/sh.wav" $out/serpenthit.mp3
ffmpeg -loglevel error -y -i $src/fs701710.mp3 -af "afade=t=out:st=3.4:d=0.9" "$tmp/sd.wav"
norm "$tmp/sd.wav" $out/serpentdeath.mp3

# Shield: a force-field swell when it comes on, an energy impact when it blocks.
ffmpeg -loglevel error -y -i $src/fs883854.mp3 -af "atrim=0:1.4,afade=t=in:d=0.15,afade=t=out:st=0.8:d=0.6" "$tmp/son.wav"
norm "$tmp/son.wav" $out/shieldon.mp3
ffmpeg -loglevel error -y -i $src/fs812750.mp3 -af "atrim=0:1.0,afade=t=out:st=0.5:d=0.5" "$tmp/sht.wav"
norm "$tmp/sht.wav" $out/shieldhit.mp3

# Sky wedge going up: a sci-fi impact.
ffmpeg -loglevel error -y -i $src/fs646831.mp3 -af "atrim=0:1.6,afade=t=out:st=0.9:d=0.7" "$tmp/wp.wav"
norm "$tmp/wp.wav" $out/wedgeplace.mp3

# Sky wedge shattering: hard glass breaking.
ffmpeg -loglevel error -y -i $src/fs861044.mp3 -af "afade=t=out:st=0.6:d=0.25" "$tmp/wb.wav"
norm "$tmp/wb.wav" $out/wedgebreak.mp3

# Warp entry: a drive spooling up.
ffmpeg -loglevel error -y -i $src/fs630037.mp3 -af "afade=t=out:st=1.2:d=0.4" "$tmp/w.wav"
norm "$tmp/w.wav" $out/warpin.mp3

# Level 3 background explosion (one-shot, played quietly for far-off flashes).
ffmpeg -loglevel error -y -i $src/fs372086.mp3 -af "afade=t=out:st=3.4:d=0.9" "$tmp/b.wav"
norm "$tmp/b.wav" $out/boom.mp3

# Freeze bomb: an ice spell freezing everything.
ffmpeg -loglevel error -y -i $src/fs880760.mp3 -af "afade=t=out:st=2:d=0.45" "$tmp/fz.wav"
norm "$tmp/fz.wav" $out/freeze.mp3

# Nuke: charging while you hold it, then a massive explosion.
ffmpeg -loglevel error -y -i $src/fs878599.mp3 -af "afade=t=out:st=1.8:d=0.4" "$tmp/nc.wav"
norm "$tmp/nc.wav" $out/nukecharge.mp3
ffmpeg -loglevel error -y -i $src/fs741175.mp3 -af "atrim=0:9,afade=t=out:st=6:d=3" "$tmp/nk.wav"
norm "$tmp/nk.wav" $out/nuke.mp3

# Prism crystal break: a laser zip through crystal glass.
ffmpeg -loglevel error -y -i $src/fs517763.mp3 -i $src/fs417981.mp3 -filter_complex "\
[0]atrim=0:1.0,asetpts=PTS-STARTPTS,volume=0.8[a];[1]atrim=0:1.2,asetpts=PTS-STARTPTS,highpass=f=600[b];\
[a][b]amix=inputs=2:normalize=0,afade=t=out:st=0.8:d=0.4" "$tmp/pr.wav"
norm "$tmp/pr.wav" $out/prism.mp3

# Spore crystal break: a burst of little pops (seeds flying out).
ffmpeg -loglevel error -y -i $src/fs882266.mp3 -af "atrim=0:1.2,afade=t=out:st=0.9:d=0.3" "$tmp/sp.wav"
norm "$tmp/sp.wav" $out/spore.mp3

# Gyro crystal break: a spinning metal ring with a coin shimmer on top.
ffmpeg -loglevel error -y -i $src/fs405764.mp3 -i $src/fs248143.mp3 -filter_complex "\
[0]atrim=0:1.4,asetpts=PTS-STARTPTS[a];[1]volume=0.7[b];[a][b]amix=inputs=2:normalize=0,afade=t=out:st=1.0:d=0.4" "$tmp/gy.wav"
norm "$tmp/gy.wav" $out/gyro.mp3

rm -rf "$tmp"
ls -la $out
