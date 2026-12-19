// SKYWARD — Ember Coast Trials. Game state, flight model and input.
// A complete little flight game: take off, thread ten rings around the
// island, land back on runway 36. Keyboard + mouse, chase or cockpit camera,
// synthesised sound, no assets and no network.

import { makeRenderer, basis } from './render.js';
import { makeHud } from './hud.js';
import { terrainHeight, isRunway, COURSE, RUNWAY } from './world.js';
import { initAudio, updateEngine, stopEngine, sfx, toggleMute, isMuted } from './audio.js';

const canvas = document.getElementById('game');
const renderer = makeRenderer(canvas);
const hud = makeHud(canvas);

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

const DIFFICULTY = {
  calm: { wind: 1.5, gust: 0.4, mult: 1, label: 'Calm' },
  breeze: { wind: 5, gust: 1.6, mult: 1.25, label: 'Sea breeze' },
  gusty: { wind: 9, gust: 3.6, mult: 1.5, label: 'Gusty' },
};

const state = {
  phase: 'menu', // menu | help | playing | paused | crashed | finished
  camMode: 'chase',
  difficulty: 'breeze',
  plane: { x: 0, y: 320, z: -900, heading: 0.5, pitch: 0.02, roll: -0.3 },
  speed: 56, // m/s
  throttle: 0.72,
  onGround: false,
  gearDown: true,
  propAngle: 0.6,
  time: 0,
  now: 0,
  elapsed: 0,
  score: 0,
  ringsPassed: 0,
  centreHits: 0,
  nextRing: 0,
  passed: new Set(),
  message: null,
  warnings: { stall: false, terrain: false },
  mouse: { x: -999, y: -999 },
  muted: false,
  best: loadBest(),
  result: null,
  // derived each frame for the HUD
  speedKmh: 0, altM: 0, vsi: 0, headingDeg: 0, rpm: 0,
};

let prevPos = { ...state.plane };
let prevY = state.plane.y;
let demoAngle = 2.4;
let stallWarnedAt = -9;
let touchdown = null; // {vsi, speed} of the final landing

function loadBest() {
  try {
    const raw = localStorage.getItem('skyward-best');
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
function saveBest(best) {
  try { localStorage.setItem('skyward-best', JSON.stringify(best)); } catch { /* private mode */ }
}

function say(text, seconds = 2.6, colour = '#ffd98a') {
  state.message = { text, until: state.now + seconds, colour };
}

function resetTrial() {
  state.plane = {
    x: RUNWAY.start.x, y: RUNWAY.elevation + 3.2, z: RUNWAY.start.z,
    heading: 0, pitch: 0, roll: 0,
  };
  state.speed = 0;
  state.throttle = 0;
  state.onGround = true;
  state.elapsed = 0;
  state.score = 0;
  state.ringsPassed = 0;
  state.centreHits = 0;
  state.nextRing = 0;
  state.passed = new Set();
  state.result = null;
  touchdown = null;
  prevPos = { ...state.plane };
  prevY = state.plane.y;
}

function startTrial() {
  resetTrial();
  state.phase = 'playing';
  say('Full throttle (Shift) — rotate at 105 km/h', 4.2);
  sfx('click');
}

function toMenu() {
  state.phase = 'menu';
  stopEngine();
  sfx('click');
}

// --- input ---------------------------------------------------------------------
const keys = new Set();
let mouseSteer = false;

window.addEventListener('keydown', (e) => {
  initAudio();
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (e.repeat) return;
  keys.add(k);
  mouseSteer = false;
  if (k === 'c' && (state.phase === 'playing' || state.phase === 'menu')) {
    state.camMode = state.camMode === 'chase' ? 'cockpit' : 'chase';
    say(state.camMode === 'cockpit' ? 'Cockpit view' : 'Chase view', 1.4);
  } else if (k === 'm') {
    state.muted = toggleMute();
    say(state.muted ? 'Sound off' : 'Sound on', 1.2);
  } else if ((k === 'p' || k === 'escape') && state.phase === 'playing') {
    state.phase = 'paused'; stopEngine();
  } else if ((k === 'p' || k === 'escape') && state.phase === 'paused') {
    state.phase = 'playing';
  } else if (k === 'escape' && state.phase === 'help') {
    state.phase = 'menu';
  } else if (k === 'enter' && state.phase === 'menu') {
    startTrial();
  } else if (k === 'r' && ['playing', 'paused', 'crashed', 'finished'].includes(state.phase)) {
    startTrial();
  } else if (k === 'h' && state.phase === 'menu') {
    state.phase = 'help';
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());

canvas.addEventListener('mousemove', (e) => {
  state.mouse.x = e.clientX;
  state.mouse.y = e.clientY;
  if (state.phase === 'playing') mouseSteer = true;
});
canvas.addEventListener('wheel', (e) => {
  if (state.phase !== 'playing') return;
  e.preventDefault();
  state.throttle = clamp(state.throttle - Math.sign(e.deltaY) * 0.06, 0, 1);
}, { passive: false });

canvas.addEventListener('click', (e) => {
  initAudio();
  const hit = hud.buttons().find((b) =>
    e.clientX >= b.x && e.clientX <= b.x + b.w && e.clientY >= b.y && e.clientY <= b.y + b.h);
  if (!hit) return;
  if (hit.id === 'start' || hit.id === 'again' || hit.id === 'restart') startTrial();
  else if (hit.id === 'help') { state.phase = 'help'; sfx('click'); }
  else if (hit.id === 'back' || hit.id === 'menu') toMenu();
  else if (hit.id === 'resume') { state.phase = 'playing'; sfx('click'); }
  else if (hit.id.startsWith('diff:')) {
    state.difficulty = hit.id.slice(5);
    sfx('click');
  }
});

// --- flight model ----------------------------------------------------------------
function readControls() {
  let pitchIn = 0, rollIn = 0;
  // Stick convention: pull (S / Down) raises the nose, push (W / Up) lowers it.
  if (keys.has('s') || keys.has('arrowdown')) pitchIn += 1;
  if (keys.has('w') || keys.has('arrowup')) pitchIn -= 1;
  if (keys.has('a') || keys.has('arrowleft')) rollIn -= 1;
  if (keys.has('d') || keys.has('arrowright')) rollIn += 1;
  if (mouseSteer && pitchIn === 0 && rollIn === 0) {
    const dx = (state.mouse.x / window.innerWidth - 0.5) * 2;
    const dy = (state.mouse.y / window.innerHeight - 0.5) * 2;
    rollIn = clamp(dx * 1.6, -1, 1);
    pitchIn = clamp(-dy * 1.5, -1, 1); // mouse up = climb (arcade feel)
    if (Math.abs(rollIn) < 0.08) rollIn = 0;
    if (Math.abs(pitchIn) < 0.08) pitchIn = 0;
  }
  if (keys.has('shift')) state.throttle = clamp(state.throttle + 0.55 * lastDt, 0, 1);
  if (keys.has('control')) state.throttle = clamp(state.throttle - 0.55 * lastDt, 0, 1);
  return {
    pitchIn, rollIn,
    boost: keys.has(' '),
    brake: keys.has('b'),
  };
}

const STALL_SPEED = 23; // m/s ≈ 83 km/h

function stepFlight(dt) {
  const p = state.plane;
  const ctl = readControls();
  const diff = DIFFICULTY[state.difficulty];
  prevPos = { x: p.x, y: p.y, z: p.z };
  prevY = p.y;

  // Engine & drag. Boost is a short over-rev; brake is a speed brake / wheel brake.
  const thrust = state.throttle * 11.5 + (ctl.boost ? 3.2 : 0);
  const drag = 0.00215 * state.speed * state.speed + (ctl.brake ? state.speed * 0.055 : 0);
  const gravityAlong = 9.81 * Math.sin(p.pitch) * (state.onGround ? 0 : 0.92);
  const rolling = state.onGround ? 0.55 + (ctl.brake ? 4.5 : 0) : 0;
  state.speed = clamp(state.speed + (thrust - drag - gravityAlong - rolling) * dt, 0, 92);

  const stalled = !state.onGround && state.speed < STALL_SPEED;
  state.warnings.stall = stalled;
  if (stalled && state.now - stallWarnedAt > 2.4) {
    stallWarnedAt = state.now;
    sfx('warn');
    say('STALL — nose down, add power!', 2.0, '#ff8a7a');
  }

  if (state.onGround) {
    // Ground roll: rudder steering, rotate only with flying speed.
    p.heading += ctl.rollIn * clamp(state.speed / 26, 0, 1) * 0.34 * dt;
    p.roll = lerp(p.roll, 0, dt * 6);
    const canRotate = state.speed > 27;
    p.pitch = lerp(p.pitch, canRotate ? clamp(ctl.pitchIn, 0, 1) * 0.24 : 0, dt * 3.2);
    const groundY = Math.max(terrainHeight(p.x, p.z), 0) + 3.2;
    p.y = groundY;
    if ((p.pitch > 0.07 && state.speed > 29) || state.speed > 44) {
      state.onGround = false;
      if (state.elapsed < 2) say('Airborne! Climb to ring 1', 3);
      else if (state.nextRing >= COURSE.length) say('Back in the air — land to finish', 3);
    }
  } else {
    // Bank drives the turn, as in a real aeroplane.
    const authority = clamp(state.speed / 34, 0.35, 1.15) * (stalled ? 0.45 : 1);
    const targetRoll = ctl.rollIn * 1.08;
    p.roll += clamp(targetRoll - p.roll, -1.9 * dt * authority, 1.9 * dt * authority);
    if (ctl.rollIn === 0) p.roll = lerp(p.roll, 0, dt * 0.85); // gentle self-level
    const turnRate = (9.81 * Math.tan(clamp(p.roll, -1.15, 1.15))) / Math.max(24, state.speed);
    p.heading = wrapAngle(p.heading + turnRate * dt);

    p.pitch += ctl.pitchIn * 0.52 * authority * dt;
    if (ctl.pitchIn === 0) p.pitch = lerp(p.pitch, clamp(p.pitch, -0.12, 0.1), dt * 0.35);
    if (stalled) p.pitch = lerp(p.pitch, -0.3, dt * 1.6); // nose drops on its own
    p.pitch = clamp(p.pitch, -0.68, 0.78);
  }

  // Velocity along the nose, plus stall sink and the island wind.
  const b = basis(p.heading, p.pitch, 0);
  const sink = stalled ? (STALL_SPEED - state.speed) * 0.55 : 0;
  const gust = Math.sin(state.time * 0.9) * Math.cos(state.time * 0.37) * diff.gust;
  const windX = -diff.wind * 0.8 + gust;
  const windZ = diff.wind * 0.35 + Math.cos(state.time * 0.53) * diff.gust * 0.6;
  const liftSink = state.onGround ? 0 : sink;
  p.x += (b.f.x * state.speed + (state.onGround ? 0 : windX)) * dt;
  p.z += (b.f.z * state.speed + (state.onGround ? 0 : windZ)) * dt;
  if (!state.onGround) p.y += (b.f.y * state.speed - liftSink) * dt;
  // Gusts nudge the wings in rough air.
  if (!state.onGround && diff.gust > 1) {
    p.roll += Math.sin(state.time * 2.3) * diff.gust * 0.012 * dt * 8;
  }
  p.y = Math.min(p.y, 2400);

  checkRing();
  checkGroundContact();
  updateWarnings();
}

function checkRing() {
  if (state.nextRing >= COURSE.length || state.onGround) return;
  const ring = COURSE[state.nextRing];
  const p = state.plane;
  const d0 = (prevPos.x - ring.x) * ring.dir.x + (prevPos.y - ring.y) * ring.dir.y +
    (prevPos.z - ring.z) * ring.dir.z;
  const d1 = (p.x - ring.x) * ring.dir.x + (p.y - ring.y) * ring.dir.y +
    (p.z - ring.z) * ring.dir.z;
  if (!(d0 < 0 && d1 >= 0)) return;
  const t = d0 / (d0 - d1);
  const cx = lerp(prevPos.x, p.x, t), cy = lerp(prevPos.y, p.y, t), cz = lerp(prevPos.z, p.z, t);
  const offCentre = Math.hypot(cx - ring.x, cy - ring.y, cz - ring.z);
  if (offCentre > ring.radius) {
    say(`Missed ring ${state.nextRing + 1} — circle back through it`, 2.8, '#ffb62c');
    sfx('warn');
    return;
  }
  const centreBonus = Math.round(500 * Math.max(0, 1 - offCentre / ring.radius));
  const gained = 1000 + centreBonus;
  state.score += gained;
  state.ringsPassed += 1;
  if (offCentre < 11) state.centreHits += 1;
  state.passed.add(state.nextRing);
  state.nextRing += 1;
  if (state.nextRing >= COURSE.length) {
    say(`Final ring clear! +${gained} — land on runway 36`, 4);
    sfx('centre');
  } else if (offCentre < 11) {
    say(`Centre hit! Ring ${state.ringsPassed} clear · +${gained}`, 2.6, '#a7f3b8');
    sfx('centre');
  } else {
    say(`Ring ${state.ringsPassed} clear · +${gained}`, 2.4);
    sfx('ring');
  }
}

function crash(reason) {
  state.phase = 'crashed';
  stopEngine();
  sfx('crash');
  const mm = String(Math.floor(state.elapsed / 60)).padStart(2, '0');
  const ss = String(Math.floor(state.elapsed % 60)).padStart(2, '0');
  state.result = {
    reason,
    rows: [
      ['Rings cleared', `${state.ringsPassed} / ${COURSE.length}`],
      ['Centre hits', String(state.centreHits)],
      ['Time', `${mm}:${ss}`],
      ['Score', String(state.score)],
      ['Conditions', DIFFICULTY[state.difficulty].label],
    ],
  };
}

function finishTrial() {
  const diff = DIFFICULTY[state.difficulty];
  const timeBonus = Math.max(0, Math.round(6500 - state.elapsed * 13));
  const smooth = touchdown
    ? Math.round(clamp(1500 - Math.abs(touchdown.vsi) * 260 - Math.max(0, touchdown.speed - 33) * 45, 150, 1500))
    : 600;
  const subtotal = state.score + timeBonus + smooth;
  const total = Math.round(subtotal * diff.mult);
  const grade = total >= 20500 ? 'S' : total >= 17500 ? 'A' : total >= 14500 ? 'B' : total >= 11000 ? 'C' : 'D';
  const mm = String(Math.floor(state.elapsed / 60)).padStart(2, '0');
  const ss = String(Math.floor(state.elapsed % 60)).padStart(2, '0');
  state.score = total;
  state.phase = 'finished';
  stopEngine();
  sfx('fanfare');
  state.result = {
    grade,
    line: grade === 'S' ? 'A flawless circuit of Ember Coast.'
      : grade === 'A' ? 'Superb flying, Kestrel pilot.'
      : 'Home safe on runway 36. Well flown.',
    rows: [
      ['Rings + centre bonuses', String(subtotal - timeBonus - smooth)],
      ['Time bonus', `+${timeBonus}  (${mm}:${ss})`],
      ['Landing', `+${smooth}`],
      [`Conditions ×${diff.mult}`, DIFFICULTY[state.difficulty].label],
      ['TOTAL', String(total)],
    ],
  };
  if (!state.best || total > state.best.score) {
    state.best = { score: total, time: `${mm}:${ss}`, grade };
    saveBest(state.best);
  }
}

function checkGroundContact() {
  const p = state.plane;
  const groundH = terrainHeight(p.x, p.z);
  const groundY = Math.max(groundH, 0) + 3.2;
  if (state.onGround) {
    // Rolling off the field into rough ground at speed ends the trial.
    if (!isRunway(p.x, p.z) && Math.abs(p.x) > 320 && state.speed > 20 && groundH > 26) {
      crash('You ran off the field into the rough.');
    }
    if (groundH < 0.5 && state.speed > 6) crash('You rolled into the sea.');
    return;
  }
  if (p.y > groundY) return;

  const vsi = state.vsi;
  const onStrip = isRunway(p.x, p.z);
  const aligned = Math.min(Math.abs(wrapAngle(p.heading)), Math.abs(wrapAngle(p.heading - Math.PI))) < 0.38;
  p.y = groundY;

  if (groundH < 0.5) { crash('Ditched in the bay. The Kestrel does not float.'); return; }
  if (vsi < -7.5) { crash(`You slammed in at ${Math.abs(vsi).toFixed(1)} m/s sink.`); return; }
  if (Math.abs(p.roll) > 0.55) { crash('A wingtip dug in and she cartwheeled.'); return; }
  if (!onStrip && state.speed > 34) { crash('Too fast for a field landing — she nosed over.'); return; }
  if (onStrip && !aligned && state.speed > 30) { crash('Sideways across the strip at speed.'); return; }

  // A landing she can walk away from.
  state.onGround = true;
  p.pitch = Math.min(p.pitch, 0.03);
  p.roll = 0;
  touchdown = { vsi, speed: state.speed };
  sfx('touchdown');
  if (onStrip && state.nextRing >= COURSE.length) {
    say('Touchdown! Roll out and brake (B)', 3.4, '#a7f3b8');
    // Finish once she has slowed to taxi speed (checked in the main loop).
    state.landingRollout = true;
  } else if (onStrip) {
    say('Landed early — take off again to finish the rings', 3.6, '#ffb62c');
  } else {
    say('Rough field landing! Throttle up to fly again', 3.6, '#ffb62c');
  }
}

function updateWarnings() {
  const p = state.plane;
  const agl = p.y - Math.max(terrainHeight(p.x, p.z), 0);
  const ahead = {
    x: p.x + Math.sin(p.heading) * state.speed * 4,
    z: p.z + Math.cos(p.heading) * state.speed * 4,
  };
  const aheadH = Math.max(terrainHeight(ahead.x, ahead.z), 0);
  state.warnings.terrain = !state.onGround &&
    ((agl < 60 && state.vsi < -2.5) || (p.y - aheadH < 42 && state.speed > 30));
}

// --- menu demo flight -------------------------------------------------------------
function stepDemo(dt) {
  demoAngle += dt * 0.045;
  const radius = 2350;
  const cx = Math.sin(demoAngle) * radius;
  const cz = 500 + Math.cos(demoAngle) * radius;
  const p = state.plane;
  p.x = cx; p.z = cz;
  p.y = 340 + Math.sin(state.time * 0.24) * 55;
  p.heading = wrapAngle(demoAngle + Math.PI); // tangent to the circuit
  p.pitch = Math.cos(state.time * 0.24) * 0.045;
  p.roll = -0.34 + Math.sin(state.time * 0.4) * 0.07;
  state.speed = 57;
  state.throttle = 0.72;
  state.warnings.stall = false;
  state.warnings.terrain = false;
}

// --- screenshot poses (?shot=…) -----------------------------------------------------
// Deterministic frozen poses so screenshots are real renders of this code.
function applyShot(name) {
  const poses = {
    chase: {
      plane: { x: 2280, y: 212, z: -620, heading: Math.atan2(1900 - 2280, -1050 + 620), pitch: -0.03, roll: 0.34 },
      camMode: 'chase', speed: 57, throttle: 0.74, nextRing: 4, elapsed: 187, score: 4680,
      message: 'Ring 5 — the lighthouse turn',
    },
    cockpit: {
      plane: { x: 8, y: 104, z: -1380, heading: 0.015, pitch: -0.075, roll: 0.05 },
      camMode: 'cockpit', speed: 34, throttle: 0.34, nextRing: 10, elapsed: 402, score: 12480,
      message: 'Final approach — runway 36 ahead',
    },
    coast: {
      plane: { x: 1420, y: 262, z: -1620, heading: Math.atan2(700 - 1420, -1850 + 1620), pitch: 0.02, roll: -0.52 },
      camMode: 'chase', speed: 61, throttle: 0.8, nextRing: 5, elapsed: 238, score: 6030,
      message: 'Ring 6 — south coast run',
    },
    landing: {
      plane: { x: -26, y: 42, z: -880, heading: 0.03, pitch: 0.025, roll: 0.1 },
      camMode: 'chase', speed: 36, throttle: 0.3, nextRing: 10, elapsed: 431, score: 13120,
      message: 'Over the fence — flare gently',
    },
    title: {
      plane: { x: 1500, y: 330, z: -1900, heading: -0.7, pitch: 0.02, roll: -0.3 },
      camMode: 'chase', speed: 57, throttle: 0.72, nextRing: 0, elapsed: 0, score: 0,
      menu: true,
    },
  };
  const pose = poses[name];
  if (!pose) return false;
  state.plane = { ...pose.plane };
  state.camMode = pose.camMode;
  state.speed = pose.speed;
  state.throttle = pose.throttle;
  state.nextRing = pose.nextRing;
  state.ringsPassed = Math.min(pose.nextRing, COURSE.length);
  state.passed = new Set([...Array(state.ringsPassed).keys()]);
  state.centreHits = 3;
  state.elapsed = pose.elapsed;
  state.score = pose.score;
  state.onGround = false;
  state.phase = pose.menu ? 'menu' : 'playing';
  state.time = 41.7;
  state.propAngle = 0.85;
  state.frozen = true;
  if (pose.message) say(pose.message, 9999);
  return true;
}

// --- main loop -----------------------------------------------------------------------
let lastDt = 1 / 60;
let lastStamp = performance.now();
const shotName = new URLSearchParams(location.search).get('shot');
const shotMode = shotName ? applyShot(shotName) : false;

function frame(stamp) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (stamp - lastStamp) / 1000);
  lastStamp = stamp;
  if (dt <= 0) dt = 1 / 60;
  lastDt = dt;

  if (!state.frozen) {
    state.time += dt;
    state.now += dt;
    if (state.phase === 'playing') {
      state.elapsed += dt;
      // Two physics substeps keep ring-crossing and touchdown detection honest.
      stepFlight(dt / 2);
      if (state.phase === 'playing') stepFlight(dt / 2);
      if (state.landingRollout && state.onGround && state.speed < 9) {
        state.landingRollout = false;
        finishTrial();
      }
      state.propAngle += dt * (4 + state.throttle * 46);
      updateEngine(state.rpm, state.speedKmh, state.throttle > 0.02 || !state.onGround);
    } else if (state.phase === 'menu' || state.phase === 'help') {
      stepDemo(dt);
      state.propAngle += dt * 34;
    } else if (state.phase === 'crashed' || state.phase === 'finished') {
      state.propAngle += dt * 2;
    }
  }

  // Derived instrument values.
  const p = state.plane;
  state.speedKmh = state.speed * 3.6;
  state.altM = p.y;
  state.vsi = state.frozen
    ? Math.sin(p.pitch) * state.speed
    : clamp((p.y - prevY) / Math.max(dt, 0.001), -30, 30) * 0 + Math.sin(p.pitch) * state.speed -
      (!state.onGround && state.speed < STALL_SPEED ? (STALL_SPEED - state.speed) * 0.55 : 0);
  state.headingDeg = ((p.heading * 180 / Math.PI) % 360 + 360) % 360;
  state.rpm = clamp(0.16 + state.throttle * 0.82 + (keys.has(' ') ? 0.05 : 0), 0, 1.02);
  state.muted = isMuted();

  const { panelTop } = renderer.draw(state);
  if (state.camMode === 'cockpit' && state.phase !== 'menu') {
    renderer.drawCockpitFrame(state, panelTop);
  }
  hud.draw(state, panelTop);
}
requestAnimationFrame(frame);

// Exposed for local smoke tests; harmless in play.
window.__skyward = { state, startTrial, shotMode };
