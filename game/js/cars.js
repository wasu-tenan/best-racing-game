// cars.js — Race car physics and the AI drivers.
// One Car class serves the player and the five AI opponents; each car has its own
// top speed, acceleration, grip and steering so the field drives differently.

import { nearestTrackSample, trackPointAt, maxCurvatureAhead, gridSlotPosition } from './track.js';

export const TOTAL_LAPS = 3;

const TAU = Math.PI * 2;

function angleDelta(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  return d;
}

/** The six-car field: player last on the grid, five AI rivals with distinct handling. */
export const FIELD = [
  { name: 'YOU', colour: '#ffd21f', accent: '#1c1c1c', isPlayer: true, topSpeed: 432, accel: 300, grip: 3.4, steer: 2.9, number: 7 },
  { name: 'MARINA', colour: '#19b8c9', accent: '#083b40', isPlayer: false, topSpeed: 418, accel: 285, grip: 3.5, steer: 3.0, number: 12 },
  { name: 'KESTREL', colour: '#e5484d', accent: '#4d0d0f', isPlayer: false, topSpeed: 426, accel: 292, grip: 3.1, steer: 2.7, number: 23 },
  { name: 'PIER', colour: '#7ac74f', accent: '#1e3d10', isPlayer: false, topSpeed: 408, accel: 305, grip: 3.6, steer: 3.2, number: 31 },
  { name: 'TIDE', colour: '#ff7a1a', accent: '#4d2200', isPlayer: false, topSpeed: 422, accel: 278, grip: 3.2, steer: 2.8, number: 44 },
  { name: 'GULL', colour: '#8a6cff', accent: '#221052', isPlayer: false, topSpeed: 412, accel: 290, grip: 3.3, steer: 3.1, number: 56 },
];

export class RaceCar {
  constructor(spec, slot, track) {
    this.name = spec.name;
    this.colour = spec.colour;
    this.accent = spec.accent;
    this.isPlayer = spec.isPlayer;
    this.topSpeed = spec.topSpeed;
    this.accel = spec.accel;
    this.grip = spec.grip; // steering authority at speed
    this.steerRate = spec.steer;
    this.number = spec.number;
    const grid = gridSlotPosition(track, slot);
    this.x = grid.x;
    this.y = grid.y;
    this.angle = grid.angle;
    this.speed = 0;
    this.sampleIndex = grid.sampleIndex;
    this.prevIndex = grid.sampleIndex;
    this.hasStartedLap = false; // the grid sits before the line: first crossing starts lap 1
    this.lap = 1;
    this.progress = grid.along; // distance along current lap
    // One pixel per grid slot breaks the tie between the two cars sharing a
    // row, so the countdown shows the true grid order (player P6).
    this.totalProgress = grid.along - slot;
    this.checkpointsHit = [false, false, false];
    this.lapStartTime = 0;
    this.lastLapTime = null;
    this.bestLapTime = null;
    this.finished = false;
    this.finishTime = null;
    this.finishPosition = null;
    this.drift = 0; // 0..1, how hard the car is sliding
    this.offTrack = false;
    this.scraping = false;
    this.raceLineOffset = spec.isPlayer ? 0 : (slot % 3 - 1) * 22; // AI racing line offset
    this.wobbleSeed = Math.random() * 1000;
  }

  /** Advance lap/checkpoint bookkeeping from the car's nearest centreline sample. */
  updateLapTracking(track, raceTime) {
    const near = nearestTrackSample(track, this.x, this.y, this.sampleIndex);
    const prevIndex = this.prevIndex;
    this.sampleIndex = near.index;
    const frac = near.along / track.totalLength;
    for (let i = 0; i < track.checkpoints.length; i++) {
      if (frac >= track.checkpoints[i]) this.checkpointsHit[i] = true;
    }
    // Crossing the start line: sample index wrapped from the end back to the start.
    if (near.index < 48 && prevIndex !== undefined && prevIndex > track.count - 48) {
      if (!this.hasStartedLap) {
        // First crossing starts lap 1; it is not a completed lap.
        this.hasStartedLap = true;
        this.lapStartTime = raceTime;
        this.checkpointsHit = [false, false, false];
      } else if (this.checkpointsHit.every(Boolean)) {
        const lapTime = raceTime - this.lapStartTime;
        this.lastLapTime = lapTime;
        if (this.bestLapTime === null || lapTime < this.bestLapTime) this.bestLapTime = lapTime;
        this.lap++;
        this.lapStartTime = raceTime;
        this.checkpointsHit = [false, false, false];
      }
    }
    this.prevIndex = near.index;
    this.progress = near.along;
    this.totalProgress = (this.lap - 1) * track.totalLength + near.along;
    this.offTrack = near.distance > track.halfWidth;
    this.lateral = near.lateral;
    return near;
  }

  /** Shared arcade step: steer, accelerate, integrate, off-track slowdown. */
  stepPhysics(dt, steerInput, throttle, brake, track) {
    const speedFactor = Math.min(1, Math.abs(this.speed) / 180);
    const steerAuthority = this.steerRate * (0.55 + 0.45 * speedFactor);
    const turn = steerInput * steerAuthority * dt * (this.speed >= 0 ? 1 : -1);
    // Drifting: hard steering at speed slides the car and scrubs speed, but the
    // slide also rotates the car, so a drift is a tool for tight bends, not a trap.
    const hardTurn = Math.abs(steerInput) > 0.75 && Math.abs(this.speed) > 240;
    this.drift = hardTurn ? Math.min(1, this.drift + dt * 4) : Math.max(0, this.drift - dt * 3);
    const gripFactor = 1 - this.drift * 0.15;
    const driftRotate = 1 + this.drift * 0.2;
    this.angle += turn * gripFactor * driftRotate;

    let targetTop = this.topSpeed;
    if (this.offTrack) targetTop *= 0.52;
    if (throttle > 0) {
      this.speed += this.accel * throttle * dt * (this.offTrack ? 0.55 : 1);
      if (this.speed > targetTop) this.speed = Math.max(targetTop, this.speed - 320 * dt);
    } else if (brake > 0) {
      this.speed -= 620 * brake * dt;
      if (this.speed < -140) this.speed = -140;
    } else {
      // Coast drag, stronger off the road.
      const drag = this.offTrack ? 190 : 55;
      this.speed -= Math.sign(this.speed) * drag * dt;
      if (Math.abs(this.speed) < 6) this.speed = 0;
    }
    if (this.drift > 0.4) this.speed -= this.drift * 26 * dt;
    if (this.speed > targetTop + 40) this.speed -= 200 * dt;

    this.x += Math.cos(this.angle) * this.speed * dt;
    this.y += Math.sin(this.angle) * this.speed * dt;
    // Soft world bounds: the harbour keeps cars inside the map.
    this.x = Math.max(30, Math.min(2170, this.x));
    this.y = Math.max(30, Math.min(1320, this.y));
    this.scraping = this.offTrack && Math.abs(this.speed) > 200;
  }

  /** Player input: arrows / WASD. Returns nothing; physics runs in stepPhysics. */
  driveWithInput(dt, input, track) {
    const steer = (input.left ? -1 : 0) + (input.right ? 1 : 0);
    const throttle = input.up ? 1 : 0;
    const brake = input.down ? 1 : 0;
    this.stepPhysics(dt, steer, throttle, brake, track);
  }

  /** AI driver: chase a lookahead point on the racing line, brake for corners. */
  driveAI(dt, track, raceTime, cars, playerProgress) {
    // Rubber-banding keeps the field close for the whole race: a car far behind
    // the player gains a little pace, one far ahead gives a little back.
    let pace = 1;
    if (playerProgress !== null) {
      const gap = playerProgress - this.totalProgress;
      if (gap > 700) pace = 1.06;
      else if (gap < -900) pace = 0.96;
    }
    const lookAheadPx = this.offTrack
      ? 50 // rejoined the road: aim at the centreline just ahead to get back on it
      : 70 + Math.abs(this.speed) * 0.28;
    const target = trackPointAt(track, this.progress + lookAheadPx);
    // Gentle weave so rivals do not sit exactly on the line.
    const weave = Math.sin(raceTime * 0.7 + this.wobbleSeed) * 8;
    const lineOffset = this.offTrack ? 0 : this.raceLineOffset + weave;
    const tx = target.x + target.nx * lineOffset;
    const ty = target.y + target.ny * lineOffset;
    const desired = Math.atan2(ty - this.y, tx - this.x);
    let steer = angleDelta(this.angle, desired) / 0.5;
    steer = Math.max(-1, Math.min(1, steer));
    // Corner speed from the sharpest bend coming up: v = sqrt(a_lat / curvature),
    // with a_lat ~950 px/s^2, so a hairpin (r ~150 px) is taken near 375 px/s.
    const kappa = maxCurvatureAhead(track, this.sampleIndex, 260 + Math.abs(this.speed) * 0.5);
    const cornerSpeed = kappa > 0.0002 ? Math.sqrt(950 / kappa) : this.topSpeed;
    const targetSpeed = Math.min(this.topSpeed * pace, Math.max(150, cornerSpeed));
    // Simple avoidance: if a car is close ahead, ease off instead of ramming it.
    let throttle = 1;
    let brake = 0;
    for (const other of cars) {
      if (other === this) continue;
      const dx = other.x - this.x;
      const dy = other.y - this.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 70 && dist > 1) {
        const ahead = dx * Math.cos(this.angle) + dy * Math.sin(this.angle);
        if (ahead > 0 && Math.abs(this.speed) > other.speed) {
          throttle = 0.35;
          if (dist < 48) brake = 0.6;
        }
      }
    }
    if (this.speed > targetSpeed + 12) {
      throttle = 0;
      brake = Math.min(1, (this.speed - targetSpeed) / 120);
    }
    this.stepPhysics(dt, steer, throttle, brake, track);
  }
}

/** Positions 1..6: finished cars first by finish time, then the rest by laps
 * completed and distance along the lap. (A finished car's totalProgress freezes
 * at the line, so it cannot order the finishers.) */
export function racePositions(cars) {
  return [...cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalProgress - a.totalProgress;
  });
}
