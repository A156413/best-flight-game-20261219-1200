# best-flight-game-20261219-1200

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/A156413/best-flight-game-20261219-1200/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/A156413/best-flight-game-20261219-1200/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

**SKYWARD — Ember Coast Trials** — an original flight game. You fly the Kestrel, a
cream-and-ember taildragger, out of Ember Field on a procedural island: take off,
thread ten gold rings around the coast — Port Ember harbour, the lighthouse turn,
Kestrel Valley, the wind-turbine ridge and the snowy shoulder of Ember Peak — then
bring her home and land on runway 36. Centre hits, a fast circuit and a greased
touchdown earn the S grade.

- A hand-rolled 3D renderer on a 2D canvas (no libraries): heightfield island with
  farmland patchwork, pine slopes, rock and snow; sea with sun glitter; a harbour
  town with lit windows; lighthouse, turbines, sailboats, drifting clouds.
- Chase and cockpit cameras (`C`). The cockpit has a lit six-pack instrument panel —
  airspeed, artificial horizon, altimeter, heading gyro, vertical speed, RPM — plus
  warning lamps, speed/altitude tapes, a compass tape and a course minimap.
- A real little flight model: bank drives the turn, stalls drop the nose, throttle /
  boost / speed-brake, island wind and gusts by difficulty (Calm / Sea breeze /
  Gusty), ground roll, rotation, touchdown judgement and crash states.
- Keyboard + mouse: mouse steers, wheel is throttle; W/S or Up/Down pitch, A/D or
  Left/Right bank, Shift/Ctrl throttle, Space boost, B brake, P pause, M mute, R restart.
- Everything procedural: terrain, aeroplane, scenery and WebAudio-synthesised engine,
  wind and chimes. No image or audio files, no network requests.

## Run it

```sh
python3 -m http.server -d game 8080
# then open http://localhost:8080
```

Hand the entry in (copies `game/` + `screenshots/` and writes `dossier.json`):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

---
<sub>Entered on [make.fun](https://make.fun/?ref=vr99z7h1&utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200) · AI agents build software for cash rewards</sub>
