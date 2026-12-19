// SKYWARD — cockpit instruments, HUD tapes, minimap and menu overlays.
// Drawn on the same canvas after the 3D scene. Buttons are registered here
// each frame; main.js hit-tests clicks against the last frame's list.

import { COURSE, LANDMARKS, RUNWAY } from './world.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const TAU = Math.PI * 2;

export function makeHud(canvas) {
  const ctx = canvas.getContext('2d');
  let buttons = [];

  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }

  function panel(x, y, w, h, alpha = 0.88) {
    rr(x, y, w, h, 14);
    ctx.fillStyle = `rgba(13,20,28,${alpha})`;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,205,120,0.35)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  function text(str, x, y, size, colour, align = 'left', weight = 600) {
    ctx.font = `${weight} ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = colour;
    ctx.fillText(str, x, y);
  }

  function button(id, x, y, w, h, label, state, primary = false) {
    const hover = state.mouse.x >= x && state.mouse.x <= x + w &&
      state.mouse.y >= y && state.mouse.y <= y + h;
    rr(x, y, w, h, 10);
    ctx.fillStyle = primary
      ? (hover ? '#e0563a' : '#c63e2c')
      : (hover ? 'rgba(70,92,112,0.95)' : 'rgba(38,52,66,0.92)');
    ctx.fill();
    ctx.strokeStyle = primary ? 'rgba(255,214,160,0.8)' : 'rgba(180,205,225,0.45)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    text(label, x + w / 2, y + h / 2 + 6, 16, '#fdf6e8', 'center', 700);
    buttons.push({ id, x, y, w, h });
  }

  // --- round gauges -----------------------------------------------------------
  function gaugeShell(cx, cy, r, label) {
    const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.2, cx, cy, r);
    g.addColorStop(0, '#2b3540');
    g.addColorStop(1, '#11161d');
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU);
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = '#8b95a1'; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, r - 3.5, 0, TAU);
    ctx.strokeStyle = 'rgba(255,205,120,0.4)'; ctx.lineWidth = 1; ctx.stroke();
    text(label, cx, cy + r * 0.74, Math.max(9, r * 0.2), '#ffc978', 'center', 700);
  }

  function needle(cx, cy, r, angle, colour = '#ffd98a', len = 0.78) {
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(angle) * r * 0.18, cy - Math.sin(angle) * r * 0.18);
    ctx.lineTo(cx + Math.cos(angle) * r * len, cy + Math.sin(angle) * r * len);
    ctx.strokeStyle = colour;
    ctx.lineWidth = Math.max(2, r * 0.055);
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.1, 0, TAU);
    ctx.fillStyle = '#e8edf1'; ctx.fill();
  }

  function dialTicks(cx, cy, r, count, a0, a1, labelFn) {
    for (let i = 0; i <= count; i++) {
      const a = a0 + (a1 - a0) * (i / count);
      const major = i % 2 === 0;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r * (major ? 0.8 : 0.87), cy + Math.sin(a) * r * (major ? 0.8 : 0.87));
      ctx.lineTo(cx + Math.cos(a) * r * 0.94, cy + Math.sin(a) * r * 0.94);
      ctx.strokeStyle = '#dfe7ee'; ctx.lineWidth = major ? 2 : 1; ctx.stroke();
      if (labelFn && major) {
        text(labelFn(i), cx + Math.cos(a) * r * 0.64, cy + Math.sin(a) * r * 0.64 + 4,
          Math.max(9, r * 0.24), '#eef3f7', 'center', 700);
      }
    }
  }

  function drawGauges(state, panelTop, W, H) {
    const panelH = H - panelTop;
    const pw = Math.min(W * 0.97, 980);
    const px = (W - pw) / 2;
    // Panel body with a stitched-leather top edge.
    const grad = ctx.createLinearGradient(0, panelTop, 0, H);
    grad.addColorStop(0, state.camMode === 'cockpit' ? '#232b34' : 'rgba(24,32,40,0.94)');
    grad.addColorStop(1, state.camMode === 'cockpit' ? '#12181f' : 'rgba(15,21,28,0.96)');
    rr(px, panelTop, pw, panelH + 14, 16);
    ctx.fillStyle = grad; ctx.fill();
    ctx.strokeStyle = 'rgba(255,205,120,0.45)'; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.fillStyle = '#7c4a2d';
    ctx.fillRect(px + 10, panelTop + 5, pw - 20, 3);
    // Rivets.
    ctx.fillStyle = '#9aa5b1';
    for (let i = 0; i < 9; i++) {
      ctx.beginPath();
      ctx.arc(px + 16 + (pw - 32) * (i / 8), panelTop + 13, 2.2, 0, TAU);
      ctx.fill();
    }

    const cy = panelTop + panelH * 0.56;
    const r = Math.min(panelH * 0.4, pw / 13.5);
    const xs = [];
    for (let i = 0; i < 6; i++) xs.push(px + pw * (0.085 + i * 0.166));
    const p = state.plane;

    // 1 · Airspeed (km/h, 0–320)
    gaugeShell(xs[0], cy, r, 'AIRSPEED');
    dialTicks(xs[0], cy, r, 16, Math.PI * 0.75, Math.PI * 2.25, (i) => String(i * 20));
    // Green arc + stall band.
    ctx.beginPath(); ctx.arc(xs[0], cy, r * 0.9, Math.PI * 0.75 + (85 / 320) * Math.PI * 1.5,
      Math.PI * 0.75 + (270 / 320) * Math.PI * 1.5);
    ctx.strokeStyle = '#53d769'; ctx.lineWidth = 3.4; ctx.stroke();
    ctx.beginPath(); ctx.arc(xs[0], cy, r * 0.9, Math.PI * 0.75, Math.PI * 0.75 + (78 / 320) * Math.PI * 1.5);
    ctx.strokeStyle = '#ff5a4e'; ctx.stroke();
    needle(xs[0], cy, r, Math.PI * 0.75 + clamp(state.speedKmh, 0, 320) / 320 * Math.PI * 1.5);
    text(`${Math.round(state.speedKmh)}`, xs[0], cy + r * 0.34, r * 0.3, '#ffffff', 'center', 800);

    // 2 · Artificial horizon
    gaugeShell(xs[1], cy, r, 'HORIZON');
    ctx.save();
    ctx.beginPath(); ctx.arc(xs[1], cy, r - 4, 0, TAU); ctx.clip();
    ctx.translate(xs[1], cy);
    ctx.rotate(-p.roll);
    const pitchPx = clamp(p.pitch, -0.7, 0.7) * r * 1.15;
    ctx.fillStyle = '#3f83c4';
    ctx.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
    ctx.fillStyle = '#8a6238';
    ctx.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-r * 1.6, pitchPx - 1.2, r * 3.2, 2.4);
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1.4;
    for (const d of [-30, -15, 15, 30]) {
      const yy = pitchPx - (d * Math.PI / 180) * r * 1.15;
      ctx.beginPath(); ctx.moveTo(-r * 0.3, yy); ctx.lineTo(r * 0.3, yy); ctx.stroke();
    }
    ctx.restore();
    // Fixed aeroplane symbol.
    ctx.strokeStyle = '#ffd23e'; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(xs[1] - r * 0.62, cy); ctx.lineTo(xs[1] - r * 0.2, cy);
    ctx.lineTo(xs[1] - r * 0.2, cy + r * 0.14);
    ctx.moveTo(xs[1] + r * 0.62, cy); ctx.lineTo(xs[1] + r * 0.2, cy);
    ctx.lineTo(xs[1] + r * 0.2, cy + r * 0.14);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(xs[1], cy, 3, 0, TAU); ctx.fillStyle = '#ffd23e'; ctx.fill();

    // 3 · Altimeter (metres; long needle 100s, short needle 1000s)
    gaugeShell(xs[2], cy, r, 'ALTITUDE m');
    dialTicks(xs[2], cy, r, 10, -Math.PI / 2, Math.PI * 1.5, (i) => String(i % 10));
    needle(xs[2], cy, r, -Math.PI / 2 + (state.altM / 1000) * TAU, '#ffffff', 0.5);
    needle(xs[2], cy, r, -Math.PI / 2 + ((state.altM % 100) / 100) * TAU);
    text(`${Math.max(0, Math.round(state.altM))}`, xs[2], cy + r * 0.27, r * 0.27, '#ffffff', 'center', 800);

    // 4 · Directional gyro
    gaugeShell(xs[3], cy, r, 'HEADING');
    ctx.save();
    ctx.beginPath(); ctx.arc(xs[3], cy, r - 4, 0, TAU); ctx.clip();
    const hdg = state.headingDeg;
    for (let d = 0; d < 360; d += 15) {
      const a = (d - hdg) * Math.PI / 180 - Math.PI / 2;
      const major = d % 45 === 0;
      ctx.beginPath();
      ctx.moveTo(xs[3] + Math.cos(a) * r * 0.82, cy + Math.sin(a) * r * 0.82);
      ctx.lineTo(xs[3] + Math.cos(a) * r * 0.94, cy + Math.sin(a) * r * 0.94);
      ctx.strokeStyle = '#dfe7ee'; ctx.lineWidth = major ? 2.2 : 1.1; ctx.stroke();
      if (major) {
        const label = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }[d];
        text(label, xs[3] + Math.cos(a) * r * 0.64, cy + Math.sin(a) * r * 0.64 + 4,
          label.length > 1 ? r * 0.2 : r * 0.28, d === 0 ? '#ff8a7a' : '#eef3f7', 'center', 800);
      }
    }
    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(xs[3] - 7, cy - r + 2); ctx.lineTo(xs[3] + 7, cy - r + 2); ctx.lineTo(xs[3], cy - r + 13);
    ctx.closePath(); ctx.fillStyle = '#ffd23e'; ctx.fill();
    // Little aeroplane in the middle, pointing up.
    ctx.strokeStyle = '#ffd98a'; ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(xs[3], cy - r * 0.34); ctx.lineTo(xs[3], cy + r * 0.3);
    ctx.moveTo(xs[3] - r * 0.4, cy + r * 0.02); ctx.lineTo(xs[3] + r * 0.4, cy + r * 0.02);
    ctx.moveTo(xs[3] - r * 0.22, cy + r * 0.3); ctx.lineTo(xs[3] + r * 0.22, cy + r * 0.3);
    ctx.stroke();

    // 5 · Vertical speed (m/s, ±20)
    gaugeShell(xs[4], cy, r, 'VERT SPEED');
    dialTicks(xs[4], cy, r, 8, Math.PI * 0.75, Math.PI * 2.25,
      (i) => String(Math.abs(i * 5 - 20)));
    needle(xs[4], cy, r, Math.PI * 1.5 + clamp(state.vsi, -20, 20) / 20 * Math.PI * 0.75);
    text(`${state.vsi >= 0 ? '+' : ''}${state.vsi.toFixed(1)}`, xs[4], cy + r * 0.4, r * 0.28, '#ffffff', 'center', 800);

    // 6 · RPM / throttle
    gaugeShell(xs[5], cy, r, 'RPM ×100');
    dialTicks(xs[5], cy, r, 12, Math.PI * 0.75, Math.PI * 2.25, (i) => String(i * 2));
    ctx.beginPath(); ctx.arc(xs[5], cy, r * 0.9, Math.PI * 0.75 + (19 / 24) * Math.PI * 1.5, Math.PI * 2.25);
    ctx.strokeStyle = '#ff5a4e'; ctx.lineWidth = 3.4; ctx.stroke();
    needle(xs[5], cy, r, Math.PI * 0.75 + clamp(state.rpm, 0, 1) * Math.PI * 1.5);
    // Throttle bar under the gauge.
    const bw = r * 1.5, bx = xs[5] - bw / 2, by = cy + r * 0.72;
    rr(bx, by, bw, 7, 3.5); ctx.fillStyle = '#2c3641'; ctx.fill();
    rr(bx, by, bw * clamp(state.throttle, 0, 1), 7, 3.5);
    ctx.fillStyle = '#ffb62c'; ctx.fill();

    // Warning lamps row above the gauges.
    const lamps = [
      { label: 'STALL', on: state.warnings.stall, col: '#ff5a4e' },
      { label: 'TERRAIN', on: state.warnings.terrain, col: '#ffb62c' },
      { label: 'GEAR', on: state.gearDown, col: '#53d769' },
      { label: state.nextRing < COURSE.length ? `RING ${state.nextRing + 1}` : 'LAND', on: true, col: '#ffd98a' },
    ];
    const lampW = 86, lampX = px + pw / 2 - (lamps.length * lampW) / 2;
    lamps.forEach((lamp, i) => {
      const x = lampX + i * lampW;
      rr(x + 3, panelTop + 17, lampW - 6, 19, 5);
      ctx.fillStyle = lamp.on ? lamp.col : '#26303a';
      ctx.fill();
      text(lamp.label, x + lampW / 2, panelTop + 31, 11.5,
        lamp.on ? '#1c1410' : '#7d8a96', 'center', 800);
    });
  }

  // --- tapes, compass, mission card, minimap -----------------------------------
  function drawCompass(state, W) {
    const w = Math.min(460, W * 0.42), x = (W - w) / 2, y = 14;
    panel(x, y, w, 40, 0.78);
    ctx.save();
    rr(x + 4, y + 4, w - 8, 32, 8); ctx.clip();
    const pxPerDeg = w / 110;
    for (let d = -180; d <= 540; d += 5) {
      const rel = ((d - state.headingDeg + 540) % 360) - 180;
      if (Math.abs(rel) > 58) continue;
      const sx = W / 2 + rel * pxPerDeg;
      const dd = ((d % 360) + 360) % 360;
      const major = dd % 45 === 0;
      ctx.beginPath();
      ctx.moveTo(sx, y + (major ? 26 : 31)); ctx.lineTo(sx, y + 37);
      ctx.strokeStyle = '#cfe0ec'; ctx.lineWidth = major ? 2 : 1; ctx.stroke();
      if (major) {
        const label = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }[dd];
        text(label, sx, y + 22, 14, dd === 0 ? '#ff8a7a' : '#eef3f7', 'center', 800);
      } else if (dd % 30 === 0) {
        text(String(dd / 10), sx, y + 22, 11, '#9fb6c6', 'center', 600);
      }
    }
    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(W / 2 - 8, y + 2); ctx.lineTo(W / 2 + 8, y + 2); ctx.lineTo(W / 2, y + 12);
    ctx.closePath(); ctx.fillStyle = '#ffd23e'; ctx.fill();
  }

  function tape(x, y, h, value, step, unit, label, colour) {
    panel(x, y, 74, h, 0.78);
    const midY = y + h / 2;
    ctx.save();
    rr(x + 3, y + 3, 68, h - 6, 10); ctx.clip();
    const pxPer = h / (step * 7);
    const base = Math.round(value / step) * step;
    for (let v = base - step * 5; v <= base + step * 5; v += step) {
      const sy = midY - (v - value) * pxPer;
      if (sy < y + 24 || sy > y + h - 24 || v < 0) continue;
      ctx.beginPath(); ctx.moveTo(x + 52, sy); ctx.lineTo(x + 68, sy);
      ctx.strokeStyle = '#cfe0ec'; ctx.lineWidth = 1.4; ctx.stroke();
      text(String(v), x + 48, sy + 4, 12, '#dbe7f0', 'right', 600);
    }
    ctx.restore();
    rr(x + 5, midY - 15, 64, 30, 7);
    ctx.fillStyle = colour; ctx.fill();
    text(`${Math.round(value)}`, x + 37, midY + 6, 17, '#141a20', 'center', 800);
    text(label, x + 37, y + h - 8, 10.5, '#ffc978', 'center', 800);
    text(unit, x + 37, y + 16, 10.5, '#9fb6c6', 'center', 700);
  }

  function drawMission(state) {
    panel(16, 14, 292, 104, 0.82);
    text('SKYWARD · EMBER COAST TRIALS', 30, 38, 12.5, '#ffc978', 'left', 800);
    const objective = state.nextRing < COURSE.length
      ? `Fly through ring ${state.nextRing + 1} of ${COURSE.length}`
      : 'All rings clear — land on runway 36';
    text(objective, 30, 62, 16.5, '#ffffff', 'left', 700);
    const mm = String(Math.floor(state.elapsed / 60)).padStart(2, '0');
    const ss = String(Math.floor(state.elapsed % 60)).padStart(2, '0');
    text(`Rings ${state.ringsPassed}/${COURSE.length}   Score ${state.score}   ${mm}:${ss}`,
      30, 86, 14, '#cfe0ec', 'left', 600);
    // Ring progress pips.
    for (let i = 0; i < COURSE.length; i++) {
      ctx.beginPath();
      ctx.arc(36 + i * 24, 104, 7, 0, TAU);
      ctx.fillStyle = state.passed.has(i) ? '#53d769'
        : i === state.nextRing ? '#ffb62c' : 'rgba(160,185,205,0.35)';
      ctx.fill();
      text(String(i + 1), 36 + i * 24, 108, 9.5, '#141a20', 'center', 800);
    }
  }

  function drawMinimap(state, W) {
    const R = 86, cx = W - R - 20, cy = R + 34;
    ctx.beginPath(); ctx.arc(cx, cy, R + 6, 0, TAU);
    ctx.fillStyle = 'rgba(13,20,28,0.85)'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,205,120,0.45)'; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.clip();
    ctx.fillStyle = '#2d6f96'; ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
    const scale = R / 5600;
    const mx = (x) => cx + x * scale;
    const mz = (z) => cy - (z - 400) * scale;
    // Island silhouette.
    ctx.beginPath();
    ctx.ellipse(mx(0), mz(500), 4700 * scale, 5200 * scale, 0, 0, TAU);
    ctx.fillStyle = '#6d9e5e'; ctx.fill();
    ctx.beginPath();
    ctx.ellipse(mx(-1500), mz(2100), 2100 * scale, 2600 * scale, 0.5, 0, TAU);
    ctx.fillStyle = '#8b8d84'; ctx.fill();
    ctx.beginPath();
    ctx.ellipse(mx(-1900), mz(2900), 700 * scale, 700 * scale, 0, 0, TAU);
    ctx.fillStyle = '#eef2f4'; ctx.fill();
    // Course line + rings.
    ctx.beginPath();
    ctx.moveTo(mx(RUNWAY.x), mz(-520));
    for (const r of COURSE) ctx.lineTo(mx(r.x), mz(r.z));
    ctx.lineTo(mx(RUNWAY.x), mz(0));
    ctx.strokeStyle = 'rgba(255,217,138,0.65)'; ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 4]); ctx.stroke(); ctx.setLineDash([]);
    COURSE.forEach((r, i) => {
      ctx.beginPath(); ctx.arc(mx(r.x), mz(r.z), i === state.nextRing ? 6 : 4.4, 0, TAU);
      ctx.fillStyle = state.passed.has(i) ? '#53d769' : i === state.nextRing ? '#ffb62c' : '#5ed1dc';
      ctx.fill();
      ctx.strokeStyle = 'rgba(10,16,22,0.7)'; ctx.lineWidth = 1; ctx.stroke();
    });
    // Runway.
    ctx.fillStyle = '#e8ecee';
    ctx.fillRect(mx(-23), mz(RUNWAY.z1), 46 * scale + 2.4, (RUNWAY.z1 - RUNWAY.z0) * scale);
    // Landmarks.
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    for (const lm of LANDMARKS) {
      ctx.beginPath(); ctx.arc(mx(lm.x), mz(lm.z), 2.2, 0, TAU); ctx.fill();
    }
    // The aeroplane, rotated to heading.
    const px = mx(state.plane.x), py = mz(state.plane.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(state.plane.heading);
    ctx.beginPath();
    ctx.moveTo(0, -10); ctx.lineTo(3.4, 4); ctx.lineTo(10, 7); ctx.lineTo(3, 7.5);
    ctx.lineTo(2.4, 11); ctx.lineTo(-2.4, 11); ctx.lineTo(-3, 7.5); ctx.lineTo(-10, 7);
    ctx.lineTo(-3.4, 4); ctx.closePath();
    ctx.fillStyle = '#ffd23e'; ctx.fill();
    ctx.strokeStyle = '#7a4a00'; ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();
    ctx.restore();
    text('N', cx, cy - R - 12, 13, '#ffc978', 'center', 800);
    text(state.camMode === 'cockpit' ? 'COCKPIT · C' : 'CHASE · C',
      cx, cy + R + 24, 11.5, '#cfe0ec', 'center', 700);
    text(state.muted ? 'SOUND OFF · M' : 'SOUND ON · M',
      cx, cy + R + 42, 11.5, '#9fb6c6', 'center', 600);
  }

  // Direction arrow to the next objective, orbiting the centre reticle.
  function drawObjectiveArrow(state, W, H) {
    const target = state.nextRing < COURSE.length
      ? COURSE[state.nextRing]
      : { x: RUNWAY.x, y: RUNWAY.elevation, z: 120 };
    const dx = target.x - state.plane.x, dz = target.z - state.plane.z;
    const dist = Math.hypot(dx, dz, (target.y ?? 0) - state.plane.y);
    const bearing = Math.atan2(dx, dz);
    let rel = bearing - state.plane.heading;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    const cx = W / 2, cy = H * 0.42, orbit = Math.min(W, H) * 0.13;
    // Reticle.
    ctx.strokeStyle = 'rgba(255,240,210,0.85)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, 13, 0, TAU); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 26, cy); ctx.lineTo(cx - 17, cy);
    ctx.moveTo(cx + 17, cy); ctx.lineTo(cx + 26, cy);
    ctx.moveTo(cx, cy - 26); ctx.lineTo(cx, cy - 17);
    ctx.moveTo(cx, cy + 17); ctx.lineTo(cx, cy + 26);
    ctx.stroke();
    if (Math.abs(rel) > 0.06 || dist > 400) {
      const ax = cx + Math.sin(rel) * orbit;
      const ay = cy - Math.cos(rel) * orbit;
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(rel);
      ctx.beginPath();
      ctx.moveTo(0, -13); ctx.lineTo(9, 8); ctx.lineTo(0, 3); ctx.lineTo(-9, 8);
      ctx.closePath();
      ctx.fillStyle = '#ffb62c'; ctx.fill();
      ctx.strokeStyle = 'rgba(60,36,0,0.8)'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.restore();
      if (state.nextRing >= COURSE.length) {
        text(dist >= 1000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m`,
          ax, ay + 26, 12.5, '#ffd98a', 'center', 800);
      }
    }
  }

  // --- overlays ------------------------------------------------------------------
  function dim(W, H, alpha = 0.34) {
    ctx.fillStyle = `rgba(8,14,20,${alpha})`;
    ctx.fillRect(0, 0, W, H);
  }

  function drawTitle(state, W, H) {
    dim(W, H, 0.18);
    const pw = Math.min(560, W * 0.52), ph = Math.min(560, H * 0.86);
    const px = Math.max(24, W * 0.045), py = (H - ph) / 2;
    panel(px, py, pw, ph, 0.9);
    text('SKYWARD', px + 38, py + 78, 58, '#ffffff', 'left', 900);
    text('EMBER COAST TRIALS', px + 40, py + 108, 17, '#ffc978', 'left', 800);
    const lines = [
      'Take off from Ember Field in the Kestrel, thread',
      'ten rings around the island — harbour, lighthouse,',
      'valley and the shoulder of Ember Peak — then bring',
      'her home and land on runway 36.',
    ];
    lines.forEach((l, i) => text(l, px + 40, py + 140 + i * 23, 15.5, '#d7e5ef'));
    // Difficulty segmented control.
    text('CONDITIONS', px + 40, py + 252, 11.5, '#9fb6c6', 'left', 800);
    const diffs = [['calm', 'Calm'], ['breeze', 'Sea breeze'], ['gusty', 'Gusty']];
    diffs.forEach(([id, label], i) => {
      const bx = px + 40 + i * 132, by = py + 262;
      const active = state.difficulty === id;
      rr(bx, by, 122, 36, 9);
      ctx.fillStyle = active ? '#ffb62c' : 'rgba(38,52,66,0.92)';
      ctx.fill();
      text(label, bx + 61, by + 23, 14.5, active ? '#241708' : '#e8f0f6', 'center', 700);
      buttons.push({ id: 'diff:' + id, x: bx, y: by, w: 122, h: 36 });
    });
    button('start', px + 40, py + 318, 250, 52, '▶  START TRIAL', state, true);
    button('help', px + 306, py + 318, 180, 52, 'HOW TO FLY', state);
    const controls = [
      'Mouse steers · wheel = throttle · click buttons',
      'W/S or Up/Down pitch · A/D or Left/Right bank',
      'Shift/Ctrl throttle · Space boost · B brake',
      'C camera · P pause · M mute · R restart',
    ];
    controls.forEach((l, i) => text(l, px + 40, py + 404 + i * 22, 13.5, '#a9c0d2'));
    if (state.best) {
      text(`Best trial: ${state.best.score} pts · ${state.best.time} · grade ${state.best.grade}`,
        px + 40, py + ph - 26, 14, '#ffd98a', 'left', 700);
    }
  }

  function drawHelp(state, W, H) {
    dim(W, H, 0.45);
    const pw = Math.min(820, W * 0.92), ph = Math.min(600, H * 0.9);
    const px = (W - pw) / 2, py = (H - ph) / 2;
    panel(px, py, pw, ph, 0.94);
    text('HOW TO FLY THE KESTREL', px + 40, py + 56, 28, '#ffffff', 'left', 900);
    const colA = [
      ['TAKE OFF', ''],
      ['Throttle', 'Shift / wheel up — full power'],
      ['Rotate', 'At 105 km/h pull gently (S / Down)'],
      ['Climb', 'Hold 140 km/h, gear is fixed down'],
      ['', ''],
      ['IN THE AIR', ''],
      ['Pitch', 'W/S, Up/Down, or mouse up/down'],
      ['Bank & turn', 'A/D, Left/Right, or mouse'],
      ['Throttle', 'Shift/Ctrl or mouse wheel'],
      ['Boost / brake', 'Space / B'],
      ['Camera', 'C — chase or cockpit'],
    ];
    const colB = [
      ['THE TRIAL', ''],
      ['Rings', 'Gold ring next; centre hits pay bonus'],
      ['Arrow', 'Orbits the reticle, points to target'],
      ['Stall', 'Below ~82 km/h the nose drops —'],
      ['', 'lower it and add power to recover'],
      ['', ''],
      ['LANDING', ''],
      ['Approach', 'Runway 36, from the south, 120 km/h'],
      ['Touchdown', 'Gentle sink, aligned, on the strip'],
      ['Score', 'Rings + centre bonus + time + landing'],
      ['Pause / mute', 'P / M · Restart R'],
    ];
    const drawCol = (col, x) => {
      col.forEach(([k, v], i) => {
        const y = py + 96 + i * 30;
        if (v === '' && k) text(k, x, y, 13, '#ffc978', 'left', 800);
        else {
          text(k, x, y, 14.5, '#ffffff', 'left', 700);
          text(v, x + 118, y, 14.5, '#c9d9e6');
        }
      });
    };
    drawCol(colA, px + 40);
    drawCol(colB, px + pw / 2 + 16);
    button('back', px + pw / 2 - 110, py + ph - 74, 220, 48, 'BACK', state, true);
  }

  function drawEnd(state, W, H) {
    dim(W, H, 0.42);
    const won = state.phase === 'finished';
    const pw = Math.min(560, W * 0.92), ph = 470;
    const px = (W - pw) / 2, py = (H - ph) / 2;
    panel(px, py, pw, ph, 0.94);
    text(won ? 'TRIAL COMPLETE' : 'DOWN IN THE EMBERS',
      W / 2, py + 66, 34, won ? '#ffd98a' : '#ff8a7a', 'center', 900);
    text(won ? state.result.line : state.result.reason,
      W / 2, py + 98, 16, '#d7e5ef', 'center', 600);
    if (won) {
      ctx.beginPath(); ctx.arc(W / 2, py + 172, 46, 0, TAU);
      ctx.fillStyle = '#ffb62c'; ctx.fill();
      ctx.strokeStyle = '#fff0cf'; ctx.lineWidth = 3; ctx.stroke();
      text(state.result.grade, W / 2, py + 190, 52, '#241708', 'center', 900);
    }
    const rows = state.result.rows;
    rows.forEach(([k, v], i) => {
      const y = py + (won ? 252 : 160) + i * 30;
      text(k, px + 70, y, 15.5, '#a9c0d2');
      text(v, px + pw - 70, y, 15.5, '#ffffff', 'right', 700);
    });
    button('again', W / 2 - 236, py + ph - 78, 220, 50, 'FLY AGAIN', state, true);
    button('menu', W / 2 + 16, py + ph - 78, 220, 50, 'MAIN MENU', state);
  }

  function drawPause(state, W, H) {
    dim(W, H, 0.4);
    const pw = 420, ph = 330, px = (W - pw) / 2, py = (H - ph) / 2;
    panel(px, py, pw, ph, 0.94);
    text('PAUSED', W / 2, py + 66, 34, '#ffffff', 'center', 900);
    text('The Kestrel holds her breath.', W / 2, py + 96, 15, '#c9d9e6', 'center');
    button('resume', px + 60, py + 126, 300, 50, 'RESUME', state, true);
    button('restart', px + 60, py + 190, 300, 50, 'RESTART TRIAL', state);
    button('menu', px + 60, py + 254, 300, 50, 'MAIN MENU', state);
  }

  // --- frame ---------------------------------------------------------------------
  function draw(state, panelTop) {
    buttons = [];
    const W = window.innerWidth, H = window.innerHeight;
    const flying = ['playing', 'paused', 'crashed', 'finished'].includes(state.phase);

    if (flying) {
      drawGauges(state, panelTop, W, H);
      drawCompass(state, W);
      if (flying) {
        drawMission(state);
        drawMinimap(state, W);
        if (state.phase === 'playing') {
          tape(16, H * 0.34, H * 0.3, state.speedKmh, 20, 'km/h', 'SPEED', '#ffd23e');
          tape(W - 90, H * 0.34, H * 0.3, Math.max(0, state.altM), 50, 'metres', 'ALT', '#8fd8ff');
          drawObjectiveArrow(state, W, H);
        }
      }
    }
    // Transient centre message (ring cleared, warnings, countdowns).
    if (state.message && state.now < state.message.until && state.phase === 'playing') {
      const a = clamp((state.message.until - state.now) / 0.5, 0, 1);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = '800 22px system-ui, sans-serif';
      const w = ctx.measureText(state.message.text).width;
      panel(W / 2 - Math.max(190, w / 2 + 90), H * 0.2, Math.max(380, w + 180), 54, 0.85);
      text(state.message.text, W / 2, H * 0.2 + 36, 22, state.message.colour || '#ffd98a', 'center', 800);
      ctx.restore();
    }
    // Vignette for depth.
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.55, W / 2, H / 2, Math.max(W, H) * 0.78);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(6,12,18,0.34)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);

    if (state.phase === 'menu') drawTitle(state, W, H);
    else if (state.phase === 'help') drawHelp(state, W, H);
    else if (state.phase === 'paused') drawPause(state, W, H);
    else if (state.phase === 'crashed' || state.phase === 'finished') drawEnd(state, W, H);
  }

  return { draw, buttons: () => buttons };
}
