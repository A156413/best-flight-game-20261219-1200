// SKYWARD — Ember Coast: the island itself.
// Everything is analytic / seeded-hash procedural: no assets, no network.
// World axes: x = east, y = up (metres), z = north. Heading 0 = north (+z),
// growing clockwise seen from above, like a compass.

export const RUNWAY = {
  x: 0, z0: -620, z1: 620, halfWidth: 23, elevation: 7,
  // threshold the player starts on, facing north
  start: { x: 0, z: -520 },
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// Deterministic 2D hash in [0,1) — scenery placement and colour jitter.
export function hash2(x, z) {
  let h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

// Layered ridged "noise" from sines: cheap, smooth, and the same every run.
function ridge(x, z) {
  const a = Math.sin(x * 0.0016 + Math.sin(z * 0.0011) * 2.1);
  const b = Math.cos(z * 0.0019 + Math.sin(x * 0.0013) * 1.7);
  const c = Math.sin((x + z) * 0.00062 + 1.3);
  const d = Math.sin(x * 0.0061) * Math.cos(z * 0.0053);
  return a * 0.42 + b * 0.34 + c * 0.38 + d * 0.10; // roughly [-1.24, 1.24]
}

/**
 * Terrain height in metres at (x,z). An island: a volcanic ridge runs up the
 * north-west, farmland and the airfield sit on the flat south shore, and the
 * ground falls away to sea (y < 0) all around the coast.
 */
export function terrainHeight(x, z) {
  // Island falloff: an ellipse centred a little north of the airfield.
  const ex = x / 4700, ez = (z - 500) / 5200;
  const d = Math.sqrt(ex * ex + ez * ez);
  const coast = smooth(1.06, 0.62, d); // 1 inland, 0 out at sea

  // Mountain massif biased to the north-west, gentle hills elsewhere.
  const massif = smooth(-200, 3600, z - x * 0.55);
  const r = ridge(x, z);
  let h = -26 + coast * (34 + Math.max(0, r) * (90 + massif * 330) + massif * 120);
  // A carved valley the course threads on the east side.
  const valley = Math.exp(-Math.pow((x - 2100 + Math.sin(z * 0.0007) * 500) / 620, 2));
  h -= coast * valley * 55;
  // Ember Peak, the island's named summit, north-west.
  const px = x + 1900, pz = z - 2900;
  h += 300 * Math.exp(-(px * px + pz * pz) / (2 * 850 * 850)) * coast;

  // Flatten the airfield plateau (runway + apron + tower).
  const airfield = smooth(560, 240, Math.abs(x)) * smooth(1150, 820, Math.abs(z));
  h = lerp(h, RUNWAY.elevation, airfield);
  // Flatten Port Ember, the harbour town east of the field.
  const town = smooth(620, 330, Math.hypot(x - 980, z + 260));
  h = lerp(h, 11, town * 0.92);
  // Flatten the lighthouse point on the south-east shore.
  const point = smooth(420, 200, Math.hypot(x - 1750, z + 1450));
  h = lerp(h, 14, point * 0.9);
  return h;
}

export function isRunway(x, z) {
  return Math.abs(x - RUNWAY.x) <= RUNWAY.halfWidth && z >= RUNWAY.z0 && z <= RUNWAY.z1;
}

// The trial course: ten rings around the island, then home to land.
// `dir` is the intended direction of travel through the ring (unit, xz-plane
// plus a little climb/descent), used for pass detection and ring orientation.
function ring(x, y, z, dx, dz, dy = 0) {
  const len = Math.hypot(dx, dz, dy);
  return { x, y, z, radius: 34, dir: { x: dx / len, y: dy / len, z: dz / len } };
}

export const COURSE = [
  ring(60, 215, 1250, 0.25, 1, 0.06),        // 1 climb-out over the north fence
  ring(900, 230, 2050, 1, 0.45, 0.05),       // 2 east shoulder
  ring(2050, 190, 1500, 0.55, -1, -0.04),    // 3 down into the east valley
  ring(2350, 130, 250, -0.15, -1, -0.02),    // 4 valley floor, river below
  ring(1900, 170, -1050, -0.7, -0.7, 0.03),  // 5 lighthouse turn
  ring(700, 210, -1850, -1, -0.25, 0.05),    // 6 south coast run
  ring(-800, 260, -1650, -0.85, 0.5, 0.08),  // 7 west headland climb
  ring(-1850, 430, -350, -0.3, 1, 0.10),     // 8 up the massif flank
  ring(-1750, 560, 1500, 0.45, 1, 0.04),     // 9 Ember Peak shoulder
  ring(-650, 380, 2350, 0.8, -0.6, -0.10),   // 10 descent gate, field in sight
];

// Named landmarks, drawn on the minimap and used for flavour text.
export const LANDMARKS = [
  { name: 'Ember Field', x: 0, z: 0 },
  { name: 'Port Ember', x: 980, z: -260 },
  { name: 'Lighthouse Point', x: 1750, z: -1450 },
  { name: 'Ember Peak', x: -1900, z: 2900 },
  { name: 'Kestrel Valley', x: 2250, z: 700 },
];

// --- Scenery placement (seeded, generated once) -----------------------------

function scatter(count, accept) {
  const out = [];
  let guard = count * 40;
  while (out.length < count && guard-- > 0) {
    const i = out.length * 7 + guard;
    const x = (hash2(i, 13.7) - 0.5) * 9800;
    const z = (hash2(91.3, i) - 0.5) * 10400 + 400;
    const item = accept(x, z, i);
    if (item) out.push(item);
  }
  return out;
}

// Pine trees on the green slopes — not on the field, town, rock or sea.
export const TREES = scatter(1500, (x, z, i) => {
  const h = terrainHeight(x, z);
  if (h < 16 || h > 300) return null;
  if (Math.abs(x) < 420 && Math.abs(z) < 950) return null;
  if (Math.hypot(x - 980, z + 260) < 430) return null;
  if (hash2(x * 0.01, z * 0.01) < 0.35) return null; // clumping
  return { x, z, h, s: 0.75 + hash2(i, 3.1) * 0.9, tone: hash2(i, 7.7) };
});

// Port Ember: a grid of harbour houses with gabled roofs near the water.
export const HOUSES = (() => {
  const out = [];
  for (let gx = -4; gx <= 4; gx++) {
    for (let gz = -5; gz <= 5; gz++) {
      if (hash2(gx * 3.3, gz * 5.1) < 0.22) continue;
      const x = 980 + gx * 86 + (hash2(gx, gz) - 0.5) * 26;
      const z = -260 + gz * 82 + (hash2(gz, gx) - 0.5) * 24;
      const h = terrainHeight(x, z);
      if (h < 4) continue;
      out.push({
        x, z, h, w: 26 + hash2(gx * 9, gz) * 20, d: 24 + hash2(gx, gz * 9) * 18,
        tall: 13 + hash2(gx * 5, gz * 5) * 22, rot: (hash2(gx * 7, gz * 7) - 0.5) * 0.5,
        tone: hash2(gx * 11, gz * 11),
      });
    }
  }
  return out;
})();

// Wind turbines along the west ridge — blades turn in the renderer.
export const TURBINES = [
  { x: -1500, z: -900 }, { x: -1750, z: -250 }, { x: -1950, z: 450 },
  { x: -2050, z: 1150 }, { x: -1850, z: 1850 },
].map((t, i) => ({ ...t, h: terrainHeight(t.x, t.z), phase: i * 1.37 }));

// Boats moored off Port Ember and sailing the south bay.
export const BOATS = [
  { x: 1560, z: -520, rot: 0.4 }, { x: 1720, z: -180, rot: -0.3 },
  { x: 620, z: -1750, rot: 1.1 }, { x: -420, z: -2100, rot: 2.2 },
  { x: 2400, z: -900, rot: 0.9 },
];

// Clouds: soft billboards drifting slowly east.
export const CLOUDS = scatter(46, (x, z, i) => ({
  x, z, y: 780 + hash2(i, 4.4) * 460, s: 200 + hash2(i, 8.8) * 320,
  drift: 2 + hash2(i, 6.6) * 3,
}));

// Airfield buildings: tower, two hangars, fuel drums, windsock pole.
export const AIRFIELD = {
  tower: { x: 150, z: -120 },
  hangars: [{ x: 190, z: 260 }, { x: 205, z: 430 }],
  windsock: { x: -95, z: -430 },
  lighthouse: { x: 1750, z: -1450 },
};
