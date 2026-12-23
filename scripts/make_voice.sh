#!/usr/bin/env bash
# Generates the dreamy callouts with offline TTS, pitched up with chorus and an echo
# tail, packed into ONE audio sprite with fixed 3 s slots (one download):
#   slots 0..21:  "N combo"          for N = 5, 10, 15, 20, 30, 40, ... 200
#   slots 22..41: "N chain reaction" for N = 5, 10, 15, ... 100
#   slot  42:     "Stage cleared"
#   slot  43:     "Prepare for warp speed"
#   slots 44..46: "Victory achieved", "Game over", "New high score"
# (src/ui/callout.js has the same lists.)
# TTS: Piper with the public-domain LJSpeech voice (en_US-ljspeech-high, from
# huggingface.co/rhasspy/piper-voices). Set PIPER (piper binary) and VOICE (.onnx path).
# Fallback if PIPER is unset: espeak-ng with the MBROLA us1 voice.
# Output: public/audio/voice/callouts.ogg
set -euo pipefail
out="$(dirname "$0")/../public/audio/voice"
mkdir -p "$out"
tmp="$(mktemp -d)"
words() { # 1..999 -> English words
  python3 - "$1" <<'PY'
import sys
n = int(sys.argv[1])
ones = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
tens = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split()
def w(n):
    if n < 20: return ones[n]
    if n < 100: return tens[n // 10] + ("" if n % 10 == 0 else " " + ones[n % 10])
    return ones[n // 100] + " hundred" + ("" if n % 100 == 0 else " " + w(n % 100))
print(w(n))
PY
}
lines=()
for n in 5 10 15 20 $(seq 30 10 200); do lines+=("$(words "$n") combo."); done
for n in $(seq 5 5 100); do lines+=("$(words "$n") chain reaction."); done
lines+=("Stage cleared.")
lines+=("Prepare for warp speed.")
lines+=("Victory achieved.")
lines+=("Game over.")
lines+=("New high score!")
list="$tmp/list.txt"
: > "$list"
i=0
for text in "${lines[@]}"; do
  text="${text^}"
  if [ -n "${PIPER:-}" ]; then
    echo "$text" | "$PIPER" -m "$VOICE" --length-scale 1.05 -f "$tmp/raw$i.wav" >/dev/null 2>&1
    sr=22050
  else
    espeak-ng -v mb-us1 -s 115 -p 75 -w "$tmp/raw$i.wav" "$text"
    sr=16000
  fi
  # ~4 semitones up (rate trick), chorus + echo for a dreamy wash; padded/cut to exactly 3 s.
  ffmpeg -loglevel error -y -i "$tmp/raw$i.wav" -af "\
asetrate=$sr*1.26,aresample=44100,atempo=0.92,\
highpass=f=180,chorus=0.6:0.9:50|60|70:0.4|0.32|0.3:0.25|0.4|0.3:2|2.3|1.3,\
aecho=0.8:0.55:90|180|360:0.4|0.28|0.16,\
apad=whole_dur=3,afade=t=out:st=2.5:d=0.5,loudnorm=I=-16:TP=-1.5,aresample=44100" \
    -t 3 -ac 1 -c:a pcm_s16le "$tmp/v$i.wav"
  echo "file 'v$i.wav'" >> "$list"
  i=$((i + 1))
done
ffmpeg -loglevel error -y -f concat -safe 0 -i "$list" -c:a libopus -b:a 40k "$out/callouts.ogg"
rm -rf "$tmp"
echo "$i clips"; ls -la "$out"
