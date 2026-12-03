// particles.js — Drift smoke, tyre sparks and dust kicked up by the cars.
// Pure canvas particles: no images, no assets, deterministic colours per type.

export class ParticleSystem {
  constructor() {
    this.particles = [];
  }

  spawnSmoke(x, y, vx, vy) {
    if (this.particles.length > 420) return;
    this.particles.push({
      kind: 'smoke',
      x, y,
      vx: vx + (Math.random() - 0.5) * 26,
      vy: vy + (Math.random() - 0.5) * 26,
      life: 0,
      maxLife: 0.55 + Math.random() * 0.45,
      size: 7 + Math.random() * 9,
    });
  }

  spawnSparks(x, y, vx, vy) {
    if (this.particles.length > 420) return;
    for (let i = 0; i < 3; i++) {
      this.particles.push({
        kind: 'spark',
        x, y,
        vx: vx + (Math.random() - 0.5) * 190,
        vy: vy + (Math.random() - 0.5) * 190,
        life: 0,
        maxLife: 0.22 + Math.random() * 0.18,
        size: 2 + Math.random() * 2,
      });
    }
  }

  spawnDust(x, y) {
    if (this.particles.length > 420) return;
    this.particles.push({
      kind: 'dust',
      x: x + (Math.random() - 0.5) * 18,
      y: y + (Math.random() - 0.5) * 18,
      vx: (Math.random() - 0.5) * 40,
      vy: (Math.random() - 0.5) * 40,
      life: 0,
      maxLife: 0.4 + Math.random() * 0.3,
      size: 5 + Math.random() * 7,
    });
  }

  update(dt) {
    const alive = [];
    for (const p of this.particles) {
      p.life += dt;
      if (p.life >= p.maxLife) continue;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'smoke' || p.kind === 'dust') {
        p.size += 26 * dt;
        p.vx *= 1 - 2.2 * dt;
        p.vy *= 1 - 2.2 * dt;
      } else {
        p.vy += 260 * dt;
      }
      alive.push(p);
    }
    this.particles = alive;
  }

  draw(ctx) {
    for (const p of this.particles) {
      const t = 1 - p.life / p.maxLife;
      if (p.kind === 'smoke') {
        ctx.globalAlpha = 0.42 * t;
        ctx.fillStyle = '#e8e8e8';
      } else if (p.kind === 'dust') {
        ctx.globalAlpha = 0.5 * t;
        ctx.fillStyle = '#c9a886';
      } else {
        ctx.globalAlpha = t;
        ctx.fillStyle = '#ffcf3f';
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(0.5, p.size * (p.kind === 'spark' ? t : 1)), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}
