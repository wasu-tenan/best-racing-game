// game.js — Harbour Lights Grand Prix: game loop, input, camera, rendering.
// A complete top-down circuit racer: countdown start, 3 laps against 5 AI rivals,
// drift smoke and sparks, off-track slowdown, minimap, results. No network, no assets.

import { buildTrackCircuit, trackPointAt } from './track.js';
import { RaceCar, FIELD, racePositions, TOTAL_LAPS } from './cars.js';
import { ParticleSystem } from './particles.js';
import { SoundEngine } from './audio.js';
import { Hud } from './hud.js';

const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');
const VIEW_W = canvas.width;
const VIEW_H = canvas.height;

const params = new URLSearchParams(location.search);
const totalLaps = Math.max(1, Math.min(9, parseInt(params.get('laps') || '', 10) || TOTAL_LAPS));

const track = buildTrackCircuit();
const hud = new Hud(track);
const particles = new ParticleSystem();
const sound = new SoundEngine();

// ------------------------------------------------------------------ seeded scenery
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = mulberry32(20261203);
const speckles = [];
for (let i = 0; i < 900; i++) speckles.push({ x: rng() * 2200, y: rng() * 1350, r: 1 + rng() * 2.2, s: rng() });
const trees = [];
for (let i = 0; i < 90; i++) {
  const x = 60 + rng() * 2080;
  const y = 60 + rng() * 1230;
  trees.push({ x, y, r: 12 + rng() * 10, hue: 96 + rng() * 40 });
}
const boats = [];
for (let i = 0; i < 4; i++) boats.push({ x: 250 + i * 480 + rng() * 120, y: 1265 + rng() * 40, a: (rng() - 0.5) * 0.5 });

// ------------------------------------------------------------------ game state
// Player starts last (P6) and fights through the field; rivals take slots 0-4.
const cars = FIELD.map((spec, i) => new RaceCar(spec, spec.isPlayer ? 5 : i - 1, track));
const player = cars[0];
let state = 'menu'; // menu | countdown | racing | finished
let paused = false;
let raceTime = 0;
let countdownStep = -1;
let countdownTimer = 0;
let finishTimer = 0;
let cameraMode = 'chase'; // chase | overview
let camX = player.x;
let camY = player.y;
let camScale = 0.8;
let shake = 0;

const input = { up: false, down: false, left: false, right: false };

const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
};

window.addEventListener('keydown', (e) => {
  if (KEYMAP[e.code] !== undefined) {
    input[KEYMAP[e.code]] = true;
    e.preventDefault();
  }
  if (e.code === 'Enter' && state === 'menu') startRace();
  if (e.code === 'KeyR' && (state === 'racing' || state === 'finished')) restartRace();
  if ((e.code === 'KeyP' || e.code === 'Escape') && (state === 'racing' || state === 'countdown')) togglePause();
  if (e.code === 'KeyC') cameraMode = cameraMode === 'chase' ? 'overview' : 'chase';
  if (e.code === 'KeyM') sound.toggleMute();
  if (e.code === 'Space') e.preventDefault();
});
window.addEventListener('keyup', (e) => {
  if (KEYMAP[e.code] !== undefined) input[KEYMAP[e.code]] = false;
});
document.getElementById('start-button').addEventListener('click', () => {
  sound.unlock();
  startRace();
});
document.getElementById('race-again-button').addEventListener('click', restartRace);
document.getElementById('camera-button').addEventListener('click', () => {
  cameraMode = cameraMode === 'chase' ? 'overview' : 'chase';
});
document.getElementById('mute-button').addEventListener('click', () => sound.toggleMute());
canvas.addEventListener('mousedown', () => sound.unlock());

function resetCars() {
  cars.forEach((car, i) => {
    const fresh = new RaceCar(FIELD[i], FIELD[i].isPlayer ? 5 : i - 1, track);
    Object.assign(car, fresh);
  });
}

function startRace() {
  sound.unlock();
  resetCars();
  raceTime = 0;
  countdownStep = 0;
  countdownTimer = 0;
  finishTimer = 0;
  state = 'countdown';
  paused = false;
  hud.hideMenu();
  hud.hideResults();
  hud.showPause(false);
  hud.showCountdown(0);
  sound.countdownBeep(false);
  camX = player.x;
  camY = player.y;
}

function restartRace() {
  startRace();
}

function togglePause() {
  paused = !paused;
  hud.showPause(paused);
}

function finishCar(car, position) {
  car.finished = true;
  car.finishTime = raceTime;
  car.finishPosition = position;
  if (car.isPlayer) {
    sound.fanfare();
    hud.flashMessage(car.finishPosition === 1 ? '🏁 YOU WIN!' : `🏁 P${car.finishPosition} — race complete`);
  }
}

// ------------------------------------------------------------------ update
function update(dt) {
  if (state === 'countdown') {
    countdownTimer += dt;
    const step = Math.floor(countdownTimer / 0.8);
    if (step !== countdownStep && step < 3) {
      countdownStep = step;
      hud.showCountdown(step);
      sound.countdownBeep(false);
    }
    if (countdownTimer >= 2.4) {
      state = 'racing';
      raceTime = 0;
      cars.forEach((c) => { c.lapStartTime = 0; });
      hud.showCountdown(3);
      sound.countdownBeep(true);
      setTimeout(() => hud.showCountdown(-1), 700);
      hud.flashMessage('GO! — 3 laps, beat the field');
    }
    return;
  }
  if (state !== 'racing' && state !== 'finished') return;

  raceTime += dt;
  const ordered = racePositions(cars);
  cars.forEach((car) => {
    if (car.finished) return;
    if (car.isPlayer) car.driveWithInput(dt, input, track);
    else car.driveAI(dt, track, raceTime, cars, player.totalProgress);
    car.updateLapTracking(track, raceTime);
    if (car.lap > totalLaps) finishCar(car, ordered.indexOf(car) + 1);
  });

  // Particles: drift smoke at the rear wheels, sparks on a scrape, dust off-track.
  for (const car of cars) {
    if (car.finished) continue;
    const bx = car.x - Math.cos(car.angle) * 16;
    const by = car.y - Math.sin(car.angle) * 16;
    if (car.drift > 0.45 && Math.abs(car.speed) > 200) {
      particles.spawnSmoke(bx, by, -Math.cos(car.angle) * car.speed * 0.12, -Math.sin(car.angle) * car.speed * 0.12);
    }
    if (car.scraping) {
      particles.spawnSparks(car.x + Math.cos(car.angle) * 10, car.y + Math.sin(car.angle) * 10, 0, 0);
    }
    if (car.offTrack && Math.abs(car.speed) > 150 && Math.random() < 0.5) {
      particles.spawnDust(bx, by);
    }
  }
  particles.update(dt);

  // Sound follows the player.
  sound.setEngine(Math.min(1, Math.abs(player.speed) / player.topSpeed), state === 'racing');
  sound.setSkid(player.drift);

  // Camera: chase the player with a lookahead, or pull back to the whole circuit.
  const targetScale = cameraMode === 'overview' ? 0.56 : 0.8;
  camScale += (targetScale - camScale) * Math.min(1, dt * 3);
  if (cameraMode === 'overview') {
    camX += (1100 - camX) * Math.min(1, dt * 3);
    camY += (675 - camY) * Math.min(1, dt * 3);
  } else {
    const look = 130;
    const tx = player.x + Math.cos(player.angle) * look;
    const ty = player.y + Math.sin(player.angle) * look;
    camX += (tx - camX) * Math.min(1, dt * 4);
    camY += (ty - camY) * Math.min(1, dt * 4);
  }
  shake = Math.min(1, Math.abs(player.speed) / player.topSpeed) * (cameraMode === 'chase' ? 2.2 : 0);

  // Results once the player is done and the field has settled (or 10 s pass).
  if (state === 'racing' && player.finished) {
    finishTimer += dt;
    if (cars.every((c) => c.finished) || finishTimer > 10) {
      state = 'finished';
      const standings = racePositions(cars);
      hud.showResults(standings, player);
    }
  }
}

// ------------------------------------------------------------------ rendering
function drawBackground() {
  // Grass.
  ctx.fillStyle = '#3f7d3a';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  for (const s of speckles) {
    ctx.fillRect(s.x, s.y, s.r, s.r);
  }
  // Harbour water along the bottom, with a sand strip above it.
  ctx.fillStyle = '#d9c08a';
  ctx.fillRect(0, 1170, 2200, 40);
  ctx.fillStyle = '#2b6cb0';
  ctx.fillRect(0, 1210, 2200, 140);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2;
  for (let y = 1230; y < 1350; y += 22) {
    ctx.beginPath();
    for (let x = 0; x <= 2200; x += 55) {
      ctx.lineTo(x, y + Math.sin(x * 0.02 + y) * 3);
    }
    ctx.stroke();
  }
  for (const b of boats) {
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.a);
    ctx.fillStyle = '#f2f2f2';
    ctx.fillRect(-26, -8, 52, 16);
    ctx.fillStyle = '#c0392b';
    ctx.fillRect(-26, -8, 52, 5);
    ctx.restore();
  }
}

function drawTrack() {
  const pts = track.samples;
  const n = pts.length;
  // Asphalt: left edge forward, right edge back.
  ctx.beginPath();
  ctx.moveTo(pts[0].x + pts[0].nx * track.halfWidth, pts[0].y + pts[0].ny * track.halfWidth);
  for (let i = 1; i < n; i++) ctx.lineTo(pts[i].x + pts[i].nx * track.halfWidth, pts[i].y + pts[i].ny * track.halfWidth);
  for (let i = n - 1; i >= 0; i--) ctx.lineTo(pts[i].x - pts[i].nx * track.halfWidth, pts[i].y - pts[i].ny * track.halfWidth);
  ctx.closePath();
  ctx.fillStyle = '#41454d';
  ctx.fill();
  // Centre dashes.
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 3;
  ctx.setLineDash([26, 34]);
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < n; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);
  // White edge lines.
  for (const side of [1, -1]) {
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(pts[0].x + pts[0].nx * side * (track.halfWidth - 4), pts[0].y + pts[0].ny * side * (track.halfWidth - 4));
    for (let i = 1; i < n; i++) ctx.lineTo(pts[i].x + pts[i].nx * side * (track.halfWidth - 4), pts[i].y + pts[i].ny * side * (track.halfWidth - 4));
    ctx.closePath();
    ctx.stroke();
  }
  // Kerbs on the outside of sharp corners: alternating red/white blocks.
  for (let i = 0; i < n; i += 3) {
    const s = pts[i];
    if (Math.abs(s.curvature) < 0.0011) continue;
    const outer = s.curvature > 0 ? -1 : 1; // turning left => outside is right
    const ex = s.x + s.nx * outer * (track.halfWidth + 7);
    const ey = s.y + s.ny * outer * (track.halfWidth + 7);
    ctx.fillStyle = (Math.floor(i / 3) % 2 === 0) ? '#d23b2e' : '#f4f4f4';
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(s.angle);
    ctx.fillRect(-7, -7, 14, 14);
    ctx.restore();
  }
  // Chequered start/finish line at sample 0.
  const s0 = pts[0];
  ctx.save();
  ctx.translate(s0.x, s0.y);
  ctx.rotate(s0.angle);
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 8; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#111111' : '#f8f8f8';
      ctx.fillRect(-8 + r * 8, -track.halfWidth + c * (track.halfWidth * 2 / 8), 8, track.halfWidth * 2 / 8);
    }
  }
  ctx.restore();
}

function drawScenery() {
  // Trees (outside the road).
  for (const t of trees) {
    ctx.fillStyle = `hsl(${t.hue}, 45%, 26%)`;
    ctx.beginPath();
    ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `hsl(${t.hue}, 50%, 36%)`;
    ctx.beginPath();
    ctx.arc(t.x - t.r * 0.25, t.y - t.r * 0.25, t.r * 0.62, 0, Math.PI * 2);
    ctx.fill();
  }
  // Grandstands along the harbour-front straight.
  for (let g = 0; g < 3; g++) {
    const gx = 480 + g * 260;
    const gy = 990;
    ctx.fillStyle = '#5d6d7e';
    ctx.fillRect(gx, gy, 210, 46);
    ctx.fillStyle = '#8595a6';
    ctx.fillRect(gx, gy, 210, 12);
    ctx.fillStyle = '#e8b64c';
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 14; c++) {
        ctx.fillRect(gx + 8 + c * 14, gy + 16 + r * 13, 7, 7);
      }
    }
  }
  // Tyre stacks guarding the hairpin and the carousel.
  const stacks = [[1960, 640], [1980, 760], [1690, 130], [1450, 90], [330, 250], [180, 700]];
  for (const [sx, sy] of stacks) {
    for (let k = 0; k < 3; k++) {
      ctx.fillStyle = '#1c1c1c';
      ctx.beginPath();
      ctx.arc(sx + k * 4, sy + k * 16, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#555';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  // Harbour buildings, top-left.
  ctx.fillStyle = '#8e6f4d';
  ctx.fillRect(120, 90, 150, 90);
  ctx.fillStyle = '#6e5640';
  ctx.fillRect(120, 90, 150, 18);
  ctx.fillStyle = '#7d9db5';
  ctx.fillRect(300, 70, 110, 70);
}

function drawRaceCar(car) {
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.angle);
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(2, 3, 24, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  // Wheels.
  ctx.fillStyle = '#141414';
  ctx.fillRect(-16, -14, 10, 6);
  ctx.fillRect(8, -14, 10, 6);
  ctx.fillRect(-16, 8, 10, 6);
  ctx.fillRect(8, 8, 10, 6);
  // Body: nose, cockpit, tail — silhouette varies by car number.
  const variant = car.number % 3;
  ctx.fillStyle = car.colour;
  ctx.beginPath();
  ctx.moveTo(24, 0);
  ctx.lineTo(14, -11);
  ctx.lineTo(-14, -11);
  ctx.lineTo(-22, -8);
  ctx.lineTo(-22, 8);
  ctx.lineTo(-14, 11);
  ctx.lineTo(14, 11);
  ctx.closePath();
  ctx.fill();
  if (variant === 1) {
    // Rear spoiler.
    ctx.fillStyle = car.accent;
    ctx.fillRect(-25, -13, 5, 26);
  } else if (variant === 2) {
    // Side pods.
    ctx.fillStyle = car.accent;
    ctx.fillRect(-6, -14, 16, 4);
    ctx.fillRect(-6, 10, 16, 4);
  }
  // Windshield + cockpit.
  ctx.fillStyle = '#20262e';
  ctx.beginPath();
  ctx.moveTo(12, -7);
  ctx.lineTo(2, -7);
  ctx.lineTo(0, 7);
  ctx.lineTo(12, 7);
  ctx.closePath();
  ctx.fill();
  // Number roundel.
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(-8, 0, 6.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#111111';
  ctx.font = 'bold 8px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(car.number), -8, 0.5);
  // Player ring so the eye finds your car at a glance.
  if (car.isPlayer) {
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 30, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawSpeedLines() {
  const f = Math.min(1, Math.abs(player.speed) / player.topSpeed);
  if (f < 0.65 || state !== 'racing') return;
  ctx.strokeStyle = `rgba(255,255,255,${(f - 0.65) * 0.9})`;
  ctx.lineWidth = 2;
  const cx = VIEW_W / 2;
  const cy = VIEW_H / 2;
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + raceTime * 0.4;
    const r0 = 330 + (i % 3) * 40;
    const r1 = r0 + 60 * f;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }
}

function drawScene() {
  ctx.clearRect(0, 0, VIEW_W, VIEW_H);
  const shx = (Math.random() - 0.5) * shake;
  const shy = (Math.random() - 0.5) * shake;
  ctx.save();
  ctx.translate(VIEW_W / 2, VIEW_H / 2);
  ctx.scale(camScale, camScale);
  ctx.translate(-camX + shx, -camY + shy);
  drawBackground();
  drawTrack();
  drawScenery();
  const ordered = racePositions(cars);
  for (let i = ordered.length - 1; i >= 0; i--) drawRaceCar(ordered[i]);
  particles.draw(ctx);
  ctx.restore();
  drawSpeedLines();
  // Vignette: speed you can see in the frame.
  const grad = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.45, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.75);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
}

// ------------------------------------------------------------------ main loop
let lastTime = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  if (!paused) update(dt);
  drawScene();
  if (state === 'racing' || state === 'finished' || state === 'countdown') {
    const ordered = racePositions(cars);
    hud.updateReadouts(player, ordered.indexOf(player) + 1, cars.length, raceTime, totalLaps);
  }
  hud.drawMinimap(cars, player);
  requestAnimationFrame(frame);
}

// Debug handle for play-testing: state, cars and controls, nothing the game needs.
window.HLG = {
  get state() { return paused ? 'paused' : state; },
  get raceTime() { return raceTime; },
  get totalLaps() { return totalLaps; },
  player,
  cars,
  track,
  startRace,
  restartRace,
  setCamera(mode) { cameraMode = mode; },
};

hud.showMenu();
requestAnimationFrame(frame);
