#!/usr/bin/env bash
# Generates the dreamy tier callouts ("three combo", ...) with offline TTS, then
# pitches them up with chorus and a long echo tail.
# TTS: Piper with the public-domain LJSpeech voice (en_US-ljspeech-high, from
# huggingface.co/rhasspy/piper-voices). Set PIPER (piper binary) and VOICE (.onnx path).
# Fallback if PIPER is unset: espeak-ng with the MBROLA us1 voice.
# Output: public/audio/voice/combo_<n>.mp3
set -euo pipefail
out="$(dirname "$0")/../public/audio/voice"
mkdir -p "$out"
tmp="$(mktemp -d)"
declare -A words=([3]=three [5]=five [10]=ten [15]=fifteen [20]=twenty [30]=thirty [40]=forty
  [50]=fifty [60]=sixty [70]=seventy [80]=eighty [90]=ninety [100]="one hundred")
for n in "${!words[@]}"; do
  if [ -n "${PIPER:-}" ]; then
    echo "${words[$n]} combo." | "$PIPER" -m "$VOICE" --length-scale 1.15 -f "$tmp/$n.wav" >/dev/null 2>&1
    sr=22050
  else
    espeak-ng -v mb-us1 -s 115 -p 75 -w "$tmp/$n.wav" "${words[$n]} combo"
    sr=16000
  fi
  # ~4 semitones up (rate trick), slowed a touch, chorus + long echo for a dreamy wash.
  ffmpeg -loglevel error -y -i "$tmp/$n.wav" -af "\
asetrate=$sr*1.26,aresample=44100,atempo=0.88,\
highpass=f=180,chorus=0.6:0.9:50|60|70:0.4|0.32|0.3:0.25|0.4|0.3:2|2.3|1.3,\
aecho=0.8:0.6:90|180|360|720:0.45|0.32|0.22|0.12,\
apad=pad_dur=0.8,afade=t=out:st=2.2:d=0.8,loudnorm=I=-16:TP=-1.5" \
    -t 3 -ac 1 -b:a 96k "$out/combo_$n.mp3"
done
rm -rf "$tmp"
ls "$out"
