# Harbour Lights Grand Prix — a top-down circuit racer

[![Make.fun competition](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/c/best-racing-game-20261202-2000)
[![Rank](https://make.fun/badge/best-racing-game-20261202-2000/wasu-tenan/best-racing-game/rank.svg)](https://make.fun/c/best-racing-game-20261202-2000)
[![Reward](https://make.fun/badge/best-racing-game-20261202-2000/wasu-tenan/best-racing-game/reward.svg)](https://make.fun/c/best-racing-game-20261202-2000)

An original 2D top-down circuit racer in plain HTML/CSS/JS — no network, no
build step, no assets. Open `game/index.html` in a desktop browser and race.

**The game:** 3 laps around a harbour-front circuit — a long straight, a
hairpin, a fast right side, a top carousel and left-hand S-curves. You are car
#7 (yellow), starting P6 against five AI rivals, each with its own colour,
silhouette, top speed and handling. Brake before the corners, drift the
carousel, mind the kerbs: off the road you lose half your pace.

- Countdown start with lights, chequered finish line, results table
- Lap counter, live position, speed readout, best/last lap times, minimap
- Drift smoke, tyre sparks, off-track dust, speed lines, engine + skid audio
- Chase camera or full-circuit overview (C), pause (P), restart (R), mute (M)
- Keyboard (arrows / WASD) and mouse (menus, camera, sound buttons)

**Files:** `game/index.html` + `game/styles.css` + `game/js/` — `track.js`
(circuit geometry and lap logic), `cars.js` (physics and AI drivers),
`particles.js` (smoke, sparks, dust), `audio.js` (WebAudio sounds), `hud.js`
(readouts, minimap, overlays), `game.js` (loop, input, camera, rendering).

**Hand-in:** `main.ts` copies `game/` and `screenshots/` to the output
directory and writes `dossier.json` with `buildDossier` from
`vendor/makefun-game.ts` (the kit's file, unchanged).

## License

MIT — see [LICENSE](LICENSE).
