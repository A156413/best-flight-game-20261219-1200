// SKYWARD — all sound is synthesised with WebAudio: engine, wind, chimes.
// Nothing loads, nothing is sampled. Audio starts on the first user gesture.

let ctx = null;
let master = null;
let engineOsc = null;
let engineGain = null;
let windGain = null;
let muted = false;

export function isMuted() { return muted; }

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.85;
  master.connect(ctx.destination);

  // Piston engine: two detuned saws through a low-pass, pitch follows RPM.
  engineOsc = ctx.createOscillator();
  engineOsc.type = 'sawtooth';
  engineOsc.frequency.value = 55;
  const sub = ctx.createOscillator();
  sub.type = 'square';
  sub.frequency.value = 27.5;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 420;
  lp.Q.value = 2.2;
  engineGain = ctx.createGain();
  engineGain.gain.value = 0;
  engineOsc.connect(lp); sub.connect(lp);
  lp.connect(engineGain); engineGain.connect(master);
  engineOsc.start(); sub.start();
  engineOsc._sub = sub; engineOsc._lp = lp;

  // Wind: filtered noise, gain follows airspeed.
  const len = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource();
  noise.buffer = buf; noise.loop = true;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass'; bp.frequency.value = 700; bp.Q.value = 0.6;
  windGain = ctx.createGain();
  windGain.gain.value = 0;
  noise.connect(bp); bp.connect(windGain); windGain.connect(master);
  noise.start();
}

// Called every frame while flying: rpm 0..1, speedKmh, engineOn.
export function updateEngine(rpm, speedKmh, engineOn) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const f = 42 + rpm * 96;
  engineOsc.frequency.setTargetAtTime(f, t, 0.08);
  engineOsc._sub.frequency.setTargetAtTime(f / 2, t, 0.08);
  engineOsc._lp.frequency.setTargetAtTime(300 + rpm * 900, t, 0.1);
  engineGain.gain.setTargetAtTime(engineOn ? 0.028 + rpm * 0.05 : 0, t, 0.12);
  windGain.gain.setTargetAtTime(Math.min(0.09, Math.max(0, (speedKmh - 60) / 2600)), t, 0.2);
}

export function stopEngine() {
  if (!ctx) return;
  const t = ctx.currentTime;
  engineGain.gain.setTargetAtTime(0, t, 0.15);
  windGain.gain.setTargetAtTime(0, t, 0.3);
}

function tone(freq, dur, type = 'sine', vol = 0.16, when = 0, slideTo = null) {
  if (!ctx) return;
  const t = ctx.currentTime + when;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.05);
}

export function sfx(name) {
  if (!ctx) return;
  if (name === 'click') tone(880, 0.07, 'triangle', 0.10);
  else if (name === 'ring') { tone(1046, 0.22, 'sine', 0.18); tone(1568, 0.34, 'sine', 0.16, 0.09); }
  else if (name === 'centre') { tone(1318, 0.2, 'sine', 0.18); tone(1760, 0.3, 'sine', 0.18, 0.08); tone(2349, 0.42, 'sine', 0.14, 0.16); }
  else if (name === 'warn') { tone(392, 0.16, 'square', 0.06); tone(392, 0.16, 'square', 0.06, 0.22); }
  else if (name === 'touchdown') { tone(140, 0.25, 'sine', 0.22, 0, 70); tone(740, 0.3, 'triangle', 0.10, 0.05); }
  else if (name === 'fanfare') {
    [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.5, 'triangle', 0.16, i * 0.14));
    tone(1318, 0.9, 'triangle', 0.15, 0.58);
  } else if (name === 'crash') {
    tone(90, 0.7, 'sawtooth', 0.24, 0, 34);
    tone(220, 0.5, 'square', 0.10, 0.02, 55);
  }
}

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.85;
  return muted;
}
