# Credits

## Textures
Planet and ring maps in `public/textures/` (2k_saturn.jpg, 2k_saturn_ring_alpha.png, 2k_neptune.jpg,
2k_moon.jpg, 2k_mars.jpg) are by **Solar System Scope** (https://www.solarsystemscope.com/textures/),
licensed **CC BY 4.0** (https://creativecommons.org/licenses/by/4.0/).

## Sound effects
All CC0 (Creative Commons 0, public domain) from Freesound. Source files (Freesound HQ previews) are in
`assets/audiosource/`; `scripts/make_sfx.sh` trims, layers and normalises them into `public/audio/sfx/`.

| File | Freesound sound | Author | Used in |
|---|---|---|---|
| fs267889.mp3 | [Breaking-Glass.wav](https://freesound.org/s/267889/) | wjl | gun (crack), mandelbrot break (crack) |
| fs351429.mp3 | [Gun, Laser, Single Shot, Sci Fi](https://freesound.org/s/351429/) | Kinoton | gun (laser body) |
| fs879786.mp3 | [Glass Ping Notification](https://freesound.org/s/879786/) | Qvantor | gun (shimmer ring) |
| fs750682.mp3 | [Firework Crackle](https://freesound.org/s/750682/) | LukaCafuka | lightning break |
| fs877981.mp3 | [Whoosh Magic Sparkle](https://freesound.org/s/877981/) | Qvantor | black hole well (reversed) |
| fs719131.mp3 | [Splat 3](https://freesound.org/s/719131/) | sebastientate | paint break |
| fs495118.mp3 | [Wet Splat 1](https://freesound.org/s/495118/) | nebulasnails | paint break |
| fs211624.mp3 | [Magic Wand Glitter](https://freesound.org/s/211624/) | qubodup | sky-clear plume |
| fs361704.mp3 | [Shimmer glass](https://freesound.org/s/361704/) | Dasgoat | sky-clear plume |
| fs221536.mp3 | [Glass Shards 2](https://freesound.org/s/221536/) | unfa | mandelbrot break (shards rustling) |
| fs876009.mp3 | [Starry_UI_Click_62](https://freesound.org/s/876009/) | SignatureSoundsOrg | combo-3 tier pulse |
| fs879281.mp3 | [Sub Drop](https://freesound.org/s/879281/) | Qvantor | black hole well (plus fs877981 reversed) |
| fs220173.mp3 | [Spacey 1up/Power up](https://freesound.org/s/220173/) | GameAudio | pickup collected |
| fs735168.mp3 | [Item Pickup Chime](https://freesound.org/s/735168/) | Irolan | gun upgrade lands |
| fs883865.mp3 | [UFO Tractor Beam Loop](https://freesound.org/s/883865/) | Qvantor | beam hum |
| fs878324.mp3 | [8-Bit Explosion](https://freesound.org/s/878324/) | Qvantor | voxel critter destroyed |
| fs475005.mp3 | [Synth Bass Drop Impact](https://freesound.org/s/475005/) | AlexLane | hurt (critter reached you) |
| fs533034.mp3 | [8-bit Game Over Sound/Tune](https://freesound.org/s/533034/) | EVRetro | game over |

## Music
`public/audio/music/ambient.ogg` is built by `scripts/make_music.sh` from
[Remove Control Pad [F Major]](https://freesound.org/s/588181/) by deadrobotmusic (CC0), source in
`assets/audiosource/fs588181.mp3`: the steady middle section, tail crossfaded into its head for a
seamless loop.

## Voice
Combo callouts in `public/audio/voice/` were generated offline with Piper TTS using the
`en_US-ljspeech-high` voice (trained on the public-domain LJ Speech dataset), then pitched up and given
chorus and echo with ffmpeg (`scripts/make_voice.sh`).
