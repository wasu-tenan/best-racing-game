// track.js — Harbour Lights circuit: centreline spline, kerbs, lap + checkpoint logic.
// The circuit is one closed Catmull-Rom loop through hand-placed control points:
// a long harbour-front straight, a hairpin, a fast right side, a top carousel and
// a left-hand S-curves section. Nothing here is copied from any other game.

export const TRACK_HALF_WIDTH = 62; // road half-width in world units
export const WORLD_WIDTH = 2200;
export const WORLD_HEIGHT = 1350;

// Control points in a 1760x1080 design space, scaled into the world. The loop runs
// clockwise: start/finish on the harbour-front straight at the bottom.
const CONTROL_POINTS = [
  [430, 890], [700, 905], [1080, 895], [1420, 850],
  [1600, 760], [1640, 580], [1560, 420], [1600, 250],
  [1380, 150], [1080, 130], [760, 150], [480, 210],
  [300, 330], [400, 500], [240, 620], [310, 790],
];
const SCALE_X = WORLD_WIDTH / 1760;
const SCALE_Y = WORLD_HEIGHT / 1080;

const SAMPLE_STEP_PX = 8; // uniform arc-length spacing of the resampled centreline

function catmullRomPoint(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}

function denseCentreline() {
  const pts = CONTROL_POINTS.map(([x, y]) => ({ x: x * SCALE_X, y: y * SCALE_Y }));
  const n = pts.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let k = 0; k < 16; k++) out.push(catmullRomPoint(p0, p1, p2, p3, k / 16));
  }
  return out;
}

function resampleUniform(dense, step) {
  const samples = [{ x: dense[0].x, y: dense[0].y, dist: 0 }];
  let acc = 0;
  let prev = dense[0];
  for (let i = 1; i <= dense.length; i++) {
    const p = dense[i % dense.length];
    let dx = p.x - prev.x;
    let dy = p.y - prev.y;
    let seg = Math.hypot(dx, dy);
    while (acc + seg >= step) {
      const need = step - acc;
      const t = need / seg;
      const nx = prev.x + dx * t;
      const ny = prev.y + dy * t;
      samples.push({ x: nx, y: ny, dist: samples[samples.length - 1].dist + step });
      dx = p.x - nx;
      dy = p.y - ny;
      seg = Math.hypot(dx, dy);
      prev = { x: nx, y: ny };
      acc = 0;
    }
    acc += seg;
    prev = p;
  }
  return samples;
}

/** Build the circuit: uniform centreline samples with tangent, normal and curvature. */
export function buildTrackCircuit() {
  const samples = resampleUniform(denseCentreline(), SAMPLE_STEP_PX);
  const n = samples.length;
  const totalLength = samples[n - 1].dist + SAMPLE_STEP_PX;
  for (let i = 0; i < n; i++) {
    const a = samples[(i - 1 + n) % n];
    const b = samples[(i + 1) % n];
    const tx = b.x - a.x;
    const ty = b.y - a.y;
    const len = Math.hypot(tx, ty) || 1;
    samples[i].tx = tx / len;
    samples[i].ty = ty / len;
    samples[i].nx = -samples[i].ty; // left normal
    samples[i].ny = samples[i].tx;
    samples[i].angle = Math.atan2(samples[i].ty, samples[i].tx);
    // Curvature from the turn of the tangent across neighbours (radians per px).
    const aPrev = samples[(i - 2 + n) % n];
    const aNext = samples[(i + 2 + n) % n];
    const angPrev = Math.atan2(a.y - aPrev.y, a.x - aPrev.x);
    const angNext = Math.atan2(aNext.y - b.y, aNext.x - b.x);
    let d = angNext - angPrev;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    samples[i].curvature = d / (4 * SAMPLE_STEP_PX);
  }
  return {
    samples,
    count: n,
    totalLength,
    halfWidth: TRACK_HALF_WIDTH,
    startIndex: 0,
    // Checkpoints a car must pass (as fractions of a lap) before the start line counts.
    checkpoints: [0.25, 0.5, 0.75],
  };
}

/** Centreline sample at an arc distance along the lap (wraps). */
export function trackPointAt(track, distance) {
  const d = ((distance % track.totalLength) + track.totalLength) % track.totalLength;
  const idx = Math.floor(d / SAMPLE_STEP_PX) % track.count;
  return track.samples[idx];
}

/** Nearest centreline sample to (x, y), searching outward from a hint index. */
export function nearestTrackSample(track, x, y, hintIndex) {
  const n = track.count;
  let best = hintIndex | 0;
  let bestD2 = Infinity;
  // Coarse sweep every 4th sample, then refine around the winner.
  for (let i = 0; i < n; i += 4) {
    const s = track.samples[i];
    const dx = s.x - x;
    const dy = s.y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = i;
    }
  }
  for (let k = -6; k <= 6; k++) {
    const i = (best + k + n) % n;
    const s = track.samples[i];
    const dx = s.x - x;
    const dy = s.y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = i;
    }
  }
  const s = track.samples[best];
  const dx = x - s.x;
  const dy = y - s.y;
  return {
    index: best,
    distance: Math.sqrt(bestD2),
    lateral: dx * s.nx + dy * s.ny, // +ve = left of centreline
    along: s.dist,
  };
}

/** Largest |curvature| in the next `aheadPx` of track from a sample index. */
export function maxCurvatureAhead(track, index, aheadPx) {
  const steps = Math.ceil(aheadPx / SAMPLE_STEP_PX);
  let m = 0;
  for (let k = 0; k < steps; k++) {
    const c = Math.abs(track.samples[(index + k) % track.count].curvature);
    if (c > m) m = c;
  }
  return m;
}

/** Grid slot for a car: `slot` 0 is pole, pairs of slots sit behind the start line. */
export function gridSlotPosition(track, slot) {
  const row = Math.floor(slot / 2);
  const side = slot % 2 === 0 ? -1 : 1;
  const behind = 46 + row * 62;
  const d = track.totalLength - behind;
  const p = trackPointAt(track, d);
  return {
    x: p.x + p.nx * side * 30,
    y: p.y + p.ny * side * 30,
    angle: p.angle,
    sampleIndex: Math.floor(d / SAMPLE_STEP_PX) % track.count,
    along: d, // distance along the lap, so positions are right before the first update
  };
}
