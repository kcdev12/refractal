#!/usr/bin/env bash
# Generates the dreamy combo callouts ("combo seven", ...) with offline TTS, pitched up
# with chorus and an echo tail, then packs them into ONE audio sprite with fixed
# 2.5 s slots: "combo N" starts at (N - 5) * 2.5 s, for N = 5..120 (one download).
# TTS: Piper with the public-domain LJSpeech voice (en_US-ljspeech-high, from
# huggingface.co/rhasspy/piper-voices). Set PIPER (piper binary) and VOICE (.onnx path).
# Fallback if PIPER is unset: espeak-ng with the MBROLA us1 voice.
# Output: public/audio/voice/combos.ogg
set -euo pipefail
out="$(dirname "$0")/../public/audio/voice"
mkdir -p "$out"
tmp="$(mktemp -d)"
words() { # 5..120 -> English words
  python3 - "$1" <<'EOF'
import sys
n = int(sys.argv[1])
ones = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
tens = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split()
def w(n):
    if n < 20: return ones[n]
    if n < 100: return tens[n // 10] + ("" if n % 10 == 0 else " " + ones[n % 10])
    return "one hundred" + ("" if n == 100 else " " + w(n - 100))
print(w(n))
EOF
}
list="$tmp/list.txt"
: > "$list"
for n in $(seq 5 120); do
  text="Combo $(words "$n")."
  if [ -n "${PIPER:-}" ]; then
    echo "$text" | "$PIPER" -m "$VOICE" --length-scale 1.1 -f "$tmp/raw$n.wav" >/dev/null 2>&1
    sr=22050
  else
    espeak-ng -v mb-us1 -s 115 -p 75 -w "$tmp/raw$n.wav" "$text"
    sr=16000
  fi
  # ~4 semitones up (rate trick), chorus + echo for a dreamy wash; padded/cut to exactly 2.5 s.
  ffmpeg -loglevel error -y -i "$tmp/raw$n.wav" -af "\
asetrate=$sr*1.26,aresample=44100,atempo=0.9,\
highpass=f=180,chorus=0.6:0.9:50|60|70:0.4|0.32|0.3:0.25|0.4|0.3:2|2.3|1.3,\
aecho=0.8:0.55:90|180|360:0.4|0.28|0.16,\
apad=whole_dur=2.5,afade=t=out:st=2.0:d=0.5,loudnorm=I=-16:TP=-1.5,aresample=44100" \
    -t 2.5 -ac 1 -c:a pcm_s16le "$tmp/v$n.wav"
  echo "file 'v$n.wav'" >> "$list"
done
ffmpeg -loglevel error -y -f concat -safe 0 -i "$list" -c:a libopus -b:a 40k "$out/combos.ogg"
rm -rf "$tmp"
ls -la "$out"
