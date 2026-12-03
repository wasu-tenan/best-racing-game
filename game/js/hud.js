// hud.js — The interface that stays off the road: top-bar readouts, minimap,
// countdown lights, title / pause / results overlays. All DOM; the canvas stays
// for the track and cars only.

export function formatLapTime(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '--:--.---';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

export function formatRaceTime(seconds) {
  if (!Number.isFinite(seconds)) return '--:--.---';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

export class Hud {
  constructor(track) {
    this.track = track;
    this.lapEl = document.getElementById('hud-lap');
    this.posEl = document.getElementById('hud-pos');
    this.speedEl = document.getElementById('hud-speed');
    this.timeEl = document.getElementById('hud-time');
    this.bestEl = document.getElementById('hud-best');
    this.lastEl = document.getElementById('hud-last');
    this.msgEl = document.getElementById('hud-message');
    this.mapCanvas = document.getElementById('minimap');
    this.mapCtx = this.mapCanvas.getContext('2d');
    this.lightsEl = document.getElementById('countdown-lights');
    this.menuEl = document.getElementById('menu-overlay');
    this.pauseEl = document.getElementById('pause-overlay');
    this.resultsEl = document.getElementById('results-overlay');
    this.resultsBody = document.getElementById('results-body');
    this.lastText = {};
  }

  setText(el, key, value) {
    if (this.lastText[key] !== value) {
      this.lastText[key] = value;
      el.textContent = value;
    }
  }

  /** Per-frame readouts: lap, position, speed, race clock, best/last lap. */
  updateReadouts(player, position, totalCars, raceTime, totalLaps) {
    const lapShown = Math.min(player.lap, totalLaps);
    this.setText(this.lapEl, 'lap', `LAP ${lapShown}/${totalLaps}`);
    this.setText(this.posEl, 'pos', `P${position}/${totalCars}`);
    const kmh = Math.round(Math.abs(player.speed) * 0.42);
    this.setText(this.speedEl, 'speed', `${kmh}`);
    this.setText(this.timeEl, 'time', formatRaceTime(raceTime));
    this.setText(this.bestEl, 'best', `BEST ${formatLapTime(player.bestLapTime)}`);
    this.setText(this.lastEl, 'last', `LAST ${formatLapTime(player.lastLapTime)}`);
    this.posEl.classList.toggle('leading', position === 1);
  }

  flashMessage(text, ms = 2200) {
    this.msgEl.textContent = text;
    this.msgEl.classList.add('show');
    clearTimeout(this.msgTimer);
    this.msgTimer = setTimeout(() => this.msgEl.classList.remove('show'), ms);
  }

  /** Countdown lights: 0-2 red lit in sequence, then all green on GO. */
  showCountdown(step) {
    // step: 0,1,2 = red lights; 3 = green GO; -1 = hidden.
    const lights = this.lightsEl.querySelectorAll('.light');
    this.lightsEl.classList.toggle('hidden', step < 0);
    lights.forEach((el, i) => {
      el.classList.toggle('red', step >= 0 && step < 3 && i <= step);
      el.classList.toggle('green', step === 3);
      el.classList.toggle('off', step === 3 ? false : i > step);
    });
  }

  showMenu() {
    this.menuEl.classList.remove('hidden');
    this.pauseEl.classList.add('hidden');
    this.resultsEl.classList.add('hidden');
  }

  hideMenu() {
    this.menuEl.classList.add('hidden');
  }

  showPause(show) {
    this.pauseEl.classList.toggle('hidden', !show);
  }

  /** Final standings table, with lap times and the player's row highlighted. */
  showResults(standings, player) {
    const rows = standings.map((car, i) => {
      const time = car.finishTime === null ? 'DNF' : formatRaceTime(car.finishTime);
      const best = formatLapTime(car.bestLapTime);
      const cls = car === player ? ' class="you"' : '';
      return `<tr${cls}><td>${i + 1}</td><td><span class="swatch" style="background:${car.colour}"></span>${car.name}</td><td>${time}</td><td>${best}</td></tr>`;
    }).join('');
    const playerPlace = standings.indexOf(player) + 1;
    const headline = playerPlace === 1
      ? '🏆 YOU WIN THE HARBOUR LIGHTS GRAND PRIX!'
      : `You finished P${playerPlace} — ${player.bestLapTime ? `best lap ${formatLapTime(player.bestLapTime)}` : 'no clean lap'}`;
    this.resultsBody.innerHTML = `<h2>${headline}</h2>
      <table><thead><tr><th>POS</th><th>DRIVER</th><th>TIME</th><th>BEST LAP</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="hint">Press R or click RACE AGAIN to run it back.</p>`;
    this.resultsEl.classList.remove('hidden');
  }

  hideResults() {
    this.resultsEl.classList.add('hidden');
  }

  /** Minimap: the whole circuit shape, dots for every car, player ringed in white. */
  drawMinimap(cars, player) {
    const ctx = this.mapCtx;
    const w = this.mapCanvas.width;
    const h = this.mapCanvas.height;
    const scale = Math.min((w - 16) / 2200, (h - 16) / 1350);
    const ox = (w - 2200 * scale) / 2;
    const oy = (h - 1350 * scale) / 2;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(8, 18, 30, 0.72)';
    ctx.fillRect(0, 0, w, h);
    ctx.beginPath();
    const pts = this.track.samples;
    ctx.moveTo(ox + pts[0].x * scale, oy + pts[0].y * scale);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(ox + pts[i].x * scale, oy + pts[i].y * scale);
    ctx.closePath();
    ctx.strokeStyle = '#5a6b7a';
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.strokeStyle = '#dfe7ee';
    ctx.lineWidth = 4;
    ctx.stroke();
    for (const car of cars) {
      ctx.beginPath();
      ctx.arc(ox + car.x * scale, oy + car.y * scale, car === player ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = car.colour;
      ctx.fill();
      if (car === player) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }
}
