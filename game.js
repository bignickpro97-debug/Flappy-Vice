const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const scoreEl = document.getElementById('score');
const bestEl = document.getElementById('best');

const overlay = document.getElementById('overlay');
const titleEl = document.getElementById('title');
const subtitleEl = document.getElementById('subtitle');
const startBtn = document.getElementById('startBtn');
const restartBtn = document.getElementById('restartBtn');
const bgSelect = document.getElementById('bgSelect');
const difficultySelect = document.getElementById('difficultySelect');
const muteBtn = document.getElementById('muteBtn');

const overlayCard = overlay ? overlay.querySelector('.card') : null;

const WORLD_W = 480;
const WORLD_H = 270;

let rafId = null;
let lastT = 0;

let audioCtx = null;
let audioPrimed = false;

let state = null;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function randRange(a, b) {
  return a + Math.random() * (b - a);
}

function loadBest() {
  const v = Number(localStorage.getItem('flappy_best') || '0');
  return Number.isFinite(v) ? v : 0;
}

function saveBest(v) {
  localStorage.setItem('flappy_best', String(v));
}

function normalizeDifficulty(v) {
  if (v === 'easy' || v === 'normal' || v === 'hard') return v;
  return 'normal';
}

function loadDifficulty() {
  return normalizeDifficulty(localStorage.getItem('flappy_difficulty'));
}

function saveDifficulty(v) {
  localStorage.setItem('flappy_difficulty', normalizeDifficulty(v));
}

function loadMuted() {
  return localStorage.getItem('flappy_muted') === '1';
}

function saveMuted(v) {
  localStorage.setItem('flappy_muted', v ? '1' : '0');
}

function ensureAudioContext() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
  return audioCtx;
}

function primeAudio() {
  if (audioPrimed) return;
  audioPrimed = true;

  try {
    const ctx = ensureAudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    g.gain.value = 0;
    o.frequency.value = 220;
    o.connect(g);
    g.connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.01);
  } catch {
    // ignore
  }
}

function playTone({ type = 'sine', freq = 440, dur = 0.08, gain = 0.08, freqTo = null } = {}) {
  if (!state || state.audio.muted) return;
  const ctx = ensureAudioContext();
  const now = ctx.currentTime;

  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, now);
  if (freqTo != null) {
    o.frequency.exponentialRampToValueAtTime(Math.max(10, freqTo), now + dur);
  }

  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), now + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

  o.connect(g);
  g.connect(ctx.destination);
  o.start(now);
  o.stop(now + dur + 0.02);
}

function playFlapSound() {
  playTone({ type: 'triangle', freq: 720, freqTo: 360, dur: 0.09, gain: 0.07 });
}

function playScoreSound() {
  playTone({ type: 'sine', freq: 880, dur: 0.07, gain: 0.06 });
  setTimeout(() => playTone({ type: 'sine', freq: 1180, dur: 0.07, gain: 0.05 }), 70);
}

function playHitSound() {
  playTone({ type: 'square', freq: 180, freqTo: 70, dur: 0.14, gain: 0.09 });
}

function normalizeBgMode(v) {
  if (v === 'static_grid' || v === 'synthwave' || v === 'gray' || v === 'sunset') return v;
  return 'synthwave';
}

function loadBgMode() {
  return normalizeBgMode(localStorage.getItem('flappy_bg'));
}

function saveBgMode(v) {
  localStorage.setItem('flappy_bg', normalizeBgMode(v));
}

function ensureSunsetStars() {
  if (!state) return;
  if (!state.background) return;

  const w = canvas.width;
  const h = canvas.height;
  const maxY = Math.floor(h * 0.55);

  if (!state.background.sunsetStars || state.background.sunsetStarsW !== w || state.background.sunsetStarsH !== h) {
    const count = 90;
    const stars = [];
    for (let i = 0; i < count; i += 1) {
      stars.push({
        x: (Math.random() * w) | 0,
        y: (Math.random() * maxY) | 0,
        a: 0.04 + Math.random() * 0.12,
      });
    }
    state.background.sunsetStars = stars;
    state.background.sunsetStarsW = w;
    state.background.sunsetStarsH = h;
  }
}

function drawParticles() {
  if (!state.particles.length) return;
  for (const pt of state.particles) {
    const t = pt.life / pt.ttl;
    const a = (1 - t) * 0.55;
    ctx.fillStyle = `${pt.hue}${a})`;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pt.size * (0.9 + (1 - t) * 0.35), 0, Math.PI * 2);
    ctx.fill();
  }
}

function resizeCanvasToDisplaySize() {
  const cssW = canvas.clientWidth;
  const cssH = canvas.clientHeight;
  const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));

  const desiredW = Math.round(cssW * dpr);
  const desiredH = Math.round(cssH * dpr);

  if (canvas.width !== desiredW || canvas.height !== desiredH) {
    canvas.width = desiredW;
    canvas.height = desiredH;
  }
}

function beginOverlay(mode) {
  overlay.hidden = false;
  overlay.classList.remove('fading');

  if (overlayCard) overlayCard.classList.toggle('startCard', mode === 'start');

  if (mode === 'start') {
    titleEl.classList.add('logoTitle');
    titleEl.innerHTML = '<span class="logoWrap"><span class="logoBlock">Flappy</span><span class="logoScript">Vice</span></span>';
    subtitleEl.textContent = 'Press Space / Click / Tap to flap';
    startBtn.hidden = false;
    restartBtn.hidden = true;
  } else if (mode === 'gameover') {
    titleEl.classList.remove('logoTitle');
    titleEl.textContent = 'Game Over';
    subtitleEl.textContent = 'Press R or click Restart to try again';
    startBtn.hidden = true;
    restartBtn.hidden = false;
  } else if (mode === 'paused') {
    titleEl.classList.remove('logoTitle');
    titleEl.textContent = 'Paused';
    subtitleEl.textContent = 'Press Space / Click / Tap to continue';
    startBtn.hidden = false;
    restartBtn.hidden = true;
    startBtn.textContent = 'Resume';
  }
}

function hideOverlay() {
  if (overlay.hidden) return;

  overlay.classList.add('fading');

  const done = () => {
    overlay.hidden = true;
    overlay.classList.remove('fading');
    overlay.removeEventListener('transitionend', done);
  };

  overlay.addEventListener('transitionend', done);
  window.setTimeout(done, 500);

  startBtn.textContent = 'Start';
}

function resetGame() {
  state = {
    running: false,
    gameOver: false,
    t: 0,
    score: 0,
    best: loadBest(),
    difficulty: loadDifficulty(),
    audio: {
      muted: loadMuted(),
    },
    bird: {
      x: 130,
      y: 110,
      r: 9,
      vy: 0,
      alive: true,
    },
    particles: [],
    pipes: [],
    pipeTimer: 0,
    background: {
      scroll: 0,
      mode: loadBgMode(),
      sunsetStars: null,
      sunsetStarsW: 0,
      sunsetStarsH: 0,
    },
    config: {
      gravity: 780,
      flap: -270,
      terminal: 420,
      pipeSpeed: 130,
      pipeEvery: 1.25,
      pipeW: 52,
      gapMin: 80,
      gapMax: 106,
      marginTop: 28,
      marginBottom: 40,
    },
  };

  applyDifficulty(state.difficulty);

  scoreEl.textContent = '0';
  bestEl.textContent = String(state.best);

  if (difficultySelect) difficultySelect.value = state.difficulty;
  if (muteBtn) {
    muteBtn.setAttribute('aria-pressed', state.audio.muted ? 'true' : 'false');
    muteBtn.textContent = state.audio.muted ? 'Muted' : 'Mute';
  }
}

function applyDifficulty(mode) {
  if (!state) return;
  const m = normalizeDifficulty(mode);
  state.difficulty = m;
  saveDifficulty(m);

  if (m === 'easy') {
    state.config.gravity = 730;
    state.config.flap = -285;
    state.config.pipeSpeed = 118;
    state.config.pipeEvery = 1.38;
    state.config.gapMin = 94;
    state.config.gapMax = 124;
  } else if (m === 'hard') {
    state.config.gravity = 820;
    state.config.flap = -255;
    state.config.pipeSpeed = 145;
    state.config.pipeEvery = 1.12;
    state.config.gapMin = 72;
    state.config.gapMax = 98;
  } else {
    state.config.gravity = 780;
    state.config.flap = -270;
    state.config.pipeSpeed = 130;
    state.config.pipeEvery = 1.25;
    state.config.gapMin = 80;
    state.config.gapMax = 106;
  }
}

function setMuted(v) {
  if (!state) return;
  state.audio.muted = Boolean(v);
  saveMuted(state.audio.muted);
  if (muteBtn) {
    muteBtn.setAttribute('aria-pressed', state.audio.muted ? 'true' : 'false');
    muteBtn.textContent = state.audio.muted ? 'Muted' : 'Mute';
  }
}

function setBackgroundMode(mode) {
  if (!state) return;
  const normalized = normalizeBgMode(mode);
  state.background.mode = normalized;
  saveBgMode(normalized);
}

function spawnFlapParticles() {
  if (!state) return;
  const b = state.bird;
  const count = 10;
  for (let i = 0; i < count; i += 1) {
    state.particles.push({
      x: b.x - b.r - 2,
      y: b.y + randRange(-3, 3),
      vx: randRange(-55, -120),
      vy: randRange(-30, 30),
      life: 0,
      ttl: randRange(0.22, 0.42),
      size: randRange(1.4, 2.6),
      hue: Math.random() < 0.5 ? 'rgba(56, 232, 255, ' : 'rgba(255, 79, 216, ',
    });
  }
}

function startGame() {
  if (!state) resetGame();
  state.running = true;
  state.gameOver = false;
  state.bird.alive = true;
  hideOverlay();
}

function restartGame() {
  resetGame();
  startGame();
}

function spawnPipe() {
  const c = state.config;
  const gap = randRange(c.gapMin, c.gapMax);
  const topLimit = c.marginTop + 24;
  const bottomLimit = WORLD_H - c.marginBottom - 24;
  const centerMin = topLimit + gap / 2;
  const centerMax = bottomLimit - gap / 2;
  const centerY = randRange(centerMin, centerMax);

  state.pipes.push({
    x: WORLD_W + 40,
    w: c.pipeW,
    gap,
    centerY,
    scored: false,
  });
}

function circleRectHit(cx, cy, cr, rx, ry, rw, rh) {
  const nx = clamp(cx, rx, rx + rw);
  const ny = clamp(cy, ry, ry + rh);
  const dx = cx - nx;
  const dy = cy - ny;
  return dx * dx + dy * dy <= cr * cr;
}

function doFlap() {
  if (!state) return;

  if (state.gameOver) {
    restartGame();
    return;
  }

  if (!state.running) {
    startGame();
  }

  state.bird.vy = state.config.flap;
  spawnFlapParticles();
  playFlapSound();
}

function setGameOver() {
  state.running = false;
  state.gameOver = true;
  state.bird.alive = false;

  playHitSound();

  if (state.score > state.best) {
    state.best = state.score;
    saveBest(state.best);
    bestEl.textContent = String(state.best);
  }

  beginOverlay('gameover');
}

function update(dt) {
  state.t += dt;

  const c = state.config;
  const b = state.bird;

  const targetScrollSpeed = state.running ? c.pipeSpeed : 60;
  state.background.scroll = (state.background.scroll + targetScrollSpeed * dt) % WORLD_W;

  if (!state.running) return;

  b.vy += c.gravity * dt;
  b.vy = Math.min(b.vy, c.terminal);
  b.y += b.vy * dt;

  state.pipeTimer += dt;
  if (state.pipeTimer >= c.pipeEvery) {
    state.pipeTimer = 0;
    spawnPipe();
  }

  for (const p of state.pipes) {
    p.x -= c.pipeSpeed * dt;

    const passed = p.x + p.w < b.x - b.r;
    if (passed && !p.scored) {
      p.scored = true;
      state.score += 1;
      scoreEl.textContent = String(state.score);
      playScoreSound();
    }
  }

  state.pipes = state.pipes.filter((p) => p.x + p.w > -80);

  if (b.y - b.r <= 0) {
    b.y = b.r;
    b.vy = 0;
  }

  if (b.y + b.r >= WORLD_H) {
    setGameOver();
    return;
  }

  for (const p of state.pipes) {
    const topH = p.centerY - p.gap / 2;
    const bottomY = p.centerY + p.gap / 2;
    const bottomH = WORLD_H - bottomY;

    if (circleRectHit(b.x, b.y, b.r, p.x, 0, p.w, topH)) {
      setGameOver();
      return;
    }

    if (circleRectHit(b.x, b.y, b.r, p.x, bottomY, p.w, bottomH)) {
      setGameOver();
      return;
    }
  }

  if (state.particles.length) {
    const wind = state.running ? -c.pipeSpeed * 0.18 : -20;
    for (const pt of state.particles) {
      pt.life += dt;
      pt.x += (pt.vx + wind) * dt;
      pt.y += pt.vy * dt;
      pt.vy += 220 * dt;
    }
    state.particles = state.particles.filter((pt) => pt.life < pt.ttl);
  }
}

function drawSky() {
  const isIntro = Boolean(state && !state.running && !state.gameOver);
  const mode = isIntro ? 'synthwave' : state?.background?.mode || 'synthwave';

  if (mode === 'gray') {
    const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
    g.addColorStop(0, '#2a2f3a');
    g.addColorStop(1, '#0e1118');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return;
  }

  if (mode === 'sunset') {
    const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
    g.addColorStop(0, '#1b0b3a');
    g.addColorStop(0.45, '#ff4fd8');
    g.addColorStop(0.72, '#ff9f4a');
    g.addColorStop(1, '#07112c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const sunX = canvas.width * 0.5;
    const sunY = canvas.height * 0.34;
    const r = Math.min(canvas.width, canvas.height) * 0.16;
    const sun = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, r * 1.9);
    sun.addColorStop(0, 'rgba(255, 230, 180, 0.9)');
    sun.addColorStop(0.38, 'rgba(255, 180, 90, 0.42)');
    sun.addColorStop(1, 'rgba(255, 79, 216, 0)');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ensureSunsetStars();
    if (state.background.sunsetStars) {
      ctx.fillStyle = '#ffffff';
      for (const s of state.background.sunsetStars) {
        ctx.globalAlpha = s.a;
        ctx.fillRect(s.x, s.y, 1, 1);
      }
      ctx.globalAlpha = 1;
    }
    return;
  }

  const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
  g.addColorStop(0, '#24105a');
  g.addColorStop(0.55, '#0b2a5b');
  g.addColorStop(1, '#070817');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (mode === 'static_grid') {
    const minor = Math.max(14, Math.round(canvas.width / 42));
    const major = minor * 5;

    ctx.save();
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.12;
    ctx.strokeStyle = 'rgba(56, 232, 255, 0.55)';
    ctx.beginPath();
    for (let x = 0; x <= canvas.width + minor; x += minor) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, canvas.height);
    }
    ctx.stroke();

    ctx.globalAlpha = 0.1;
    ctx.strokeStyle = 'rgba(255, 79, 216, 0.5)';
    ctx.beginPath();
    for (let y = 0; y <= canvas.height; y += minor) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(canvas.width + minor, y + 0.5);
    }
    ctx.stroke();

    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.16;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.beginPath();
    for (let x = 0; x <= canvas.width + major; x += major) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, canvas.height);
    }
    for (let y = 0; y <= canvas.height; y += major) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(canvas.width + major, y + 0.5);
    }
    ctx.stroke();

    ctx.restore();
    return;
  }

  const horizonY = Math.round(canvas.height * 0.56);
  const vanishX = Math.round(canvas.width * 0.5);
  const floorH = canvas.height - horizonY;

  const scroll = state.background.scroll;
  const travel = ((scroll / WORLD_W) * 0.9) % 1;

  ctx.save();

  const glow = ctx.createLinearGradient(0, horizonY - 20, 0, horizonY + floorH * 0.8);
  glow.addColorStop(0, 'rgba(255, 79, 216, 0.55)');
  glow.addColorStop(0.18, 'rgba(56, 232, 255, 0.12)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, horizonY - 24, canvas.width, floorH + 24);

  ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
  ctx.fillRect(0, horizonY + floorH * 0.55, canvas.width, floorH * 0.55);

  const baseSpacing = Math.max(22, Math.round(canvas.width / 26));
  const lines = Math.floor(canvas.width / baseSpacing) + 6;

  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255, 126, 244, 0.65)';
  ctx.globalAlpha = 0.22;
  ctx.beginPath();
  for (let i = -lines; i <= lines; i += 1) {
    const x0 = vanishX + i * baseSpacing;
    const x1 = vanishX + i * baseSpacing * 5.2;
    ctx.moveTo(x0 + 0.5, horizonY);
    ctx.lineTo(x1 + 0.5, canvas.height);
  }
  ctx.stroke();

  const rowCount = 28;
  const minorRows = 4;
  for (let i = 0; i < rowCount; i += 1) {
    const tRaw = (i / rowCount + travel) % 1;
    const t = tRaw * tRaw;
    const y = horizonY + t * floorH;

    const fade = 1 - tRaw;
    ctx.lineWidth = i % minorRows === 0 ? 1.6 : 1;
    ctx.globalAlpha = (i % minorRows === 0 ? 0.26 : 0.14) * fade;
    ctx.strokeStyle = i % minorRows === 0 ? 'rgba(56, 232, 255, 0.6)' : 'rgba(255, 126, 244, 0.5)';
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(canvas.width, y + 0.5);
    ctx.stroke();
  }

  const horizonGlow = ctx.createRadialGradient(vanishX, horizonY, 0, vanishX, horizonY, canvas.width * 0.55);
  horizonGlow.addColorStop(0, 'rgba(255, 79, 216, 0.28)');
  horizonGlow.addColorStop(0.45, 'rgba(56, 232, 255, 0.07)');
  horizonGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalAlpha = 1;
  ctx.fillStyle = horizonGlow;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.restore();
}

function withWorldTransform(drawFn) {
  const scale = Math.min(canvas.width / WORLD_W, canvas.height / WORLD_H);
  const ox = (canvas.width - WORLD_W * scale) / 2;
  const oy = (canvas.height - WORLD_H * scale) / 2;

  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);
  drawFn(scale);
  ctx.restore();
}

function drawGround() {
  const groundH = state.config.marginBottom;
  ctx.fillStyle = '#140a2e';
  ctx.fillRect(0, WORLD_H - groundH, WORLD_W, groundH);

  ctx.fillStyle = 'rgba(56, 232, 255, 0.18)';
  ctx.fillRect(0, WORLD_H - groundH, WORLD_W, 2);
}

function drawPipes() {
  const c = state.config;

  for (const p of state.pipes) {
    const topH = p.centerY - p.gap / 2;
    const bottomY = p.centerY + p.gap / 2;

    const pipeGrad = ctx.createLinearGradient(p.x, 0, p.x + p.w, 0);
    pipeGrad.addColorStop(0, '#38e8ff');
    pipeGrad.addColorStop(0.55, '#20bde9');
    pipeGrad.addColorStop(1, '#0c6fb6');

    ctx.fillStyle = pipeGrad;
    ctx.fillRect(p.x, 0, p.w, topH);
    ctx.fillRect(p.x, bottomY, p.w, WORLD_H - bottomY - c.marginBottom);

    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(p.x + p.w - 6, 0, 6, topH);
    ctx.fillRect(p.x + p.w - 6, bottomY, 6, WORLD_H - bottomY - c.marginBottom);

    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1;
    ctx.strokeRect(p.x + 0.5, 0.5, p.w - 1, topH - 1);
    ctx.strokeRect(p.x + 0.5, bottomY + 0.5, p.w - 1, WORLD_H - bottomY - c.marginBottom - 1);
  }
}

function drawBird() {
  const b = state.bird;
  const tilt = clamp(b.vy / 420, -0.5, 0.9);

  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(tilt);

  const bodyGrad = ctx.createLinearGradient(-b.r, -b.r, b.r, b.r);
  bodyGrad.addColorStop(0, '#ff4fd8');
  bodyGrad.addColorStop(0.55, '#ff86ff');
  bodyGrad.addColorStop(1, '#38e8ff');
  ctx.fillStyle = bodyGrad;

  ctx.beginPath();
  ctx.arc(0, 0, b.r, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath();
  ctx.ellipse(-2, 2, b.r * 0.7, b.r * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#0b1020';
  ctx.beginPath();
  ctx.arc(3, -2, 2.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(3.6, -2.6, 0.9, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffb703';
  ctx.beginPath();
  ctx.moveTo(b.r - 1, 0);
  ctx.lineTo(b.r + 8, 2);
  ctx.lineTo(b.r - 1, 5);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawWorld() {
  drawSky();

  withWorldTransform(() => {
    drawPipes();
    drawGround();
    drawParticles();
    drawBird();

    if (!state.running && !state.gameOver) {
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(0, 0, WORLD_W, WORLD_H);

      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.font = '700 14px ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial';
      ctx.textAlign = 'center';
      ctx.fillText('Tap / Click / Space to start', WORLD_W / 2, WORLD_H / 2 - 6);

      ctx.fillStyle = 'rgba(255,255,255,0.68)';
      ctx.font = '12px ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial';
      ctx.fillText('Avoid the pipes. Each pipe passed = +1.', WORLD_W / 2, WORLD_H / 2 + 14);
    }
  });
}

function tick(t) {
  resizeCanvasToDisplaySize();

  if (!state) resetGame();

  const now = t * 0.001;
  const dt = lastT ? clamp(now - lastT, 0, 0.033) : 0;
  lastT = now;

  if (!state.running && !state.gameOver) {
    const hover = Math.sin(now * 3) * 0.35;
    state.bird.y = 110 + hover * 6;
    state.bird.vy = 0;
  }

  if (dt > 0) update(dt);

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawWorld();

  rafId = requestAnimationFrame(tick);
}

function onPointer(e) {
  e.preventDefault();
  primeAudio();
  doFlap();
}

function onKey(e) {
  if (e.code === 'Space') {
    e.preventDefault();
    primeAudio();
    doFlap();
    return;
  }

  if (e.key === 'r' || e.key === 'R') {
    e.preventDefault();
    restartGame();
  }
}

startBtn.addEventListener('click', () => {
  if (!state) resetGame();
  primeAudio();
  startGame();
});

restartBtn.addEventListener('click', () => {
  restartGame();
});

canvas.addEventListener('pointerdown', onPointer, { passive: false });
window.addEventListener('keydown', onKey);
window.addEventListener('resize', resizeCanvasToDisplaySize);

if (bgSelect) {
  bgSelect.value = loadBgMode();
  bgSelect.addEventListener('change', (e) => {
    setBackgroundMode(e.target.value);
  });
}

if (difficultySelect) {
  difficultySelect.value = loadDifficulty();
  difficultySelect.addEventListener('change', (e) => {
    if (!state) resetGame();
    applyDifficulty(e.target.value);
  });
}

if (muteBtn) {
  muteBtn.addEventListener('click', () => {
    if (!state) resetGame();
    setMuted(!state.audio.muted);
  });
}

resetGame();
beginOverlay('start');
rafId = requestAnimationFrame(tick);
