// Haunted building rendered behind the arcade screen: a corridor, and a room
// off it for each section of the portfolio.
// The scene is ray-cast per pixel at low resolution into a cached G-buffer,
// relit every frame from the current light levels, ordered-dithered to a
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
  const fract = v => v - Math.floor(v);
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
  let depth, mask, gLamp, gAmb, gPrev, gNear, gNext, gConst, gRed, gRedConst, gRedPulse, geometryDirty = true;
  const lamp = new Float32Array(LAMPS);
  const lampPad = new Float32Array(LAMPS + 2);
  const roomLevel = new Float32Array(3);
  let master = 1, redPulse = 1;
  let parallaxX = 0, parallaxY = 0, targetX = 0, targetY = 0;
  let figureStop = -1, absentFor = 0, movedThisBlackout = false, roomFigure = false;
  let blackoutStart = -1, nextBlackout = 4.5, flickerUntil = 0, glitchUntil = 0, nextGlitch = 7;
  let clockT = 0, blackoutClass = false;
  const dust = Array.from({ length: 42 }, () => ({
    x: Math.random() * 1.8 - .9, y: Math.random() * 2 - 1, z: 1.2 + Math.random() * 13, p: Math.random() * 6.28
  }));

  // ---------- Rooms behind the tapes ----------
  // Each room is a box (two side walls, floor, ceiling and a back wall) plus a
  // few boxes of furniture, ray-cast like the corridor and painted with
  // formulas. Up to three lights per room change level every frame; an
  // optional red light stays on through blackouts like an emergency sign.
  // Pixels the figure may appear behind (a frosted window) are flagged in `mask`.
  const S_FLOOR = 1, S_CEIL = 2, S_LEFT = 3, S_RIGHT = 4, S_BACK = 5;
  const X_FACE = 0, TOP_FACE = 1, FRONT_FACE = 2;
  const mat = { albedo: 0, emit: 0, ch: 0, red: 0, pulse: 0, mask: 0 };
  const glow = (albedo, emit, ch) => { mat.albedo = albedo; mat.emit = emit; mat.ch = ch; };
  const plaster = (u, v, base) => base * (.72 + .45 * noise(u * 1.3 + 20, v * 1.6 + 20));
  const sputter = (t, k) => {
    const failing = hash(k * 13.1 + Math.floor(t * .7)) > .5, r = hash(k * 91.7 + Math.floor(t * 14) * 1.37);
    return failing && r < .55 ? (r < .2 ? 0 : .35) : 1;
  };
  const buzz = (t, k) => .95 + .05 * hash(Math.floor(t * 20) + k * 7.3);
  const wallpaper = (u, y) => {
    if (y < -.3) return fract(u * 2 + 50) < .05 ? .07 : .13;
    if (y < -.25) return .3;
    const peel = noise(u * 1.1 + 7, y * 1.3);
    return (fract(u * 3 + 50) < .5 ? .2 : .17) * (peel > .66 ? 1.5 - peel : 1);
  };

  // Projects: a security room. A wall of CRTs, shelves of tapes, a desk.
  function paintMonitorRoom(s, x, y, z) {
    if (s === S_FLOOR) {
      mat.albedo = fract(x * 1.5 + 10) < .04 || fract(z * 1.5) < .04 ? .06 : .12 + .06 * noise(x * 2 + 40, z * 2);
      if (z > 1.5 && Math.abs(x + .9 - .35 * Math.sin(z * 1.4)) < .035) mat.albedo = .03;
    } else if (s === S_CEIL) {
      mat.albedo = fract(x * 1.2 + 10) < .05 || fract(z * 1.2) < .05 ? .06 : .1;
      if (Math.abs(x + .4) < .13 && Math.abs(z - 2.4) < .5) glow(.05, 1.1, 0);
    } else if (s === S_LEFT) {
      if (z > 1 && z < 4.9 && y > -.95 && y < 1.21) {
        const sy = (y + .95) / .54, shelf = Math.floor(sy), f = sy - shelf;
        if (z < 1.06 || z > 4.84 || f < .07) mat.albedo = .3;
        else if (f < .72) {
          const id = Math.floor(z / .09) + shelf * 97;
          if (hash(id * .7 + 3.3) < .1) mat.albedo = .03;
          else {
            mat.albedo = f > .32 && f < .44 ? .34 : .09 + .13 * hash(id * 1.3);
            if (fract(z / .09) < .14) mat.albedo *= .5;
          }
        } else mat.albedo = .04;
      } else mat.albedo = y < -.85 ? .07 : plaster(z, y, .2);
    } else if (s === S_RIGHT) {
      mat.albedo = y < -.85 ? .07 : plaster(z, y, .2);
    } else {
      const bx = (x + 2) / .75, by = (y + .3) / .52;
      if (bx >= 0 && bx < 4 && by >= 0 && by < 3) {
        const col = Math.floor(bx), row = Math.floor(by), u = bx - col, v = by - row, id = col + row * 4;
        mat.albedo = u < .04 || v < .04 ? .03 : .08;
        if (u > .1 && u < .9 && v > .13 && v < .87) {
          const su = (u - .5) / .8, sv = (v - .5) / .74, r = su * su * 1.2 + sv * sv * 1.5;
          const state = hash(id * 3.7 + 1.3);
          mat.albedo = .02;
          if (id === 6) { mat.red = .05; mat.pulse = .4 * (1 - r); }
          else if (state < .2) mat.albedo = su > .1 && su < .28 && sv > .15 ? .1 : .035;
          else {
            let e = (.5 + .5 * state) * Math.max(0, 1 - r * 1.3);
            if (fract(y * 32) < .45) e *= .55;
            // One camera feed has someone standing in it.
            if (id === 9 && inFigure(su * 3.4, sv * 2.3 - .15)) e *= .08;
            glow(.02, e, 1 + ((col + row) & 1));
          }
        }
      } else mat.albedo = y < -.85 ? .07 : plaster(x, y, .19);
    }
  }
  function monitorDesk(axis, x, y, z) {
    if (axis === TOP_FACE) {
      mat.albedo = .2 * (.8 + .3 * noise(x * 3, z * 3));
      if (x > -1.55 && x < -.85 && z > 4.6 && z < 4.86) mat.albedo = fract(x * 22) < .3 || fract(z * 22) < .3 ? .05 : .13;
      const mx = x + .65, mz = z - 4.75;
      if (mx * mx + mz * mz < .004) mat.albedo = .32;
    } else if (axis === FRONT_FACE) {
      mat.albedo = y > -.5 ? .14 : fract(x * 1.1 + 10) < .03 ? .04 : .1;
    } else mat.albedo = .08;
  }

  // Experience: the records room. Filing cabinets, a desk lamp, a bare bulb
  // and a door whose frosted window lets in light from somewhere else.
  function paintRecordsRoom(s, x, y, z) {
    if (s === S_FLOOR) {
      const p = x * 4 + 40, plank = Math.floor(p);
      mat.albedo = fract(p) < .07 || fract(z * .6 + hash(plank) * 7) < .015
        ? .05 : (.13 + .07 * hash(plank)) * (.75 + .4 * noise(x * 6, z * .7));
      const cu = x * 2.5 + 30, cv = z * 2.5;
      if (hash((Math.floor(cu) + Math.floor(cv) * 57) * .37) > .87) {
        const fu = fract(cu), fv = fract(cv);
        if (fu > .2 && fu < .72 && fv > .25 && fv < .68) mat.albedo = .4;
      }
    } else if (s === S_CEIL) {
      mat.albedo = .1 * (.7 + .5 * noise(x * 1.2 + 3, z * 1.2));
    } else if (s === S_LEFT) {
      mat.albedo = wallpaper(z, y);
      if (z > 2.5 && z < 3.3 && y > .1 && y < .72) mat.albedo = z < 2.56 || z > 3.24 || y < .16 || y > .66 ? .3 : .06;
    } else if (s === S_RIGHT) {
      mat.albedo = wallpaper(z, y);
    } else if (x > .1 && x < 1.05 && y < .8) {
      if (x < .16 || x > .99 || y > .74) mat.albedo = .3;
      else if (x > .24 && x < .91 && y > .1 && y < .62) {
        glow(.04, .5 * (.75 + .35 * noise(x * 9, y * 9)), 2);
        mat.mask = 1;
        if (Math.abs(x - .575) < .012 || Math.abs(y - .36) < .012) mat.emit *= .3;
      } else {
        const kx = x - .22, ky = y + .12;
        mat.albedo = kx * kx + ky * ky < .0012 ? .45 : .12;
      }
    } else mat.albedo = wallpaper(x, y);
  }
  function cabinets(axis, x, y, z) {
    if (axis !== X_FACE) { mat.albedo = axis === TOP_FACE ? .12 : .14; return; }
    const u = (z - 1.1) / .82, fu = fract(u), v = (y + 1) / .355, fv = fract(v);
    if (fu < .04 || fu > .96) mat.albedo = .04;
    else if (fv < .05) mat.albedo = .05;
    else if (fu > .4 && fu < .6 && fv > .6 && fv < .7) mat.albedo = .45;
    else if (fu > .42 && fu < .58 && fv > .76 && fv < .88) mat.albedo = .33;
    else mat.albedo = (.15 + .04 * hash(Math.floor(u) * 4 + Math.floor(v))) * (.8 + .3 * noise(z * 4, y * 4));
  }
  function openDrawer(axis, x, y, z) {
    if (axis === TOP_FACE) mat.albedo = fract(z * 9) < .2 ? .3 : .42;
    else if (axis === X_FACE) mat.albedo = Math.abs(z - 3.23) < .07 && y > -.1 && y < -.05 ? .45 : .16;
    else mat.albedo = .15;
  }
  function recordsDesk(axis, x, y, z) {
    if (axis === TOP_FACE) {
      mat.albedo = .17 * (.8 + .3 * noise(x * 3 + 9, z * 3));
      const px = x + .62, pz = z - 3;
      if (px > 0 && px < .3 && pz > -.15 && pz < .2) mat.albedo = fract(pz * 30) < .3 ? .3 : .44;
    } else if (axis === FRONT_FACE) {
      mat.albedo = fract(x * 2 + 10) < .03 || (y > -.45 && y < -.42) ? .04 : .11;
    } else mat.albedo = .08;
  }
  function lampShade(axis) { glow(.22, axis === TOP_FACE ? .12 : .3, 1); }
  function lampStem() { mat.albedo = .3; }

  // Contact: reception. A counter with a rotary phone, a clock stopped at
  // three, keys nobody collected, and an exit sign that never goes out.
  function paintReception(s, x, y, z) {
    if (s === S_FLOOR) {
      const u = x * 2 + 10, v = z * 2;
      mat.albedo = fract(u) < .06 || fract(v) < .06 ? .07 : ((Math.floor(u) + Math.floor(v)) & 1) ? .27 : .17;
      mat.albedo *= .7 + .5 * noise(x * 1.7 + 5, z * 1.1);
    } else if (s === S_CEIL) {
      mat.albedo = fract(x * 1.6 + 10) < .05 || fract(z * 1.6) < .05 ? .07 : .13;
      if (Math.abs(x) < .16) {
        if (Math.abs(z - 1.8) < .5) glow(.05, 1.4, 0);
        else if (Math.abs(z - 4.4) < .5) glow(.05, 1.4, 1);
      }
    } else if (s === S_LEFT) {
      mat.albedo = y < -.88 ? .07 : plaster(z, y, .19);
    } else if (s === S_RIGHT) {
      mat.albedo = y < -.88 ? .07 : plaster(z, y, .19);
      if (y > -.5 && y < .02 && ((z > 1.3 && z < 1.85) || (z > 2 && z < 2.55) || (z > 2.7 && z < 3.25))) mat.albedo = .1;
    } else {
      const ry = y - .9, d2 = x * x + ry * ry;
      if (d2 < .0676) {
        mat.albedo = d2 > .0484 ? .1 : .42;
        if ((Math.abs(ry) < .016 && x > 0 && x < .13) || (Math.abs(x) < .013 && ry > 0 && ry < .19)) mat.albedo = .05;
      } else if (x > -2.05 && x < -1.35 && y < .74) {
        // Exit door, standing open onto nothing.
        mat.albedo = x < -1.99 || x > -1.41 || y > .68 ? .3 : .015;
      } else if (x > -1.95 && x < -1.45 && y > .84 && y < 1) {
        mat.albedo = .02; mat.red = .4;
      } else if (x > -1.15 && x < -.35 && y > .1 && y < .7) {
        const ku = (x + 1.15) / .2, kv = (y - .1) / .2, fu = fract(ku), fv = fract(kv);
        mat.albedo = .2;
        if (fu > .4 && fu < .6 && fv > .78 && fv < .88) mat.albedo = .05;
        else if (hash(Math.floor(ku) + Math.floor(kv) * 5 + .5) > .35 && fu > .38 && fu < .62 && fv > .22 && fv < .76) mat.albedo = .38;
      } else if (x > .75 && x < 1.75 && y > 0 && y < .72) {
        const pu = (x - .75) / .333, pv = y / .36, id = Math.floor(pu) + Math.floor(pv) * 3, fu = fract(pu), fv = fract(pv);
        mat.albedo = .16 * (.8 + .4 * noise(x * 6, y * 6));
        if (hash(id * 2.1) > .3 && fu > .12 && fu < .86 && fv > .1 && fv < .88) {
          mat.albedo = .42;
          if (id === 4) mat.red = .03;
        }
      } else mat.albedo = y < -.88 ? .07 : y < -.25 ? .12 : plaster(x, y, .19);
    }
  }
  function counter(axis, x, y, z) {
    if (axis === TOP_FACE) {
      mat.albedo = .24;
      if (x > -.45 && x < .05 && z > 3.5 && z < 3.78) mat.albedo = fract(z * 40) < .25 || Math.abs(x + .2) < .01 ? .2 : .44;
    } else if (axis === FRONT_FACE) {
      mat.albedo = y < -.9 ? .06 : fract(x * 2.5 + 10) < .05 ? .07 : .15 * (.85 + .3 * noise(x * 4, y * 4));
    } else mat.albedo = .1;
  }
  function phone(axis, x, y, z) {
    mat.albedo = .06;
    if (axis === TOP_FACE) {
      const px = x - .75, pz = z - 3.69, r = px * px + pz * pz;
      if (r < .006) mat.albedo = r < .0012 ? .06 : .16;
    }
  }
  function chair(axis) { mat.albedo = axis === TOP_FACE ? .13 : axis === FRONT_FACE ? .09 : .08; }

  const ROOMS = {
    monitors: {
      width: 2.2, ceil: 1.5, depth: 5.5, fog: .07, amb: .03, cx: .42,
      lights: [
        { x: -.4, y: 1.4, z: 2.4, power: 1.6, bias: .5 },
        { x: -1.3, y: .45, z: 5.1, power: 2.2, bias: .6 },
        { x: .25, y: .45, z: 5.1, power: 2.2, bias: .6 }
      ],
      red: { x: -.12, y: .15, z: 5.3, power: .5, bias: .3 },
      figure: { x: .3, z: 5.05 },
      boxes: [{ x0: -2.2, x1: -.4, y0: -1, y1: -.32, z0: 4.5, z1: 5.5, paint: monitorDesk }],
      levels(t, m, out) {
        // A dying tube that only catches now and then; the screens lose sync.
        out[0] = (hash(Math.floor(t * .45) + .3) > .55 ? .85 * sputter(t, 2) : .1) * m;
        out[1] = (.82 + .18 * hash(Math.floor(t * 20) + 2.1)) * ((t * .37) % 1 < .06 ? .55 : 1) * m;
        out[2] = (.82 + .18 * hash(Math.floor(t * 20) + 7.9)) * m;
      },
      paint: paintMonitorRoom
    },
    records: {
      width: 1.9, ceil: 1.45, depth: 6, fog: .065, amb: .04, cx: .6,
      lights: [
        { x: .2, y: 1, z: 2.2, power: 2.4, bias: .35 },
        { x: -.15, y: -.12, z: 2.95, power: 1.2, bias: .1 },
        { x: .575, y: .35, z: 5.85, power: .9, bias: .45 }
      ],
      red: null,
      bulb: 0,
      figure: { x: .575, z: 6.6, window: true },
      boxes: [
        { x0: 1.25, x1: 1.9, y0: -1, y1: .42, z0: 1.1, z1: 5.4, paint: cabinets },
        { x0: .87, x1: 1.25, y0: -.3, y1: .02, z0: 2.9, z1: 3.56, paint: openDrawer },
        { x0: -.75, x1: .25, y0: -1, y1: -.3, z0: 2.6, z1: 3.4, paint: recordsDesk },
        { x0: -.31, x1: .01, y0: -.08, y1: .02, z0: 2.82, z1: 3.08, paint: lampShade },
        { x0: -.165, x1: -.135, y0: -.3, y1: -.08, z0: 2.94, z1: 2.97, paint: lampStem }
      ],
      levels(t, m, out) {
        out[0] = .95 * sputter(t, 5) * buzz(t, 1) * m;
        out[1] = .9 * buzz(t, 4) * m;
        // Something on the other side of the glass blocks the light.
        out[2] = .65 * (roomFigure ? .55 : 1) * buzz(t, 6) * m;
      },
      paint: paintRecordsRoom
    },
    reception: {
      width: 2.2, ceil: 1.5, depth: 5.6, fog: .065, amb: .035, cx: .5,
      lights: [
        { x: 0, y: 1.4, z: 1.8, power: 2, bias: .5 },
        { x: 0, y: 1.4, z: 4.4, power: 2, bias: .5 },
        { x: .85, y: -.02, z: 3.7, power: .45, bias: .12 }
      ],
      red: { x: -1.7, y: .92, z: 5.45, power: .9, bias: .3 },
      redSteady: true,
      figure: { x: -.55, z: 4.7 },
      boxes: [
        { x0: -1.6, x1: 1.6, y0: -1, y1: -.22, z0: 3.4, z1: 4, paint: counter },
        { x0: .55, x1: .95, y0: -.22, y1: -.11, z0: 3.55, z1: 3.82, paint: phone },
        { x0: 1.6, x1: 2.2, y0: -1, y1: -.5, z0: 1.3, z1: 1.85, paint: chair },
        { x0: 1.6, x1: 2.2, y0: -1, y1: -.5, z0: 2, z1: 2.55, paint: chair },
        { x0: 1.6, x1: 2.2, y0: -1, y1: -.5, z0: 2.7, z1: 3.25, paint: chair }
      ],
      levels(t, m, out) {
        out[0] = .9 * sputter(t, 1) * buzz(t, 2) * m;
        out[1] = .85 * buzz(t, 3) * m;
        out[2] = .7 * buzz(t, 8) * m;
      },
      paint: paintReception
    }
  };

  // ---------- Walking between rooms ----------
  // A tape walks the camera down the corridor toward a door, cuts to black on
  // a tracking tear, then the room is revealed as the door swings open.
  // Leaving reverses it. Any click or key press skips to the end.
  const ROOM_OF = { menu: 'corridor', projects: 'monitors', detail: 'monitors', experience: 'records', contact: 'reception' };
  // Which side the door is on: the camera turns toward it while walking.
  const DOOR_SIDE = { monitors: -1, records: 1, reception: 0 };
  const WALK = .3, DARK = .12, OPEN = .26, FADE = .14, BACK = .32, WALK_DIST = 2.4;
  let scene = 'corridor', camZ = 0, panX = 0, trans = null;
  const fx = { blank: false, open: 1, side: 1, dim: 1 };

  function setScene(name) {
    if (scene === name) return;
    scene = name;
    geometryDirty = true;
    // It does not follow you in; it turns up after the lights next go out.
    if (name !== 'corridor') roomFigure = false;
  }
  function finishTransition() {
    if (trans) setScene(trans.to);
    trans = null; camZ = 0; panX = 0;
  }
  function stepTransition(t) {
    fx.blank = false; fx.open = 1; fx.dim = 1;
    if (!trans) return;
    const p = t - trans.start;
    const openDoor = q => {
      setScene(trans.to);
      fx.open = 1 - (1 - q) * (1 - q);
      fx.side = trans.side || 1;
    };
    const tear = () => { if (!trans.torn) { trans.torn = true; glitchUntil = t + .18; } };
    if (trans.kind === 'enter') {
      if (p < WALK) {
        setScene('corridor');
        const e = (p / WALK) ** 2;
        camZ = WALK_DIST * e; panX = trans.side * e;
      } else if (p < WALK + DARK) {
        camZ = 0; panX = 0; setScene(trans.to); fx.blank = true; tear();
      } else if (p < WALK + DARK + OPEN) openDoor((p - WALK - DARK) / OPEN);
      else finishTransition();
    } else if (trans.kind === 'leave') {
      if (p < FADE) fx.dim = 1 - p / FADE;
      else if (p < FADE + BACK) {
        setScene('corridor'); tear();
        const e = (1 - (p - FADE) / BACK) ** 2;
        camZ = WALK_DIST * e; panX = trans.side * e;
      } else finishTransition();
    } else if (p < FADE) fx.dim = 1 - p / FADE;
    else if (p < FADE + OPEN) { tear(); openDoor((p - FADE) / OPEN); }
    else finishTransition();
  }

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
  function sceneLightAt(x, y, z) {
    if (scene === 'corridor') return lightAt(x, y, z + camZ);
    const room = ROOMS[scene];
    let sum = room.amb * master;
    room.lights.forEach((l, k) => {
      const lx = l.x - x, ly = l.y - y, lz = l.z - z;
      sum += roomLevel[k] * l.power / (l.bias + lx * lx + ly * ly + lz * lz);
    });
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
      if (p >= .8 && !movedThisBlackout) {
        movedThisBlackout = true;
        if (scene === 'corridor') advanceFigure();
        else roomFigure = roomFigure ? Math.random() < .5 : Math.random() < .6;
      }
    }
    if (t < flickerUntil) m *= hash(Math.floor(t * 24) * 1.7) > .45 ? 1 : .25;
    // The tubes stutter as you hurry past them.
    if (trans && trans.kind !== 'swap' && scene === 'corridor') m *= hash(Math.floor(t * 24) * 2.3) > .3 ? 1 : .35;
    m *= fx.dim;
    master = m;
    if (scene === 'corridor') for (let k = 0; k < LAMPS; k++) lamp[k] = lampLevel(k, t) * m;
    else ROOMS[scene].levels(t, m, roomLevel);

    const beat = (t * .75) % 1;
    redPulse = scene !== 'corridor' && ROOMS[scene].redSteady
      ? 1 : .5 + .5 * (Math.exp(-beat * beat * 90) + .7 * Math.exp(-(beat - .22) * (beat - .22) * 90));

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

    const dark = m < .3 && !trans;
    if (dark !== blackoutClass) { blackoutClass = dark; document.body.classList.toggle('is-blackout', dark); }
    return glitching;
  }

  // Bake the static scene for the current camera position. Every pixel keeps
  // its weights for the three nearest lamps and the red room, so a frame only
  // has to multiply them by this frame's lamp levels.
  function buildGeometry() {
    if (scene === 'corridor') buildCorridor();
    else buildRoom(ROOMS[scene]);
  }

  function buildCorridor() {
    const inv = 1 / focal;
    for (let x = 0; x < W; x++) {
      const dx = (x - cx) * inv, adx = dx < 0 ? -dx : dx, z = adx > 1e-4 ? 1 / adx : 1e9;
      colDx[x] = dx; colZ[x] = z; colFog[x] = z < FAR ? Math.exp(-z * FOG) : 0;
      colDrip[x] = hash(Math.floor((z + camZ) * 9) + (dx > 0 ? 5.3 : -5.3)) > .9 ? 1 : 0;
    }
    for (let y = 0; y < H; y++) {
      const dy = (cy - y) * inv, z = dy < 0 ? FLOOR / dy : dy > 0 ? CEIL / dy : 1e9;
      rowDy[y] = dy; rowZ[y] = z; rowFog[y] = z < FAR ? Math.exp(-z * FOG) : 0;
    }
    mask.fill(0);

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

        // Distances come from the camera; patterns and lamps from the building.
        const hx = dx * z, hy = dy * z, zw = z + camZ;
        let k = Math.round((zw - FIRST_LAMP) / LAMP_GAP);
        if (k < 0) k = 0; else if (k >= LAMPS) k = LAMPS - 1;
        gLamp[i] = k;
        let albedo, lampEmit = 0, constEmit = 0, redConst = 0, redPulseEmit = 0, redScale = 1;
        if (surface === 1) {
          const u = hx * 2 + 10, v = zw * 2, fu = u - Math.floor(u), fv = v - Math.floor(v);
          albedo = fu < .06 || fv < .06 ? .07 : ((Math.floor(u) + Math.floor(v)) & 1) ? .3 : .19;
          albedo *= .7 + .55 * noise(hx * 1.7, zw * 1.1);
          // Wet floor: smeared reflections of the tube lights.
          const lz = zw - (FIRST_LAMP + k * LAMP_GAP), e = hx * hx * 10 + lz * lz * 1.4;
          if (e < 6) lampEmit = .45 * Math.exp(-e) * (.6 + .4 * noise(hx * 6, zw * 3));
        } else if (surface === 2) {
          albedo = .13;
          const lz = zw - (FIRST_LAMP + k * LAMP_GAP), ahx = hx < 0 ? -hx : hx, alz = lz < 0 ? -lz : lz;
          if (ahx < .22 && alz < .55) {
            albedo = .05;
            if (ahx < .18 && alz < .5) { lampEmit = 1.6; constEmit = .03; }
          } else if ((hx * 1.6 + 10) % 1 < .05 || (zw * 1.6) % 1 < .05) {
            albedo = .07;
          }
        } else {
          const side = dx > 0 ? 1 : -1;
          const door = Math.floor((zw - DOOR_START) / DOOR_GAP);
          const dz = zw - DOOR_START - door * DOOR_GAP;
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
            else if (hy < -.12) albedo = (zw * 2 + 100) % 1 < .06 ? .09 : .17;
            else if (hy < -.06) albedo = .33;
            else albedo = (zw * 3 + 100) % 1 < .5 ? .28 : .24;
            const stain = noise(zw * 1.2 + side * 31, hy * 1.6);
            if (stain > .6) albedo *= 1.6 - stain;
            // Damp running down from the ceiling.
            if (hy > -.06 && colDrip[x]) albedo *= .55 + .45 * (1 - (CEIL - hy) / 1.3);
          }
          if (side === RED_SIDE) redScale = 0;
        }

        const af = albedo * fog, spread = (hy - LAMP_Y) * (hy - LAMP_Y) + hx * hx;
        const weight = n => {
          if (n < 0 || n >= LAMPS) return 0;
          const lz = zw - (FIRST_LAMP + n * LAMP_GAP);
          return af * 4.2 / (.45 + spread + lz * lz);
        };
        gAmb[i] = af * .022;
        gPrev[i] = weight(k - 1);
        gNear[i] = weight(k) + lampEmit * fog;
        gNext[i] = weight(k + 1);
        gConst[i] = constEmit * fog;
        if (redScale) {
          const rx = hx - RED_SIDE * 1.3, ry = hy + .1, rz = zw - RED_Z;
          gRed[i] = af * .9 / (.35 + rx * rx + ry * ry + rz * rz);
        }
        gRedConst[i] = redConst * fog;
        gRedPulse[i] = redPulseEmit * fog;
      }
    }
  }

  // A room: nearest of the side wall (per column), floor or ceiling (per row),
  // back wall and furniture (slab test per box). Light weights include a
  // facing term so the furniture reads as solid. Each pixel's three light
  // channels land in gPrev/gNear/gNext with gLamp 0, so the relight loop is
  // shared with the corridor.
  function buildRoom(room) {
    const inv = 1 / focal, RW = room.width, RC = room.ceil, D = room.depth, fogK = room.fog;
    const lights = room.lights, red = room.red, boxes = room.boxes;
    for (let x = 0; x < W; x++) {
      const dx = (x - cx) * inv, adx = dx < 0 ? -dx : dx;
      colDx[x] = dx; colZ[x] = adx > 1e-4 ? RW / adx : 1e9;
    }
    for (let y = 0; y < H; y++) {
      const dy = (cy - y) * inv;
      rowDy[y] = dy; rowZ[y] = dy < 0 ? FLOOR / dy : dy > 0 ? RC / dy : 1e9;
    }
    for (let y = 0, i = 0; y < H; y++) {
      const dy = rowDy[y];
      for (let x = 0; x < W; x++, i++) {
        const dx = colDx[x];
        let z = D, s = S_BACK, nx = 0, ny = 0, nz = -1;
        if (colZ[x] < z) { z = colZ[x]; s = dx > 0 ? S_RIGHT : S_LEFT; nx = dx > 0 ? -1 : 1; nz = 0; }
        if (rowZ[y] < z) { z = rowZ[y]; s = dy < 0 ? S_FLOOR : S_CEIL; nx = 0; ny = dy < 0 ? 1 : -1; nz = 0; }
        let hit = null, axis = -1;
        for (let b = 0; b < boxes.length; b++) {
          const box = boxes[b];
          let near = 0, far = z, ax = -1;
          if (dx !== 0) {
            let t0 = box.x0 / dx, t1 = box.x1 / dx;
            if (t0 > t1) { const swap = t0; t0 = t1; t1 = swap; }
            if (t0 > near) { near = t0; ax = X_FACE; }
            if (t1 < far) far = t1;
          } else if (box.x0 > 0 || box.x1 < 0) continue;
          if (dy !== 0) {
            let t0 = box.y0 / dy, t1 = box.y1 / dy;
            if (t0 > t1) { const swap = t0; t0 = t1; t1 = swap; }
            if (t0 > near) { near = t0; ax = TOP_FACE; }
            if (t1 < far) far = t1;
          } else if (box.y0 > 0 || box.y1 < 0) continue;
          if (box.z0 > near) { near = box.z0; ax = FRONT_FACE; }
          if (box.z1 < far) far = box.z1;
          if (ax >= 0 && near < far) { z = near; hit = box; axis = ax; }
        }
        if (hit) {
          nx = axis === X_FACE ? (dx > 0 ? -1 : 1) : 0;
          ny = axis === TOP_FACE ? (dy < 0 ? 1 : -1) : 0;
          nz = axis === FRONT_FACE ? -1 : 0;
        }

        const hx = dx * z, hy = dy * z, fog = Math.exp(-z * fogK);
        mat.albedo = .1; mat.emit = 0; mat.ch = 0; mat.red = 0; mat.pulse = 0; mat.mask = 0;
        if (hit) hit.paint(axis, hx, hy, z); else room.paint(s, hx, hy, z);
        depth[i] = z;
        mask[i] = mat.mask;
        gLamp[i] = 0;
        const af = mat.albedo * fog;
        const weight = l => {
          const lx = l.x - hx, ly = l.y - hy, lz = l.z - z, d2 = lx * lx + ly * ly + lz * lz;
          const facing = (nx * lx + ny * ly + nz * lz) / Math.sqrt(d2);
          return af * l.power * (facing > 0 ? .3 + .7 * facing : .3) / (l.bias + d2);
        };
        gAmb[i] = af * room.amb;
        gPrev[i] = weight(lights[0]) + (mat.ch === 0 ? mat.emit * fog : 0);
        gNear[i] = weight(lights[1]) + (mat.ch === 1 ? mat.emit * fog : 0);
        gNext[i] = weight(lights[2]) + (mat.ch === 2 ? mat.emit * fog : 0);
        gConst[i] = 0;
        gRed[i] = red ? weight(red) * .45 : 0;
        gRedConst[i] = mat.red * fog;
        gRedPulse[i] = mat.pulse * fog;
      }
    }
  }

  function renderFrame(t) {
    stepTransition(t);
    const glitching = updateState(t);
    const room = scene === 'corridor' ? null : ROOMS[scene];
    const portrait = W < H * .85;
    const frac = portrait ? .5 : room ? room.cx : .64;
    // Rooms rebuild more slowly than the corridor, so they sway half as much.
    const sway = room ? .5 : 1;
    const nextCx = Math.round(W * frac + parallaxX * W * .04 * sway - panX * W * .22);
    const nextCy = Math.round(H * (portrait ? .34 : .44) + parallaxY * H * .03 * sway);
    if (geometryDirty || nextCx !== cx || nextCy !== cy || (trans && scene === 'corridor')) {
      cx = nextCx; cy = nextCy; geometryDirty = false;
      buildGeometry();
    }

    // Relight from the G-buffer.
    if (room) {
      lampPad.fill(0);
      lampPad[0] = roomLevel[0]; lampPad[1] = roomLevel[1]; lampPad[2] = roomLevel[2];
    } else {
      lampPad[0] = 0; lampPad[LAMPS + 1] = 0;
      for (let k = 0; k < LAMPS; k++) lampPad[k + 1] = lamp[k];
    }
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

    // The figure: down the corridor under a lamp, or somewhere in the room.
    let figZ = 0, figX = 0, behindGlass = false;
    if (!room) {
      if (figureStop >= 0) { figZ = FIGURE_STOPS[figureStop] - camZ; figX = .08 + Math.sin(t * .37) * .025; }
    } else if (roomFigure && room.figure) {
      figZ = room.figure.z; figX = room.figure.x + Math.sin(t * .37) * .012; behindGlass = !!room.figure.window;
    }
    if (figZ > .5) {
      const s = focal / figZ;
      const x0 = Math.max(0, Math.floor(cx + (figX - .3) * s)), x1 = Math.min(W - 1, Math.ceil(cx + (figX + .3) * s));
      const y0 = Math.max(0, Math.floor(cy - .85 * s)), y1 = Math.min(H - 1, Math.ceil(cy + 1.02 * s));
      for (let y = y0; y <= y1; y++) {
        const wy = rowDy[y] * figZ;
        for (let x = x0; x <= x1; x++) {
          const i = y * W + x;
          if ((behindGlass ? mask[i] : depth[i] > figZ) && inFigure(colDx[x] * figZ - figX, wy)) {
            // Through frosted glass it is only a shape blocking the light.
            lum[i] = behindGlass ? lum[i] * .15 : .003; redness[i] = 0;
          }
        }
      }
    }

    const dustFog = room ? room.fog : FOG;
    for (const d of dust) {
      if (d.z < .6) continue;
      const sx = Math.round(cx + d.x / d.z * focal), sy = Math.round(cy - d.y / d.z * focal);
      if (sx < 0 || sy < 0 || sx >= W || sy >= H || depth[sy * W + sx] < d.z) continue;
      const b = sceneLightAt(d.x, d.y, d.z) * .11 * Math.exp(-d.z * dustFog);
      lum[sy * W + sx] += b;
      if (d.z < 3 && sx + 1 < W) lum[sy * W + sx + 1] += b * .6;
    }

    // A bare bulb hanging on its cord.
    if (room && room.bulb !== undefined) {
      const l = room.lights[room.bulb], s = focal / l.z;
      const bx = Math.round(cx + l.x * s), by = Math.round(cy - l.y * s), top = Math.max(0, Math.round(cy - room.ceil * s));
      if (bx >= 0 && bx < W) {
        for (let y = top; y < by && y < H; y++) if (depth[y * W + bx] > l.z) lum[y * W + bx] = .012;
        const level = .15 + roomLevel[room.bulb] * 1.2;
        for (let y = by; y <= by + 1; y++) {
          if (y < 0 || y >= H) continue;
          lum[y * W + bx] = level;
          if (bx + 1 < W) lum[y * W + bx + 1] = level * .7;
        }
      }
    }

    // Eyes stay lit when the lights don't.
    if (figZ > .5 && figZ <= 14 && (!behindGlass || master < .3)) {
      const s = focal / figZ, hx = figX + .06;
      const sy = Math.round(cy - .64 * s);
      const left = Math.round(cx + (hx - .04) * s);
      const right = Math.max(left + 2, Math.round(cx + (hx + .04) * s));
      const glowLevel = master < .3 ? .95 : .5;
      for (const ex of [left, right]) {
        if (ex >= 0 && ex < W && sy >= 0 && sy < H) { lum[sy * W + ex] = glowLevel; redness[sy * W + ex] = 1; }
      }
    }

    // Doorway: black between rooms, then the room opens up from one edge
    // with a sliver of light along the door.
    if (fx.blank) { lum.fill(0); redness.fill(0); }
    else if (fx.open < 1) {
      const reveal = fx.open * W, edge = fx.side < 0 ? W - reveal : reveal, scale = .35 + .65 * fx.open;
      for (let x = 0; x < W; x++) {
        const shown = fx.side < 0 ? x >= edge : x < edge, sliver = Math.abs(x - edge) < 1.5;
        for (let i = x; i < W * H; i += W) {
          if (!shown) { lum[i] = 0; redness[i] = 0; }
          else lum[i] = lum[i] * scale + (sliver ? .35 : 0);
        }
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
    mask = new Uint8Array(n); gLamp = new Uint8Array(n);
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
      stop(); finishTransition(); figureStop = 2; clockT = 2; nextBlackout = Infinity; nextGlitch = Infinity;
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
    currentView = view;
    if (view === 'menu' && !motionQuery.matches) advanceFigure();
    const target = ROOM_OF[view] || 'corridor';
    if (target === (trans ? trans.to : scene)) {
      glitchUntil = clockT + .22;
      flickerUntil = clockT + .3;
      return;
    }
    finishTransition();
    if (!running) { setScene(target); renderFrame(clockT); return; }
    const kind = scene === 'corridor' ? 'enter' : target === 'corridor' ? 'leave' : 'swap';
    const room = kind === 'leave' ? scene : target;
    trans = { kind, to: target, start: clockT, at: performance.now(), side: DOOR_SIDE[room] || 0, torn: false };
  });
  addEventListener('arcade:select-change', () => { flickerUntil = Math.max(flickerUntil, clockT + .16); });
  // Impatient visitors skip the walk. The press that started it does not count.
  const skip = () => { if (trans && performance.now() - trans.at > 80) finishTransition(); };
  addEventListener('pointerdown', skip, true);
  addEventListener('keydown', skip, true);

  // VHS on-screen display: the visitor's own local time, 12-hour.
  const clock = document.getElementById('osd-clock');
  const tick = () => {
    if (!clock) return;
    const now = new Date(), pad = n => String(n).padStart(2, '0');
    const hours = now.getHours(), suffix = hours < 12 ? 'AM' : 'PM';
    clock.textContent = `${pad(hours % 12 || 12)}:${pad(now.getMinutes())}:${pad(now.getSeconds())} ${suffix}`;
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
    renderAt: time => { clockT = time; renderFrame(time); },
    showRoom: (name, figure = false) => { finishTransition(); setScene(name); roomFigure = figure; renderFrame(clockT); },
    get state() { return { scene, transition: trans && trans.kind, roomFigure }; }
  };

  resize();
  syncMotion();
})();
