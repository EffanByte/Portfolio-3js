// Haunted corridor rendered behind the arcade screen.
// The scene is ray-cast per pixel at low resolution into a cached G-buffer,
// relit every frame from the current lamp levels, ordered-dithered to a
// two-ramp palette and upscaled with nearest-neighbour filtering so it reads
// as part of the pixel UI. Runs at 20 fps and stops whenever it is hidden.
(() => {
  'use strict';
  const canvas = document.getElementById('horror-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d', { alpha: false });
  const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');

  // Sickly fluorescent green-grey, and blood red.
  const GREEN = ['#030504', '#0a0f0d', '#131b17', '#1e2923', '#2f3c32', '#495646', '#727b65', '#b3b59a'];
  const RED = ['#060202', '#170406', '#2a080a', '#430d10', '#621316', '#861d1a', '#ad2b21', '#d84a31'];
  const toAbgr = hex => {
    const n = parseInt(hex.slice(1), 16);
    return (0xff000000 | ((n & 0xff) << 16) | (n & 0xff00) | (n >> 16)) >>> 0;
  };
  const GREEN32 = Uint32Array.from(GREEN, toAbgr);
  const RED32 = Uint32Array.from(RED, toAbgr);
  const LEVELS = GREEN.length - 1;
  const BAYER = Float32Array.from([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5], v => (v + .5) / 16);
  const GAMMA = new Float32Array(1025);
  for (let i = 0; i <= 1024; i++) GAMMA[i] = Math.pow(i / 1024, .6);

  // Corridor 2 units wide; the camera sits at the origin looking down +z.
  const FLOOR = -1, CEIL = 1.15, LAMP_Y = 1.12, LAMP_GAP = 4, FIRST_LAMP = 2, FOG = .055, FAR = 36;
  const LAMP_BASE = [1, 1, .95, 0, .9, .85, .8, 0];
  const LAMP_SPUTTER = [0, 1, 0, 0, 0, 1, 0, 0];
  const LAMPS = LAMP_BASE.length;
  const DOOR_GAP = 7, DOOR_START = 3, DOOR_WIDTH = 1.1, DOOR_TOP = .72, RED_DOOR = 1;
  const RED_SIDE = RED_DOOR & 1 ? -1 : 1;
  const RED_Z = RED_DOOR * DOOR_GAP + DOOR_START + DOOR_WIDTH / 2;
  // The figure only ever stands directly beneath a lamp.
  const FIGURE_STOPS = [26, 22, 18, 14, 10, 6];

  const hash = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
  // 16 x 16-unit tileable value noise, baked once at 16 texels per unit.
  const NOISE_SIZE = 256, NOISE_RES = 16, NOISE_PERIOD = NOISE_SIZE / NOISE_RES;
  const noiseTex = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  {
    const wrap = n => ((n % NOISE_PERIOD) + NOISE_PERIOD) % NOISE_PERIOD;
    const lattice = (x, y) => hash(wrap(x) + wrap(y) * 57);
    for (let j = 0; j < NOISE_SIZE; j++) {
      for (let i = 0; i < NOISE_SIZE; i++) {
        const x = i / NOISE_RES, y = j / NOISE_RES, xi = Math.floor(x), yi = Math.floor(y);
        const xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
        const a = lattice(xi, yi), b = lattice(xi + 1, yi), c = lattice(xi, yi + 1), d = lattice(xi + 1, yi + 1);
        noiseTex[j * NOISE_SIZE + i] = a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
      }
    }
  }
  const noise = (x, y) => noiseTex[(((y * NOISE_RES) | 0) & 255) * NOISE_SIZE + (((x * NOISE_RES) | 0) & 255)];
  let seed = 0x9e3779b9;
  const rand = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };

  let W = 0, H = 0, focal = 1, cx = 0, cy = 0;
  let image, pixels, lum, redness, rowShift;
  let colDx, colZ, colFog, colDrip, rowDy, rowZ, rowFog;
  let depth, gLamp, gAmb, gPrev, gNear, gNext, gConst, gRed, gRedConst, gRedPulse, geometryDirty = true;
  const lamp = new Float32Array(LAMPS);
  const lampPad = new Float32Array(LAMPS + 2);
  let master = 1, redPulse = 1;
  let parallaxX = 0, parallaxY = 0, targetX = 0, targetY = 0;
  let figureStop = -1, absentFor = 0, movedThisBlackout = false;
  let blackoutStart = -1, nextBlackout = 4.5, flickerUntil = 0, glitchUntil = 0, nextGlitch = 7;
  let clockT = 0, blackoutClass = false;
  const dust = Array.from({ length: 42 }, () => ({
    x: Math.random() * 1.8 - .9, y: Math.random() * 2 - 1, z: 1.2 + Math.random() * 13, p: Math.random() * 6.28
  }));

  function lightAt(x, y, z) {
    const nearest = Math.round((z - FIRST_LAMP) / LAMP_GAP);
    let sum = .022 * master;
    for (let k = nearest - 1; k <= nearest + 1; k++) {
      if (k < 0 || k >= LAMPS || lamp[k] <= 0) continue;
      const dz = z - (FIRST_LAMP + k * LAMP_GAP), dy = y - LAMP_Y;
      sum += lamp[k] * 4.2 / (.45 + x * x + dy * dy + dz * dz);
    }
    return sum;
  }

  // Silhouette in world units, x relative to the figure's centre.
  function inFigure(x, y) {
    if (y > .8 || y < FLOOR) return false;
    if (y > .46) {
      const hx = x - .03 - (y - .46) * .18, hy = (y - .63) * .8;
      return hx * hx + hy * hy < .0144;
    }
    if (y > .38) return Math.abs(x - .025) < .055;
    const ax = Math.abs(x);
    if (y > .26) return ax < .24 - (y - .26) * 1.1;
    if (y > -.3) return ax < .24;
    if (y > -.64) return (ax > .19 && ax < .25 && y > -.64 + (ax - .19) * 2) || (ax < .15 && ax > .025);
    return ax < .14 && ax > .03;
  }

  function lampLevel(k, t) {
    let v = LAMP_BASE[k];
    if (LAMP_SPUTTER[k]) {
      const failing = hash(k * 13.1 + Math.floor(t * .7)) > .5;
      const r = hash(k * 91.7 + Math.floor(t * 14) * 1.37);
      if (failing && r < .55) v *= r < .2 ? 0 : .35;
    }
    return v * (.95 + .05 * hash(Math.floor(t * 20) + k * 7.3));
  }

  function advanceFigure() {
    if (figureStop < 0) {
      if (absentFor > 0) absentFor--;
      else figureStop = 0;
      return;
    }
    figureStop++;
    if (figureStop >= FIGURE_STOPS.length) { figureStop = -1; absentFor = 1; }
  }

  function updateState(t) {
    let m = 1;
    if (blackoutStart < 0 && t >= nextBlackout) { blackoutStart = t; movedThisBlackout = false; }
    if (blackoutStart >= 0) {
      const p = t - blackoutStart;
      if (p < .35) m = hash(Math.floor(p * 28) + 3.1) > .5 ? 1 : .06;
      else if (p < 1.2) m = 0;
      else if (p < 1.4) m = hash(Math.floor(p * 30) + 9.7) > .4 ? 1 : .2;
      else {
        blackoutStart = -1;
        nextBlackout = t + 8 + Math.random() * 7;
        glitchUntil = t + .16;
      }
      // It moves while nobody can see it.
      if (p >= .8 && !movedThisBlackout) { movedThisBlackout = true; advanceFigure(); }
    }
    if (t < flickerUntil) m *= hash(Math.floor(t * 24) * 1.7) > .45 ? 1 : .25;
    master = m;
    for (let k = 0; k < LAMPS; k++) lamp[k] = lampLevel(k, t) * m;

    const beat = (t * .75) % 1;
    redPulse = .5 + .5 * (Math.exp(-beat * beat * 90) + .7 * Math.exp(-(beat - .22) * (beat - .22) * 90));

    for (const d of dust) {
      d.x += Math.cos(t * .3 + d.p) * .0018;
      d.y += Math.sin(t * .45 + d.p) * .0016 - .0009;
      if (d.y < -1) d.y = 1.05;
      if (d.x < -.95) d.x = .95; else if (d.x > .95) d.x = -.95;
    }

    parallaxX += (targetX - parallaxX) * .08;
    parallaxY += (targetY - parallaxY) * .08;

    if (t >= nextGlitch) { glitchUntil = t + .12 + Math.random() * .1; nextGlitch = t + 6 + Math.random() * 9; }
    const glitching = t < glitchUntil;
    rowShift.fill(0);
    if (glitching) {
      for (let n = 0; n < 4; n++) {
        const y0 = (rand() * H) | 0, len = 2 + ((rand() * H * .12) | 0), shift = ((rand() - .5) * W * .12) | 0;
        for (let y = y0; y < Math.min(H, y0 + len); y++) rowShift[y] = shift;
      }
    }

    const dark = m < .3;
    if (dark !== blackoutClass) { blackoutClass = dark; document.body.classList.toggle('is-blackout', dark); }
    return glitching;
  }

  // Bake the static scene for the current camera position. Every pixel keeps
  // its weights for the three nearest lamps and the red room, so a frame only
  // has to multiply them by this frame's lamp levels.
  function buildGeometry() {
    const inv = 1 / focal;
    for (let x = 0; x < W; x++) {
      const dx = (x - cx) * inv, adx = dx < 0 ? -dx : dx, z = adx > 1e-4 ? 1 / adx : 1e9;
      colDx[x] = dx; colZ[x] = z; colFog[x] = z < FAR ? Math.exp(-z * FOG) : 0;
      colDrip[x] = hash(Math.floor(z * 9) + (dx > 0 ? 5.3 : -5.3)) > .9 ? 1 : 0;
    }
    for (let y = 0; y < H; y++) {
      const dy = (cy - y) * inv, z = dy < 0 ? FLOOR / dy : dy > 0 ? CEIL / dy : 1e9;
      rowDy[y] = dy; rowZ[y] = z; rowFog[y] = z < FAR ? Math.exp(-z * FOG) : 0;
    }

    for (let y = 0, i = 0; y < H; y++) {
      const dy = rowDy[y], planeZ = rowZ[y], planeFog = rowFog[y], floorRow = dy < 0;
      for (let x = 0; x < W; x++, i++) {
        const dx = colDx[x];
        let z = colZ[x], fog = colFog[x], surface = 0;
        if (planeZ < z) { z = planeZ; fog = planeFog; surface = floorRow ? 1 : 2; }
        depth[i] = z;
        gLamp[i] = 0;
        gAmb[i] = gPrev[i] = gNear[i] = gNext[i] = gConst[i] = gRed[i] = gRedConst[i] = gRedPulse[i] = 0;
        if (z >= FAR) continue;

        const hx = dx * z, hy = dy * z;
        let k = Math.round((z - FIRST_LAMP) / LAMP_GAP);
        if (k < 0) k = 0; else if (k >= LAMPS) k = LAMPS - 1;
        gLamp[i] = k;
        let albedo, lampEmit = 0, constEmit = 0, redConst = 0, redPulseEmit = 0, redScale = 1;
        if (surface === 1) {
          const u = hx * 2 + 10, v = z * 2, fu = u - Math.floor(u), fv = v - Math.floor(v);
          albedo = fu < .06 || fv < .06 ? .07 : ((Math.floor(u) + Math.floor(v)) & 1) ? .3 : .19;
          albedo *= .7 + .55 * noise(hx * 1.7, z * 1.1);
          // Wet floor: smeared reflections of the tube lights.
          const lz = z - (FIRST_LAMP + k * LAMP_GAP), e = hx * hx * 10 + lz * lz * 1.4;
          if (e < 6) lampEmit = .45 * Math.exp(-e) * (.6 + .4 * noise(hx * 6, z * 3));
        } else if (surface === 2) {
          albedo = .13;
          const lz = z - (FIRST_LAMP + k * LAMP_GAP), ahx = hx < 0 ? -hx : hx, alz = lz < 0 ? -lz : lz;
          if (ahx < .22 && alz < .55) {
            albedo = .05;
            if (ahx < .18 && alz < .5) { lampEmit = 1.6; constEmit = .03; }
          } else if ((hx * 1.6 + 10) % 1 < .05 || (z * 1.6) % 1 < .05) {
            albedo = .07;
          }
        } else {
          const side = dx > 0 ? 1 : -1;
          const door = Math.floor((z - DOOR_START) / DOOR_GAP);
          const dz = z - DOOR_START - door * DOOR_GAP;
          const doorSide = door & 1 ? -1 : 1;
          if (door >= 0 && doorSide === side && dz < DOOR_WIDTH + .08 && hy < DOOR_TOP + .08) {
            if (dz < .08 || dz > DOOR_WIDTH || hy > DOOR_TOP) albedo = .36;
            else if (door === RED_DOOR && dz > .62) {
              // The ajar door: a red room breathing behind it.
              albedo = 0; redConst = .1; redPulseEmit = .22;
            } else {
              albedo = .11;
              if (dz > .14 && dz < .9 && ((hy > .1 && hy < .62) || (hy > -.86 && hy < -.1))) albedo = .14;
              const kx = dz - .9, ky = hy + .08;
              if (kx * kx + ky * ky < .0016) albedo = .5;
            }
          } else {
            if (hy < -.88) albedo = .07;
            else if (hy < -.12) albedo = (z * 2 + 100) % 1 < .06 ? .09 : .17;
            else if (hy < -.06) albedo = .33;
            else albedo = (z * 3 + 100) % 1 < .5 ? .28 : .24;
            const stain = noise(z * 1.2 + side * 31, hy * 1.6);
            if (stain > .6) albedo *= 1.6 - stain;
            // Damp running down from the ceiling.
            if (hy > -.06 && colDrip[x]) albedo *= .55 + .45 * (1 - (CEIL - hy) / 1.3);
          }
          if (side === RED_SIDE) redScale = 0;
        }

        const af = albedo * fog, spread = (hy - LAMP_Y) * (hy - LAMP_Y) + hx * hx;
        const weight = n => {
          if (n < 0 || n >= LAMPS) return 0;
          const lz = z - (FIRST_LAMP + n * LAMP_GAP);
          return af * 4.2 / (.45 + spread + lz * lz);
        };
        gAmb[i] = af * .022;
        gPrev[i] = weight(k - 1);
        gNear[i] = weight(k) + lampEmit * fog;
        gNext[i] = weight(k + 1);
        gConst[i] = constEmit * fog;
        if (redScale) {
          const rx = hx - RED_SIDE * 1.3, ry = hy + .1, rz = z - RED_Z;
          gRed[i] = af * .9 / (.35 + rx * rx + ry * ry + rz * rz);
        }
        gRedConst[i] = redConst * fog;
        gRedPulse[i] = redPulseEmit * fog;
      }
    }
  }

  function renderFrame(t) {
    const glitching = updateState(t);
    const portrait = W < H * .85;
    const nextCx = Math.round(W * (portrait ? .5 : .64) + parallaxX * W * .04);
    const nextCy = Math.round(H * (portrait ? .34 : .44) + parallaxY * H * .03);
    if (geometryDirty || nextCx !== cx || nextCy !== cy) {
      cx = nextCx; cy = nextCy; geometryDirty = false;
      buildGeometry();
    }

    // Relight from the G-buffer.
    lampPad[0] = 0; lampPad[LAMPS + 1] = 0;
    for (let k = 0; k < LAMPS; k++) lampPad[k + 1] = lamp[k];
    {
      const L_ = lum, Rd = redness, lk = gLamp, amb = gAmb, prev = gPrev, near = gNear, next = gNext, cst = gConst;
      const red = gRed, redC = gRedConst, redP = gRedPulse, lp = lampPad, m = master, pulse = redPulse;
      for (let i = 0, n = W * H; i < n; i++) {
        const k = lk[i];
        const R = (red[i] + redP[i]) * pulse + redC[i];
        const L = amb[i] * m + prev[i] * lp[k] + near[i] * lp[k + 1] + next[i] * lp[k + 2] + cst[i] + R * .7;
        L_[i] = L;
        Rd[i] = R > 0 ? Math.min(1, R / (L + 1e-4) * 1.5) : 0;
      }
    }

    const figZ = figureStop >= 0 ? FIGURE_STOPS[figureStop] : 0;
    const figX = .08 + Math.sin(t * .37) * .025;
    if (figZ) {
      const s = focal / figZ;
      const x0 = Math.max(0, Math.floor(cx + (figX - .3) * s)), x1 = Math.min(W - 1, Math.ceil(cx + (figX + .3) * s));
      const y0 = Math.max(0, Math.floor(cy - .85 * s)), y1 = Math.min(H - 1, Math.ceil(cy + 1.02 * s));
      for (let y = y0; y <= y1; y++) {
        const wy = rowDy[y] * figZ;
        for (let x = x0; x <= x1; x++) {
          const i = y * W + x;
          if (depth[i] > figZ && inFigure(colDx[x] * figZ - figX, wy)) { lum[i] = .003; redness[i] = 0; }
        }
      }
    }

    for (const d of dust) {
      if (d.z < .6) continue;
      const sx = Math.round(cx + d.x / d.z * focal), sy = Math.round(cy - d.y / d.z * focal);
      if (sx < 0 || sy < 0 || sx >= W || sy >= H || depth[sy * W + sx] < d.z) continue;
      const b = lightAt(d.x, d.y, d.z) * .11 * Math.exp(-d.z * FOG);
      lum[sy * W + sx] += b;
      if (d.z < 3 && sx + 1 < W) lum[sy * W + sx + 1] += b * .6;
    }

    // Eyes stay lit when the tubes don't.
    if (figZ && figZ <= 14) {
      const s = focal / figZ, hx = figX + .06;
      const sy = Math.round(cy - .64 * s);
      const left = Math.round(cx + (hx - .04) * s);
      const right = Math.max(left + 2, Math.round(cx + (hx + .04) * s));
      const glow = master < .3 ? .95 : .5;
      for (const ex of [left, right]) {
        if (ex >= 0 && ex < W && sy >= 0 && sy < H) { lum[sy * W + ex] = glow; redness[sy * W + ex] = 1; }
      }
    }

    // Dither to the palette, with VHS grain, a tracking band and torn rows.
    const bandY = ((t * .09) % 1.5 - .25) * H, bandH = H * .05;
    const grain = glitching ? .16 : .05;
    const L_ = lum, Rd = redness, out = pixels, shifts = rowShift;
    let r = seed;
    for (let y = 0; y < H; y++) {
      const shift = shifts[y], off = Math.abs(y - bandY);
      const band = off < bandH ? 1 - off / bandH : 0;
      const g = grain + band * .22, lift = band * .04;
      const row = y * W, by = (y & 3) << 2;
      for (let x = 0; x < W; x++) {
        let sx = x - shift;
        if (sx < 0) sx += W; else if (sx >= W) sx -= W;
        const j = row + sx;
        const raw = L_[j];
        r ^= r << 13; r ^= r >>> 17; r ^= r << 5;
        const l = (raw >= 1 ? 1 : GAMMA[(raw * 1024) | 0]) + ((r >>> 0) * 2.3283064365386963e-10 - .5) * g + lift;
        const th = BAYER[by | (x & 3)];
        let level = Math.floor(l * LEVELS + th);
        if (level < 0) level = 0; else if (level > LEVELS) level = LEVELS;
        out[row + x] = Rd[j] > th ? RED32[level] : GREEN32[level];
      }
    }
    seed = r;
    ctx.putImageData(image, 0, 0);
  }

  function resize() {
    const vw = Math.max(1, innerWidth), vh = Math.max(1, innerHeight);
    let scale = 3;
    while ((vw / scale) * (vh / scale) > 52000) scale++;
    W = Math.ceil(vw / scale); H = Math.ceil(vh / scale);
    canvas.width = W; canvas.height = H;
    image = ctx.createImageData(W, H);
    pixels = new Uint32Array(image.data.buffer);
    const n = W * H;
    lum = new Float32Array(n); redness = new Float32Array(n); depth = new Float32Array(n);
    gLamp = new Uint8Array(n);
    [gAmb, gPrev, gNear, gNext, gConst, gRed, gRedConst, gRedPulse] = Array.from({ length: 8 }, () => new Float32Array(n));
    rowShift = new Int16Array(H);
    colDx = new Float32Array(W); colZ = new Float32Array(W); colFog = new Float32Array(W); colDrip = new Uint8Array(W);
    rowDy = new Float32Array(H); rowZ = new Float32Array(H); rowFog = new Float32Array(H);
    focal = Math.min(W * 1.4, H * .9);
    geometryDirty = true;
    if (!running) renderFrame(clockT);
  }

  let running = false, raf = 0, last = 0, acc = 0;
  const STEP = 1 / 20;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    acc += Math.min(.25, (now - last) / 1000);
    last = now;
    if (acc < STEP) return;
    clockT += acc; acc = 0;
    renderFrame(clockT);
  }
  function start() {
    if (running || motionQuery.matches || document.hidden) return;
    running = true; last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
    cancelAnimationFrame(raf);
  }
  function syncMotion() {
    if (motionQuery.matches) {
      // A single still frame: lights steady, someone already waiting down the hall.
      stop(); figureStop = 2; clockT = 2; nextBlackout = Infinity; nextGlitch = Infinity;
      renderFrame(clockT);
    } else {
      if (nextBlackout === Infinity) { nextBlackout = clockT + 4; nextGlitch = clockT + 6; figureStop = -1; }
      start();
    }
  }

  addEventListener('resize', resize);
  addEventListener('pointermove', event => {
    targetX = event.clientX / innerWidth * 2 - 1;
    targetY = event.clientY / innerHeight * 2 - 1;
  }, { passive: true });
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
  motionQuery.addEventListener('change', syncMotion);

  let currentView = document.body.dataset.view || 'menu';
  addEventListener('arcade:view', event => {
    const view = event.detail.view;
    if (view === currentView) return;
    if (view === 'menu' && !motionQuery.matches) advanceFigure();
    glitchUntil = clockT + .22;
    flickerUntil = clockT + .3;
    currentView = view;
  });
  addEventListener('arcade:select-change', () => { flickerUntil = Math.max(flickerUntil, clockT + .16); });

  // VHS on-screen display: the clock is always stuck somewhere past 3 AM.
  const clock = document.getElementById('osd-clock');
  const tick = () => {
    if (!clock) return;
    const now = new Date(), pad = n => String(n).padStart(2, '0');
    clock.textContent = `03:${pad(now.getMinutes())}:${pad(now.getSeconds())} AM`;
  };
  tick();
  setInterval(tick, 1000);

  const whisper = document.getElementById('whisper');
  const lines = [
    "it's late. you should go home.",
    'the lights here never stay on.',
    'someone is still in the building.',
    'it only moves when the lights go out.'
  ];
  let line = 0;
  setInterval(() => {
    if (!whisper || motionQuery.matches || document.hidden) return;
    whisper.classList.add('is-changing');
    setTimeout(() => {
      line = (line + 1) % lines.length;
      whisper.textContent = lines[line];
      whisper.classList.remove('is-changing');
    }, 450);
  }, 11000);

  // Hooks for capturing deterministic screenshots.
  window.horrorScene = {
    blackout: () => { nextBlackout = clockT; },
    setFigure: index => { figureStop = index; renderFrame(clockT); },
    renderAt: time => { clockT = time; renderFrame(time); }
  };

  resize();
  syncMotion();
})();
