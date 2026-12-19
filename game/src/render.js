// SKYWARD — a hand-rolled 3D renderer on a 2D canvas.
// Painter's algorithm throughout: sky, sea, heightfield terrain, scenery,
// rings, then the aeroplane. No libraries, no images — every pixel is drawn.

import { terrainHeight, hash2, RUNWAY, COURSE, TREES, HOUSES, TURBINES, BOATS, CLOUDS, AIRFIELD } from './world.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

// --- small vector helpers (plain {x,y,z}) -----------------------------------
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const mul = (a, s) => ({ x: a.x * s, y: a.y * s, z: a.z * s });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => ({
  x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x,
});
const norm = (a) => { const l = Math.hypot(a.x, a.y, a.z) || 1; return mul(a, 1 / l); };

// Orientation basis from heading / pitch / roll (radians).
// Heading 0 = north, pitch > 0 = nose up, roll > 0 = banked right.
export function basis(heading, pitch, roll) {
  const cp = Math.cos(pitch);
  const f = { x: Math.sin(heading) * cp, y: Math.sin(pitch), z: Math.cos(heading) * cp };
  const r0 = { x: Math.cos(heading), y: 0, z: -Math.sin(heading) };
  const u0 = cross(f, r0);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const r = sub(mul(r0, cr), mul(u0, sr));
  const u = add(mul(u0, cr), mul(r0, sr));
  return { f, r, u };
}

// --- colour helpers ----------------------------------------------------------
function rgb(c) { return `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`; }
function mix(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
function shade(c, s) { return [clamp(c[0] * s, 0, 255), clamp(c[1] * s, 0, 255), clamp(c[2] * s, 0, 255)]; }
const FOG = [196, 222, 236];
function fogged(c, dist) {
  const t = 1 - Math.exp(-dist / 5600);
  return rgb(mix(c, FOG, t * 0.82));
}

// Sun from the west-north-west, late afternoon: long warm light on the hills.
const SUN = norm({ x: -0.62, y: 0.52, z: 0.35 });

export function makeRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, DPR = 1;
  let cam = null; // {pos, f, r, u, focal, cx, cy}

  function resize() {
    DPR = Math.min(1.6, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  // World point -> camera space {x right, y up, z forward}
  function toCam(p) {
    const d = sub(p, cam.pos);
    return { x: dot(d, cam.r), y: dot(d, cam.u), z: dot(d, cam.f) };
  }
  function project(c) {
    return { x: cam.cx + (c.x / c.z) * cam.focal, y: cam.cy - (c.y / c.z) * cam.focal, z: c.z };
  }
  // Project a world point; null when behind the near plane.
  function proj(p) {
    const c = toCam(p);
    return c.z < 3 ? null : project(c);
  }

  // Sutherland–Hodgman clip of a camera-space polygon against z >= 3.
  function clipNear(poly) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const ain = a.z >= 3, bin = b.z >= 3;
      if (ain) out.push(a);
      if (ain !== bin) {
        const t = (3 - a.z) / (b.z - a.z);
        out.push({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: 3 });
      }
    }
    return out;
  }

  // Fill a world-space polygon; returns mean depth or -1 if clipped away.
  function poly(points, fill) {
    const clipped = clipNear(points.map(toCam));
    if (clipped.length < 3) return -1;
    ctx.beginPath();
    clipped.forEach((c, i) => {
      const s = project(c);
      if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y);
    });
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    return clipped.reduce((s, c) => s + c.z, 0) / clipped.length;
  }

  function line3(a, b, style, width) {
    const pa = proj(a), pb = proj(b);
    if (!pa || !pb) return;
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y);
    ctx.strokeStyle = style; ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // A rotated box (houses, hangars, tower). Faces painter-sorted locally.
  function box(cx, cy, cz, w, h, d, rot, wall, roof) {
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const corner = (lx, ly, lz) => ({
      x: cx + lx * cs + lz * sn, y: cy + ly, z: cz - lx * sn + lz * cs,
    });
    const c = [
      corner(-w / 2, 0, -d / 2), corner(w / 2, 0, -d / 2),
      corner(w / 2, 0, d / 2), corner(-w / 2, 0, d / 2),
      corner(-w / 2, h, -d / 2), corner(w / 2, h, -d / 2),
      corner(w / 2, h, d / 2), corner(-w / 2, h, d / 2),
    ];
    const faces = [
      { idx: [0, 1, 5, 4], col: shade(wall, 0.82) },
      { idx: [1, 2, 6, 5], col: shade(wall, 1.05) },
      { idx: [2, 3, 7, 6], col: shade(wall, 0.94) },
      { idx: [3, 0, 4, 7], col: shade(wall, 0.7) },
      { idx: [4, 5, 6, 7], col: roof },
    ];
    const dist = Math.hypot(cx - cam.pos.x, cz - cam.pos.z);
    faces
      .map((f) => ({ ...f, depth: f.idx.reduce((s, i) => s + toCam(c[i]).z, 0) / 4 }))
      .filter((f) => f.depth > 3)
      .sort((a, b) => b.depth - a.depth)
      .forEach((f) => poly(f.idx.map((i) => c[i]), fogged(f.col, dist)));
    return c;
  }

  // Gabled roof prism on top of a house box.
  function gable(cx, cy, cz, w, h, d, rot, col) {
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const corner = (lx, ly, lz) => ({
      x: cx + lx * cs + lz * sn, y: cy + ly, z: cz - lx * sn + lz * cs,
    });
    const dist = Math.hypot(cx - cam.pos.x, cz - cam.pos.z);
    const a = corner(-w / 2, 0, -d / 2), b = corner(w / 2, 0, -d / 2);
    const c2 = corner(w / 2, 0, d / 2), d2 = corner(-w / 2, 0, d / 2);
    const r1 = corner(0, h, -d / 2), r2 = corner(0, h, d / 2);
    poly([a, d2, r2, r1], fogged(shade(col, 0.78), dist));
    poly([b, r1, r2, c2], fogged(shade(col, 1.08), dist));
    poly([a, r1, b], fogged(shade(col, 0.9), dist));
    poly([d2, c2, r2], fogged(shade(col, 0.98), dist));
  }

  // --- sky, sun, sea ---------------------------------------------------------
  function drawSky(time) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#2e6db4');
    g.addColorStop(0.42, '#6fa8d8');
    g.addColorStop(0.72, '#bcd9ea');
    g.addColorStop(1, '#e8ddc0');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Sun disc + glow, projected from its direction.
    const sunPos = add(cam.pos, mul(SUN, 9000));
    const s = proj(sunPos);
    if (s) {
      const glow = ctx.createRadialGradient(s.x, s.y, 4, s.x, s.y, H * 0.55);
      glow.addColorStop(0, 'rgba(255,244,200,0.95)');
      glow.addColorStop(0.12, 'rgba(255,226,160,0.55)');
      glow.addColorStop(1, 'rgba(255,226,160,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);
      ctx.beginPath();
      ctx.arc(s.x, s.y, Math.max(16, H * 0.035), 0, Math.PI * 2);
      ctx.fillStyle = '#fff6d8';
      ctx.fill();
    }
    // A few high cirrus streaks, fixed to the sky dome.
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 7; i++) {
      const az = i * 0.9 + 0.4, el = 0.42 + (i % 3) * 0.14;
      const dir = { x: Math.sin(az) * Math.cos(el), y: Math.sin(el), z: Math.cos(az) * Math.cos(el) };
      const a = proj(add(cam.pos, mul(dir, 9000)));
      const dir2 = { x: Math.sin(az + 0.35) * Math.cos(el), y: Math.sin(el) + 0.012, z: Math.cos(az + 0.35) * Math.cos(el) };
      const b = proj(add(cam.pos, mul(dir2, 9000)));
      if (a && b) { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
    }
    void time;
  }

  function drawSea(time) {
    const R = 16000, cx = cam.pos.x, cz = cam.pos.z;
    poly([
      { x: cx - R, y: 0, z: cz - R }, { x: cx + R, y: 0, z: cz - R },
      { x: cx + R, y: 0, z: cz + R }, { x: cx - R, y: 0, z: cz + R },
    ], '#2d6f96');
    // Sun glitter: short bright dashes scattered on the water near the coast.
    ctx.strokeStyle = 'rgba(255,240,200,0.5)';
    for (let i = 0; i < 60; i++) {
      const gx = Math.floor(cam.pos.x / 260) + (i % 12) - 6;
      const gz = Math.floor(cam.pos.z / 260) + Math.floor(i / 12) - 2;
      const x = gx * 260 + hash2(gx, gz) * 180;
      const z = gz * 260 + hash2(gz, gx) * 180;
      if (terrainHeight(x, z) > 1) continue;
      const tw = 0.5 + 0.5 * Math.sin(time * 2.2 + hash2(gx * 3, gz) * 20);
      ctx.lineWidth = 1 + tw * 2;
      line3({ x: x - 14, y: 0.6, z }, { x: x + 14, y: 0.6, z }, 'rgba(255,240,200,0.45)', 1 + tw * 2);
    }
  }

  // --- terrain ---------------------------------------------------------------
  const CELL = 115, HALF = 27; // 54x54 quads ≈ 6.2 km across
  let gridKey = '', gridH = null;
  function heightGrid(cx, cz) {
    const key = cx + ',' + cz;
    if (key === gridKey) return gridH;
    const n = HALF * 2 + 1;
    gridH = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        gridH[j * n + i] = terrainHeight(cx + (i - HALF) * CELL, cz + (j - HALF) * CELL);
      }
    }
    gridKey = key;
    return gridH;
  }

  function groundColour(h, slope, x, z) {
    const jitter = 0.92 + hash2(Math.round(x / CELL), Math.round(z / CELL)) * 0.16;
    let c;
    if (h < 1.2) c = [46, 112, 150];                       // shallows
    else if (h < 7) c = [214, 196, 146];                   // sand
    else if (h < 60) {                                     // farmland patchwork
      const field = hash2(Math.floor(x / 460), Math.floor(z / 460));
      c = field < 0.33 ? [116, 168, 84] : field < 0.66 ? [142, 182, 92] : [188, 178, 104];
    } else if (h < 190) c = [86, 140, 78];                 // green hills
    else if (h < 330) c = [70, 116, 72];                   // pine slopes
    else if (h < 470) c = [122, 116, 104];                 // rock
    else c = [238, 242, 246];                              // snow cap
    if (slope > 0.85 && h > 40) c = mix(c, [128, 118, 104], clamp((slope - 0.85) * 0.9, 0, 0.75));
    return shade(c, jitter);
  }

  function drawTerrain() {
    const cx = Math.round(cam.pos.x / CELL) * CELL;
    const cz = Math.round(cam.pos.z / CELL) * CELL;
    const n = HALF * 2 + 1;
    const hs = heightGrid(cx, cz);
    const quads = [];
    for (let j = 0; j < HALF * 2; j++) {
      for (let i = 0; i < HALF * 2; i++) {
        const x0 = cx + (i - HALF) * CELL, z0 = cz + (j - HALF) * CELL;
        const h00 = hs[j * n + i], h10 = hs[j * n + i + 1];
        const h11 = hs[(j + 1) * n + i + 1], h01 = hs[(j + 1) * n + i];
        const mx = x0 + CELL / 2, mz = z0 + CELL / 2;
        const depth = toCam({ x: mx, y: (h00 + h11) / 2, z: mz }).z;
        if (depth < -CELL) continue;
        quads.push({ i, j, x0, z0, h00, h10, h11, h01, depth });
      }
    }
    quads.sort((a, b) => b.depth - a.depth);
    const lift = (h) => (h < 0 ? h * 0.22 : h);
    for (const q of quads) {
      const pts = [
        { x: q.x0, y: lift(q.h00), z: q.z0 },
        { x: q.x0 + CELL, y: lift(q.h10), z: q.z0 },
        { x: q.x0 + CELL, y: lift(q.h11), z: q.z0 + CELL },
        { x: q.x0, y: lift(q.h01), z: q.z0 + CELL },
      ];
      // Face normal for sun shading.
      const nrm = norm(cross(sub(pts[1], pts[0]), sub(pts[3], pts[0])));
      const lit = 0.58 + 0.55 * Math.max(0, dot(nrm, SUN));
      const hAvg = (q.h00 + q.h10 + q.h11 + q.h01) / 4;
      const slope = Math.max(Math.abs(q.h10 - q.h00), Math.abs(q.h01 - q.h00)) / CELL;
      const col = shade(groundColour(hAvg, slope, q.x0, q.z0), lit);
      const dist = Math.hypot(q.x0 + CELL / 2 - cam.pos.x, q.z0 + CELL / 2 - cam.pos.z);
      poly(pts, fogged(col, dist));
    }
  }

  // --- runway & airfield -------------------------------------------------------
  function drawRunway(time) {
    const y = RUNWAY.elevation + 0.35;
    const hw = RUNWAY.halfWidth;
    // Apron + taxiway first (under the strip).
    poly([{ x: 40, y: y - 0.1, z: -260 }, { x: 300, y: y - 0.1, z: -260 },
          { x: 300, y: y - 0.1, z: 560 }, { x: 40, y: y - 0.1, z: 560 }], '#8d9299');
    poly([{ x: -hw - 9, y, z: RUNWAY.z0 - 26 }, { x: hw + 9, y, z: RUNWAY.z0 - 26 },
          { x: hw + 9, y, z: RUNWAY.z1 + 26 }, { x: -hw - 9, y, z: RUNWAY.z1 + 26 }], '#565d63');
    poly([{ x: -hw, y: y + 0.05, z: RUNWAY.z0 }, { x: hw, y: y + 0.05, z: RUNWAY.z0 },
          { x: hw, y: y + 0.05, z: RUNWAY.z1 }, { x: -hw, y: y + 0.05, z: RUNWAY.z1 }], '#3d4349');
    // Threshold piano keys, centreline dashes, touchdown marks.
    for (const end of [RUNWAY.z0 + 14, RUNWAY.z1 - 14]) {
      for (let i = -3; i <= 3; i++) {
        if (i === 0) continue;
        const x = i * 5.4;
        poly([{ x: x - 1.5, y: y + 0.12, z: end - 13 }, { x: x + 1.5, y: y + 0.12, z: end - 13 },
              { x: x + 1.5, y: y + 0.12, z: end + 13 }, { x: x - 1.5, y: y + 0.12, z: end + 13 }], '#e8ecee');
      }
    }
    for (let z = RUNWAY.z0 + 70; z < RUNWAY.z1 - 60; z += 62) {
      poly([{ x: -1.1, y: y + 0.12, z }, { x: 1.1, y: y + 0.12, z },
            { x: 1.1, y: y + 0.12, z: z + 34 }, { x: -1.1, y: y + 0.12, z: z + 34 }], '#f2f4f5');
    }
    for (const s of [-1, 1]) {
      for (const dz of [150, 210]) {
        poly([{ x: s * 9 - 2.4, y: y + 0.12, z: RUNWAY.z0 + dz }, { x: s * 9 + 2.4, y: y + 0.12, z: RUNWAY.z0 + dz },
              { x: s * 9 + 2.4, y: y + 0.12, z: RUNWAY.z0 + dz + 42 }, { x: s * 9 - 2.4, y: y + 0.12, z: RUNWAY.z0 + dz + 42 }], '#e8ecee');
      }
    }
    // Edge lights, lit amber; PAPI boxes beside the south threshold.
    for (let z = RUNWAY.z0; z <= RUNWAY.z1; z += 92) {
      for (const s of [-1, 1]) {
        const p = proj({ x: s * (hw + 4), y: y + 1.2, z });
        if (!p) continue;
        const r = clamp(260 / p.z, 1.2, 5);
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,196,86,0.95)'; ctx.fill();
      }
    }
    for (let i = 0; i < 4; i++) {
      const p = proj({ x: -hw - 16 - i * 7, y: y + 1.4, z: RUNWAY.z0 + 150 });
      if (!p) continue;
      ctx.beginPath(); ctx.arc(p.x, p.y, clamp(300 / p.z, 1.5, 6), 0, Math.PI * 2);
      ctx.fillStyle = i < 2 ? '#ff5a4e' : '#ffffff'; ctx.fill();
    }
    void time;
  }

  function drawAirfield(time) {
    const gy = RUNWAY.elevation;
    // Control tower: shaft + glass cab + roof.
    const t = AIRFIELD.tower;
    box(t.x, gy, t.z, 15, 34, 15, 0.2, [226, 220, 204], [90, 96, 104]);
    box(t.x, gy + 34, t.z, 21, 9, 21, 0.2, [64, 110, 138], [70, 76, 84]);
    // Beacon flashing on the cab roof.
    const bp = proj({ x: t.x, y: gy + 46, z: t.z });
    if (bp && Math.sin(time * 3.4) > 0.2) {
      ctx.beginPath(); ctx.arc(bp.x, bp.y, clamp(420 / bp.z, 2, 7), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(120,255,170,0.95)'; ctx.fill();
    }
    // Hangars: walls + half-cylinder roof in segments.
    for (const hg of AIRFIELD.hangars) {
      box(hg.x, gy, hg.z, 56, 15, 74, 0, [176, 182, 188], [120, 128, 136]);
      const seg = 7;
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI, a1 = ((i + 1) / seg) * Math.PI;
        const p = (a, zz) => ({ x: hg.x + Math.cos(a) * 28, y: gy + 15 + Math.sin(a) * 13, z: zz });
        poly([p(a0, hg.z - 37), p(a1, hg.z - 37), p(a1, hg.z + 37), p(a0, hg.z + 37)],
          fogged(shade([196, 84, 62], 0.72 + 0.4 * Math.sin((a0 + a1) / 2)),
            Math.hypot(hg.x - cam.pos.x, hg.z - cam.pos.z)));
      }
      // Hangar door facing the apron.
      poly([{ x: hg.x - 28.3, y: gy, z: hg.z - 26 }, { x: hg.x - 28.3, y: gy, z: hg.z + 26 },
            { x: hg.x - 28.3, y: gy + 19, z: hg.z + 26 }, { x: hg.x - 28.3, y: gy + 19, z: hg.z - 26 }], '#4c565f');
    }
    // Windsock: pole + orange cone swinging with the breeze.
    const w = AIRFIELD.windsock;
    line3({ x: w.x, y: gy, z: w.z }, { x: w.x, y: gy + 13, z: w.z }, '#d8dde2', 2.5);
    const sway = Math.sin(time * 1.7) * 0.35;
    const tip = { x: w.x + Math.sin(2.4 + sway) * 11, y: gy + 11.4, z: w.z + Math.cos(2.4 + sway) * 11 };
    line3({ x: w.x, y: gy + 12.6, z: w.z }, tip, '#f07f2e', 5);
    // Fuel drums and crates by the apron.
    for (let i = 0; i < 5; i++) {
      box(96 + (i % 3) * 7, gy, -40 + Math.floor(i / 3) * 7, 4.6, 6, 4.6, i * 0.4,
        i % 2 ? [196, 84, 62] : [74, 110, 150], [60, 64, 70]);
    }
    // Parked sister aeroplane on the apron, tail to the tower.
    drawPlaneModel({ x: 150, y: gy + 3.2, z: 60 }, basis(2.55, 0, 0), 0, false);
  }

  // --- scenery -----------------------------------------------------------------
  function drawScenery(time) {
    const items = [];
    const push = (x, z, fn) => {
      const d = Math.hypot(x - cam.pos.x, z - cam.pos.z);
      items.push({ d, fn });
    };
    for (const t of TREES) {
      const d = Math.hypot(t.x - cam.pos.x, t.z - cam.pos.z);
      if (d > 2600) continue;
      push(t.x, t.z, () => {
        const hgt = 23 * t.s, wid = 9.5 * t.s;
        const green = mix([38, 92, 52], [74, 132, 66], t.tone);
        const dist = Math.hypot(t.x - cam.pos.x, t.z - cam.pos.z);
        // Two crossed triangles read as a pine from any heading.
        poly([{ x: t.x - wid, y: t.h, z: t.z }, { x: t.x + wid, y: t.h, z: t.z },
              { x: t.x, y: t.h + hgt, z: t.z }], fogged(shade(green, 0.85), dist));
        poly([{ x: t.x, y: t.h, z: t.z - wid }, { x: t.x, y: t.h, z: t.z + wid },
              { x: t.x, y: t.h + hgt, z: t.z }], fogged(shade(green, 1.08), dist));
        line3({ x: t.x, y: t.h, z: t.z }, { x: t.x, y: t.h + 3.4 * t.s, z: t.z }, '#5a4230', 2);
      });
    }
    const wallTones = [[232, 222, 200], [238, 206, 178], [214, 224, 232], [240, 232, 214], [226, 198, 188]];
    const roofTones = [[176, 84, 62], [150, 72, 58], [96, 110, 128], [188, 102, 66]];
    for (const hs of HOUSES) {
      if (Math.hypot(hs.x - cam.pos.x, hs.z - cam.pos.z) > 4200) continue;
      push(hs.x, hs.z, () => {
        const wall = wallTones[Math.floor(hs.tone * wallTones.length) % wallTones.length];
        const roof = roofTones[Math.floor(hs.tone * 7.3) % roofTones.length];
        box(hs.x, hs.h - 1, hs.z, hs.w, hs.tall, hs.d, hs.rot, wall, shade(roof, 0.9));
        gable(hs.x, hs.h - 1 + hs.tall, hs.z, hs.w + 2.4, hs.w * 0.34, hs.d + 2.4, hs.rot, roof);
        // Lit windows on the harbour side when close.
        if (Math.hypot(hs.x - cam.pos.x, hs.z - cam.pos.z) < 1500) {
          for (let i = 0; i < 3; i++) {
            const p = proj({
              x: hs.x + (hash2(hs.x, i) - 0.5) * hs.w * 0.7,
              y: hs.h + hs.tall * (0.35 + 0.3 * (i % 2)),
              z: hs.z - hs.d / 2 - 0.4,
            });
            if (!p) continue;
            ctx.fillStyle = 'rgba(255,214,130,0.95)';
            const s = clamp(340 / p.z, 1, 5);
            ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s * 1.3);
          }
        }
      });
    }
    for (const tb of TURBINES) {
      push(tb.x, tb.z, () => {
        const top = { x: tb.x, y: tb.h + 74, z: tb.z };
        line3({ x: tb.x, y: tb.h, z: tb.z }, top, '#eef2f4', clamp(900 / Math.max(60, Math.hypot(tb.x - cam.pos.x, tb.z - cam.pos.z)), 1.5, 7));
        // Rotor faces the prevailing west wind; blades turn slowly.
        const hub = { x: top.x - 5, y: top.y, z: top.z };
        for (let i = 0; i < 3; i++) {
          const a = time * 0.9 + tb.phase + (i * Math.PI * 2) / 3;
          line3(hub, { x: hub.x, y: hub.y + Math.cos(a) * 34, z: hub.z + Math.sin(a) * 34 }, '#f4f7f9', 3);
        }
        const hp = proj(hub);
        if (hp) { ctx.beginPath(); ctx.arc(hp.x, hp.y, 3, 0, Math.PI * 2); ctx.fillStyle = '#dfe6ea'; ctx.fill(); }
      });
    }
    for (const b of BOATS) {
      push(b.x, b.z, () => {
        const bob = Math.sin(time * 1.3 + b.x) * 0.5;
        const cs = Math.cos(b.rot), sn = Math.sin(b.rot);
        const pt = (lx, ly, lz) => ({ x: b.x + lx * cs + lz * sn, y: ly + bob, z: b.z - lx * sn + lz * cs });
        poly([pt(-4, 1, -16), pt(4, 1, -16), pt(3, 4.4, 8), pt(0, 4.8, 19), pt(-3, 4.4, 8)],
          fogged([226, 230, 232], Math.hypot(b.x - cam.pos.x, b.z - cam.pos.z)));
        line3(pt(0, 4, 2), pt(0, 26, 2), '#7a5c40', 2.5);
        poly([pt(0, 25, 2), pt(0, 6, 2), pt(0, 7, -13)], 'rgba(250,248,240,0.96)');
        poly([pt(0, 23, 3), pt(0, 6, 3), pt(0, 7, 15)], 'rgba(240,236,224,0.92)');
      });
    }
    // Lighthouse on its point, lamp sweeping.
    const lh = AIRFIELD.lighthouse;
    push(lh.x, lh.z, () => {
      const base = terrainHeight(lh.x, lh.z);
      for (let i = 0; i < 5; i++) {
        box(lh.x, base + i * 11, lh.z, 13 - i * 1.1, 11, 13 - i * 1.1, 0.4,
          i % 2 ? [196, 64, 54] : [240, 238, 230], [70, 74, 80]);
      }
      box(lh.x, base + 55, lh.z, 9, 7, 9, 0.4, [40, 48, 56], [40, 44, 50]);
      const lamp = proj({ x: lh.x, y: base + 58.5, z: lh.z });
      if (lamp) {
        const sweep = 0.55 + 0.45 * Math.sin(time * 0.8);
        const g = ctx.createRadialGradient(lamp.x, lamp.y, 1, lamp.x, lamp.y, 46 * sweep + 8);
        g.addColorStop(0, 'rgba(255,246,190,0.95)');
        g.addColorStop(1, 'rgba(255,246,190,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(lamp.x, lamp.y, 46 * sweep + 8, 0, Math.PI * 2); ctx.fill();
      }
      box(lh.x + 34, base, lh.z + 18, 30, 13, 22, 0.3, [232, 224, 206], [176, 84, 62]);
      gable(lh.x + 34, base + 13, lh.z + 18, 32, 8, 24, 0.3, [176, 84, 62]);
    });
    items.sort((a, b) => b.d - a.d);
    for (const it of items) it.fn();

    // Clouds last among scenery: soft overlapping ellipses, always face-on.
    const clouds = CLOUDS
      .map((c) => ({ c, d: Math.hypot(c.x - cam.pos.x, c.z - cam.pos.z) }))
      .sort((a, b) => b.d - a.d);
    for (const { c } of clouds) {
      const x = c.x + ((time * c.drift) % 900);
      const p = proj({ x, y: c.y, z: c.z });
      if (!p || p.z < 200) continue;
      const s = (c.s / p.z) * cam.focal * 0.5;
      if (s < 6) continue;
      ctx.fillStyle = 'rgba(255,255,255,0.82)';
      for (let i = 0; i < 5; i++) {
        const ox = (hash2(c.x, i) - 0.5) * s * 1.7;
        const oy = (hash2(i, c.z) - 0.5) * s * 0.34;
        const r = s * (0.34 + hash2(i * 3, c.x) * 0.3);
        ctx.beginPath();
        ctx.ellipse(p.x + ox, p.y + oy, r, r * 0.46, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(214,228,240,0.55)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + s * 0.16, s * 0.85, s * 0.2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // --- course rings --------------------------------------------------------------
  function drawRings(state, time) {
    const { nextRing, passed } = state;
    // Far rings first so the active one paints on top.
    const order = COURSE.map((r, i) => ({ r, i, d: Math.hypot(r.x - cam.pos.x, r.z - cam.pos.z) }))
      .sort((a, b) => b.d - a.d);
    for (const { r, i } of order) {
      const isNext = i === nextRing;
      const done = passed.has(i);
      const u = norm(cross(r.dir, { x: 0, y: 1, z: 0 }));
      const v = cross(r.dir, u);
      const pts = [];
      const SEG = 42;
      for (let k = 0; k <= SEG; k++) {
        const a = (k / SEG) * Math.PI * 2;
        pts.push(add({ x: r.x, y: r.y, z: r.z },
          add(mul(u, Math.cos(a) * r.radius), mul(v, Math.sin(a) * r.radius))));
      }
      const centre = proj({ x: r.x, y: r.y, z: r.z });
      if (!centre) continue;
      const width = clamp(5200 / centre.z, 1.6, 15);
      // Translucent disc + light pillar on the active ring: impossible to miss.
      if (isNext) {
        const pulse = 0.10 + 0.05 * Math.sin(time * 4);
        poly(pts.slice(0, SEG), `rgba(255,190,64,${pulse})`);
        const gy = Math.max(0, terrainHeight(r.x, r.z));
        ctx.save();
        ctx.setLineDash([10, 12]);
        line3({ x: r.x, y: gy, z: r.z }, { x: r.x, y: r.y - r.radius, z: r.z },
          'rgba(255,205,92,0.55)', 2.5);
        ctx.restore();
      }
      ctx.save();
      if (isNext) { ctx.shadowColor = 'rgba(255,178,44,0.95)'; ctx.shadowBlur = 18; }
      ctx.beginPath();
      let started = false;
      for (const p of pts) {
        const s = proj(p);
        if (!s) { started = false; continue; }
        if (!started) { ctx.moveTo(s.x, s.y); started = true; } else ctx.lineTo(s.x, s.y);
      }
      ctx.strokeStyle = done ? 'rgba(96,220,140,0.75)'
        : isNext ? '#ffb62c' : 'rgba(94,209,220,0.72)';
      ctx.lineWidth = isNext ? width * 1.25 : width;
      ctx.stroke();
      ctx.restore();
      // Ring number + distance on the active ring.
      if (isNext && centre.z < 5200) {
        ctx.font = `700 ${clamp(9000 / centre.z, 12, 30)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(20,26,32,0.55)';
        const label = `${i + 1} · ${Math.round(centre.z)} m`;
        const tw = ctx.measureText(label).width;
        ctx.beginPath();
        ctx.roundRect(centre.x - tw / 2 - 9, centre.y - r.radius * cam.focal / centre.z - 34, tw + 18, 26, 8);
        ctx.fill();
        ctx.fillStyle = '#ffd98a';
        ctx.fillText(label, centre.x, centre.y - r.radius * cam.focal / centre.z - 15);
      }
      // Small lights around the active ring, chasing.
      if (isNext) {
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2 + time * 1.6;
          const p = proj(add({ x: r.x, y: r.y, z: r.z },
            add(mul(u, Math.cos(a) * r.radius), mul(v, Math.sin(a) * r.radius))));
          if (!p) continue;
          ctx.beginPath(); ctx.arc(p.x, p.y, clamp(420 / p.z, 1.6, 6), 0, Math.PI * 2);
          ctx.fillStyle = '#fff3cf'; ctx.fill();
        }
      }
    }
  }

  // --- the aeroplane -------------------------------------------------------------
  // "Kestrel" — a low-wing taildragger in cream and ember red, built from
  // lofted fuselage rings, slab wings and a glass canopy. Local axes:
  // +x right wing, +y up, +z nose. Span 17 m, length 14.6 m.
  function drawPlaneModel(pos, b, propAngle, gearDown = true) {
    const P = (x, y, z) => add(pos, add(add(mul(b.r, x), mul(b.u, y)), mul(b.f, z)));
    const faces = [];
    const face = (pts, col) => {
      const depth = pts.reduce((s, p) => s + toCam(p).z, 0) / pts.length;
      faces.push({ pts, col, depth });
    };
    const CREAM = [244, 236, 218], RED = [198, 62, 44], DARK = [44, 48, 54];

    // Fuselage loft: stations from spinner to tail tip.
    const stations = [
      { z: 7.3, r: 0.12, y: 0.1 }, { z: 6.6, r: 0.95, y: 0.1 },
      { z: 5.2, r: 1.28, y: 0.15 }, { z: 3.2, r: 1.42, y: 0.25 },
      { z: 0.6, r: 1.5, y: 0.3 }, { z: -2.2, r: 1.28, y: 0.42 },
      { z: -4.6, r: 0.86, y: 0.62 }, { z: -6.4, r: 0.46, y: 0.85 },
      { z: -7.3, r: 0.16, y: 0.98 },
    ];
    const SIDES = 10;
    const ringPt = (st, k) => {
      const a = (k / SIDES) * Math.PI * 2;
      return P(Math.cos(a) * st.r, st.y + Math.sin(a) * st.r * 0.92, st.z);
    };
    for (let s = 0; s < stations.length - 1; s++) {
      for (let k = 0; k < SIDES; k++) {
        const a = (k / SIDES) * Math.PI * 2;
        // Ember cheatline along the flank, cream elsewhere, red cowling.
        let col = CREAM;
        if (stations[s].z > 4.6) col = RED;
        else if (Math.abs(Math.sin(a)) < 0.34 && Math.cos(a) !== 0) col = RED;
        const lit = 0.66 + 0.42 * Math.max(0, Math.sin(a) * 0.8 + Math.cos(a) * -0.35);
        face([ringPt(stations[s], k), ringPt(stations[s], k + 1),
              ringPt(stations[s + 1], k + 1), ringPt(stations[s + 1], k)], shade(col, lit));
      }
    }
    // Canopy: tinted bubble over the cockpit.
    const canopy = [
      { z: 3.1, r: 0.2, y: 1.35 }, { z: 2.2, r: 0.92, y: 1.42 },
      { z: 0.4, r: 1.02, y: 1.45 }, { z: -1.4, r: 0.78, y: 1.5 },
      { z: -2.4, r: 0.25, y: 1.55 },
    ];
    for (let s = 0; s < canopy.length - 1; s++) {
      for (let k = 0; k < 6; k++) {
        const a0 = (k / 6) * Math.PI, a1 = ((k + 1) / 6) * Math.PI;
        const pt = (st, a) => P(Math.cos(a) * st.r, st.y + Math.sin(a) * st.r * 0.78, st.z);
        const lit = 0.75 + 0.5 * Math.sin((a0 + a1) / 2);
        face([pt(canopy[s], a0), pt(canopy[s], a1), pt(canopy[s + 1], a1), pt(canopy[s + 1], a0)],
          shade([86, 156, 196], lit));
      }
    }
    // Main wing: tapered, slight dihedral, red tips.
    const wing = (x0, x1, col) => {
      const zc = 1.15, th = 0.34;
      const yAt = (x) => -0.55 + Math.abs(x) * 0.085;
      const chordAt = (x) => 3.5 - Math.abs(x) * 0.17;
      const c = [
        P(x0, yAt(x0), zc - chordAt(x0) / 2), P(x1, yAt(x1), zc - chordAt(x1) / 2),
        P(x1, yAt(x1), zc + chordAt(x1) / 2), P(x0, yAt(x0), zc + chordAt(x0) / 2),
        P(x0, yAt(x0) + th, zc - chordAt(x0) / 2), P(x1, yAt(x1) + th, zc - chordAt(x1) / 2),
        P(x1, yAt(x1) + th, zc + chordAt(x1) / 2), P(x0, yAt(x0) + th, zc + chordAt(x0) / 2),
      ];
      face([c[4], c[5], c[6], c[7]], shade(col, 1.06));
      face([c[0], c[3], c[2], c[1]], shade(col, 0.62));
      face([c[3], c[7], c[6], c[2]], shade(col, 0.9));
      face([c[0], c[1], c[5], c[4]], shade(col, 0.74));
      face([c[1], c[2], c[6], c[5]], shade(col, 0.82));
      face([c[0], c[4], c[7], c[3]], shade(col, 0.82));
    };
    wing(-8.5, -6.4, RED); wing(-6.4, 6.4, CREAM); wing(6.4, 8.5, RED);
    // Tailplane + fin + rudder flash.
    const tail = (x0, x1, col) => {
      const y = 0.95, zc = -6.15, chord = 1.9, th = 0.22;
      face([P(x0, y + th, zc - chord / 2), P(x1, y + th, zc - chord / 2),
            P(x1, y + th, zc + chord / 2), P(x0, y + th, zc + chord / 2)], shade(col, 1.05));
      face([P(x0, y, zc - chord / 2), P(x0, y, zc + chord / 2),
            P(x1, y, zc + chord / 2), P(x1, y, zc - chord / 2)], shade(col, 0.62));
      face([P(x0, y, zc + chord / 2), P(x0, y + th, zc + chord / 2),
            P(x1, y + th, zc + chord / 2), P(x1, y, zc + chord / 2)], shade(col, 0.88));
    };
    tail(-3.4, -2.2, RED); tail(-2.2, 2.2, CREAM); tail(2.2, 3.4, RED);
    face([P(0, 1.0, -4.9), P(0, 3.35, -6.1), P(0, 3.35, -7.15), P(0, 1.0, -7.3)], RED);
    face([P(0.14, 1.0, -4.9), P(0.14, 3.35, -6.1), P(0.14, 3.35, -7.15), P(0.14, 1.0, -7.3)], shade(RED, 0.8));

    faces.sort((a, b2) => b2.depth - a.depth);
    for (const f of faces) poly(f.pts, rgb(f.col));

    // Fixed gear: legs, spats and wheels; tailwheel.
    if (gearDown) {
      for (const s of [-1, 1]) {
        line3(P(s * 1.7, -0.9, 2.1), P(s * 2.5, -2.9, 2.5), '#3a3f46', 4);
        const wp = proj(P(s * 2.5, -3.25, 2.5));
        if (wp) {
          ctx.beginPath();
          ctx.ellipse(wp.x, wp.y, clamp(1500 / wp.z, 2, 15), clamp(1900 / wp.z, 2.5, 19), 0, 0, Math.PI * 2);
          ctx.fillStyle = '#22262b'; ctx.fill();
          ctx.beginPath();
          ctx.ellipse(wp.x, wp.y, clamp(700 / wp.z, 1, 7), clamp(900 / wp.z, 1.2, 9), 0, 0, Math.PI * 2);
          ctx.fillStyle = '#c8ccd0'; ctx.fill();
        }
      }
      line3(P(0, 0.55, -6.9), P(0, -0.5, -7.1), '#3a3f46', 3);
    }
    // Propeller: translucent disc + two blades + spinner.
    const hub = P(0, 0.12, 7.45);
    const hp = proj(hub);
    if (hp) {
      const rPx = (2.75 / hp.z) * cam.focal;
      ctx.beginPath();
      ctx.ellipse(hp.x, hp.y, rPx, rPx * 0.96, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(40,44,50,0.13)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(40,44,50,0.35)';
      ctx.lineWidth = 2; ctx.stroke();
      for (const s of [0, Math.PI]) {
        const a = propAngle + s;
        const tip = P(Math.cos(a) * 3.0, 0.12 + Math.sin(a) * 3.0, 7.45);
        line3(hub, tip, 'rgba(34,36,40,0.9)', clamp(900 / hp.z, 2, 9));
        const tip2 = P(Math.cos(a) * 2.55, 0.12 + Math.sin(a) * 2.55, 7.45);
        line3(tip2, tip, '#f4c542', clamp(900 / hp.z, 2, 9));
      }
      ctx.beginPath(); ctx.arc(hp.x, hp.y, clamp(650 / hp.z, 2, 11), 0, Math.PI * 2);
      ctx.fillStyle = '#c63e2c'; ctx.fill();
    }
    // Navigation lights: red left, green right, white tail — blink the strobe.
    const nav = [
      { p: P(-8.5, -0.35, 1.15), col: '#ff4a3d' },
      { p: P(8.5, -0.35, 1.15), col: '#3dff7a' },
      { p: P(0, 1.0, -7.35), col: '#ffffff' },
    ];
    for (const n of nav) {
      const p = proj(n.p);
      if (!p) continue;
      ctx.beginPath(); ctx.arc(p.x, p.y, clamp(300 / p.z, 1.4, 5), 0, Math.PI * 2);
      ctx.fillStyle = n.col; ctx.fill();
    }
    void DARK;
  }

  // Cockpit frame: glareshield, pillars and the nose over the panel.
  // The instrument panel itself is drawn by hud.js over this.
  function drawCockpitFrame(state, panelTop) {
    const { plane } = state;
    void plane;
    // Screen-space cockpit furniture, anchored to the instrument panel:
    // the red cowling over the glareshield, prop arc above it, and the
    // wing roots sweeping in from the lower corners.
    const cx = W / 2;
    const noseTop = panelTop - Math.round(H * 0.085);
    const w = W * 0.145;
    // Wing roots.
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + s * w * 0.72, panelTop + 4);
      ctx.lineTo(cx + s * W * 0.46, panelTop - H * 0.055);
      ctx.lineTo(cx + s * W * 0.5, panelTop + 4);
      ctx.closePath();
      const wg = ctx.createLinearGradient(cx, 0, cx + s * W * 0.5, 0);
      wg.addColorStop(0, '#e9dfc9'); wg.addColorStop(0.82, '#f4ecd8'); wg.addColorStop(1, '#c63e2c');
      ctx.fillStyle = wg; ctx.fill();
      ctx.strokeStyle = 'rgba(60,50,40,0.35)'; ctx.lineWidth = 1.4; ctx.stroke();
    }
    // Cowling.
    const grad = ctx.createLinearGradient(cx - w, 0, cx + w, 0);
    grad.addColorStop(0, '#8e2f22'); grad.addColorStop(0.5, '#d04a34'); grad.addColorStop(1, '#8e2f22');
    ctx.beginPath();
    ctx.moveTo(cx - w, panelTop + 8);
    ctx.quadraticCurveTo(cx - w * 0.62, noseTop + 12, cx, noseTop);
    ctx.quadraticCurveTo(cx + w * 0.62, noseTop + 12, cx + w, panelTop + 8);
    ctx.closePath();
    ctx.fillStyle = grad; ctx.fill();
    ctx.strokeStyle = 'rgba(70,24,16,0.55)'; ctx.lineWidth = 1.6; ctx.stroke();
    // Cowling fasteners + exhaust stubs.
    ctx.fillStyle = 'rgba(255,220,190,0.8)';
    for (const fx of [-0.62, -0.3, 0.3, 0.62]) {
      ctx.beginPath(); ctx.arc(cx + fx * w, panelTop - 12, 2.4, 0, Math.PI * 2); ctx.fill();
    }
    // Propeller: blurred arc + one blade pair, centred on the spinner.
    const hubY = noseTop + 6;
    ctx.beginPath();
    ctx.ellipse(cx, hubY, w * 1.28, H * 0.135, 0, Math.PI * 1.04, Math.PI * 1.96);
    ctx.strokeStyle = 'rgba(36,40,46,0.28)';
    ctx.lineWidth = 10; ctx.stroke();
    const a = state.propAngle;
    ctx.strokeStyle = 'rgba(30,32,36,0.55)';
    ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(a) * w * 1.24, hubY - Math.sin(a) * H * 0.13);
    ctx.lineTo(cx + Math.cos(a) * w * 1.24, hubY + Math.sin(a) * H * 0.13);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, hubY, 13, 0, Math.PI * 2);
    ctx.fillStyle = '#a93424'; ctx.fill();
    ctx.beginPath(); ctx.arc(cx - 4, hubY - 4, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,230,210,0.85)'; ctx.fill();
    // Windscreen pillars and top rail.
    ctx.fillStyle = '#232a31';
    const pillar = (x0, x1) => {
      ctx.beginPath();
      ctx.moveTo(x0, panelTop + 4); ctx.lineTo(x1, panelTop + 4);
      ctx.lineTo(x1 + (x1 < W / 2 ? W * 0.055 : -W * 0.055), 0);
      ctx.lineTo(x0 + (x0 < W / 2 ? W * 0.055 : -W * 0.055), 0);
      ctx.closePath(); ctx.fill();
    };
    pillar(0, W * 0.045);
    pillar(W * 0.955, W);
    ctx.fillRect(0, 0, W, Math.max(10, H * 0.022));
  }

  // --- frame ---------------------------------------------------------------------
  function draw(state) {
    const { plane, camMode, time } = state;
    // Camera placement.
    let camPos, camBasis;
    if (camMode === 'cockpit') {
      const b = basis(plane.heading, plane.pitch, plane.roll);
      camPos = add(plane, add(mul(b.u, 1.75), mul(b.f, 0.6)));
      camBasis = basis(plane.heading, plane.pitch - 0.045, plane.roll * 0.92);
    } else {
      const b = basis(plane.heading, plane.pitch, 0);
      // Slightly offset to starboard so the Kestrel reads in three-quarter
      // view — fuselage, canopy and tail all visible, not just the wing.
      camPos = add(plane, add(add(mul(b.f, -38), mul(b.r, 10.5)), { x: 0, y: 10, z: 0 }));
      // Keep the chase camera off the ground on low passes.
      const floorY = Math.max(terrainHeight(camPos.x, camPos.z), 0) + 6;
      if (camPos.y < floorY) camPos.y = floorY;
      const look = norm(sub(add(plane, mul(b.f, 62)), camPos));
      const lookHeading = Math.atan2(look.x, look.z);
      const lookPitch = Math.asin(clamp(look.y, -1, 1));
      camBasis = basis(lookHeading, lookPitch, plane.roll * 0.52);
    }
    cam = {
      pos: camPos, f: camBasis.f, r: camBasis.r, u: camBasis.u,
      focal: H * 0.92, cx: W / 2, cy: H * (camMode === 'cockpit' ? 0.46 : 0.44),
    };

    drawSky(time);
    drawSea(time);
    drawTerrain();
    drawRunway(time);
    drawScenery(time);
    drawAirfield(time);
    drawRings(state, time);

    if (camMode === 'chase') {
      // Soft shadow blob on the ground under the aeroplane.
      const gy = Math.max(terrainHeight(plane.x, plane.z), 0);
      const alt = plane.y - gy;
      if (alt < 420) {
        const sp = proj({ x: plane.x + alt * 0.35, y: gy + 0.6, z: plane.z - alt * 0.18 });
        if (sp) {
          const r = clamp((17 / sp.z) * cam.focal, 4, 90) * (1 + alt / 500);
          ctx.beginPath();
          ctx.ellipse(sp.x, sp.y, r, r * 0.34, 0, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(18,30,26,${clamp(0.34 - alt / 1600, 0.05, 0.34)})`;
          ctx.fill();
        }
      }
      drawPlaneModel(plane, basis(plane.heading, plane.pitch, plane.roll),
        state.propAngle, state.gearDown);
    }
    return { panelTop: H - Math.round(clamp(H * 0.205, 128, 190)) };
  }

  return { draw, drawCockpitFrame, size: () => ({ W, H }) };
}
