import * as THREE from 'three';

// A window far behind the cabinet: rain runs down fogged glass, a night sky
// sits behind it, and the same drops dapple a patch of cold light on the floor.
// Everything is procedural; it animates only on the scene's existing atmosphere
// tick, plus a few extra frames for each lightning flash.

const WIDTH = 1.45, HEIGHT = 1.85, FRAME = 0.07, MULLION = 0.022, MULLION_Y = 0.15;
const SILL_HEIGHT = 0.06, SILL_OVERHANG = 0.07;
const DROP_SCALE = 7.0;
// Overall window brightness. The cabinet stays the brightest thing in the room.
const GLOW = 0.62;

const shared = /* glsl */`
  #define WIN_HALF vec2(${(WIDTH / 2).toFixed(4)}, ${(HEIGHT / 2).toFixed(4)})
  #define FRAME ${FRAME.toFixed(4)}
  #define MULLION ${MULLION.toFixed(4)}
  #define MULLION_Y ${MULLION_Y.toFixed(4)}
  #define DROP_SCALE ${DROP_SCALE.toFixed(2)}
  #define GLOW ${GLOW.toFixed(3)}

  // Hashes without sine (Dave Hoskins).
  float h11(float p) { p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
  vec3 h32(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
    p3 += dot(p3, p3.yxz + 33.33);
    return fract((p3.xxy + p3.yzz) * p3.zyx);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = h32(i).x, b = h32(i + vec2(1, 0)).x, c = h32(i + vec2(0, 1)).x, d = h32(i + vec2(1, 1)).x;
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float fbm(vec2 p) { return vnoise(p) * .55 + vnoise(p * 2.07 + 3.1) * .3 + vnoise(p * 4.3 - 1.7) * .15; }

  // One layer of running drops. Space is in drop units (x: one column per unit,
  // cells three units tall). Each cell owns a drop that clings, then slides in
  // jerks, shrinking as it goes and leaving a wiped trail with beads.
  // Returns lens strength, wiped-trail mask, and the lens normal.
  vec4 dropLayer(vec2 p, float t, float speed) {
    float column = floor(p.x);
    p.y += h11(column * 13.7) * 7.0;
    vec2 id = vec2(column, floor(p.y / 3.0));
    vec2 st = vec2(fract(p.x) - .5, fract(p.y / 3.0) * 3.0);
    vec3 n = h32(id + 11.3);
    float run = fract(t * speed * (.55 + n.y) + n.z * 4.0);
    float slid = (floor(run * 4.0) + smoothstep(.45, 1.0, fract(run * 4.0))) / 4.0;
    float headY = 2.85 - slid * 3.0;
    float sway = (n.x - .5) * .45;
    float x = sway + .08 * sin(st.y * 3.1 + n.z * 6.28);
    float headX = sway + .08 * sin(headY * 3.1 + n.z * 6.28);
    // Some cells stay dry. (A zero radius would make smoothstep undefined.)
    float wet = step(.25, n.y);
    float radius = .2 * (1.0 - .45 * slid);
    vec2 d = vec2(st.x - headX, (st.y - headY) * .85);
    float lens = smoothstep(radius, radius * .55, length(d)) * wet;
    vec2 normal = d / radius;
    float above = st.y - headY;
    float trail = smoothstep(.13, .04, abs(st.x - x)) * step(0.0, above) * (1.0 - smoothstep(.2, 1.7, above)) * wet;
    float beadRow = floor(st.y * 4.0);
    float bead = smoothstep(.06, .02, length(vec2(st.x - x, (fract(st.y * 4.0) - .5) * .25)))
      * trail * step(.55, h11(beadRow + column * 7.1 + id.y * 3.3));
    lens = max(lens, bead * .85);
    return vec4(lens, trail, normal * lens);
  }

  // Lens, trail and normal for the whole pane at local position lp (metres).
  vec4 rainOnGlass(vec2 lp, float t) {
    vec2 p = lp * DROP_SCALE;
    vec4 a = dropLayer(p, t, .07);
    vec4 b = dropLayer(p * 1.7 + vec2(13.1, 5.3), t, .1);
    float trail = max(a.y, b.y);
    // Fine condensation beads that come and go, wiped away where drops ran.
    vec2 sp = p * 4.0;
    vec3 sn = h32(floor(sp) + 77.0);
    float life = fract(t * .04 + sn.z);
    float bead = smoothstep(.16 * sn.z + .05, .02, length(fract(sp) - .5 - (sn.xy - .5) * .6))
      * smoothstep(0.0, .15, life) * (1.0 - smoothstep(.6, 1.0, life)) * step(.45, sn.z) * (1.0 - trail);
    float lens = max(max(a.x, b.x), bead * .7);
    return vec4(lens, trail, a.zw + b.zw);
  }

  float glassMask(vec2 lp, float soft) {
    vec2 inner = WIN_HALF - FRAME;
    float m = smoothstep(inner.x + soft, inner.x - soft, abs(lp.x))
      * smoothstep(inner.y + soft, inner.y - soft, abs(lp.y));
    m *= smoothstep(MULLION - soft, MULLION + soft, abs(lp.x));
    m *= smoothstep(MULLION - soft, MULLION + soft, abs(lp.y - MULLION_Y));
    return m;
  }
`;

const skyChunk = /* glsl */`
  uniform float time;
  uniform float flash;
  // What lies outside: a dark sky with clouds and a veiled moon, a treeline,
  // and rain falling in the night. uv spans the window, 0..1.
  vec3 sky(vec2 uv, float t, float detail) {
    vec3 c = mix(vec3(.034, .048, .06), vec3(.008, .013, .022), smoothstep(.12, 1.0, uv.y));
    float cloud = fbm(vec2(uv.x * 2.2 + t * .008, uv.y * 3.0 - t * .002));
    c += vec3(.022, .028, .034) * smoothstep(.42, .85, cloud) * smoothstep(.25, 1.0, uv.y);
    float moon = exp(-length((uv - vec2(.27, .83)) * vec2(1.0, 1.3)) * 8.0);
    c += vec3(.075, .085, .095) * moon * (.55 + .45 * cloud);
    float ridge = .17 + .05 * fbm(vec2(uv.x * 5.0, 1.3)) + .03 * detail * vnoise(vec2(uv.x * 30.0, 4.0));
    c = mix(c, vec3(.004, .006, .008), smoothstep(ridge + .006, ridge - .006, uv.y));
    // Rain outside, fast and slanted.
    vec2 r = vec2(uv.x * 70.0 + uv.y * 6.0, uv.y * 2.2 + t * 7.0);
    vec3 rn = h32(floor(r));
    float streak = smoothstep(.12, 0.0, abs(fract(r.x) - .5)) * step(.93, rn.x) * smoothstep(.0, .6, fract(r.y)) * (1.0 - smoothstep(.6, 1.0, fract(r.y)));
    c += vec3(.03, .036, .042) * streak * detail;
    c += flash * vec3(.55, .6, .72) * (.35 + .65 * uv.y);
    return c;
  }
`;

export class NightWindow {
  constructor(scene, { center, floorY, floorMap, floorTint, requestRender, onStrike }) {
    this.requestRender = requestRender;
    this.onStrike = onStrike;
    this.group = new THREE.Group();
    this.group.name = 'Rain window';
    this.active = false;
    this.flashTimer = null;
    this.uniforms = { time: { value: 0 }, flash: { value: 0 } };
    // Light falls from the window down into the room.
    const lightDirection = new THREE.Vector3(1, -0.9, 0.25).normalize();

    const planeSize = new THREE.Vector2(WIDTH + SILL_OVERHANG * 2, HEIGHT + SILL_HEIGHT);
    const planeOffset = new THREE.Vector2(0, -SILL_HEIGHT / 2);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(planeSize.x, planeSize.y), new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, planeSize: { value: planeSize }, planeOffset: { value: planeOffset } },
      vertexShader: /* glsl */`
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: shared + skyChunk + /* glsl */`
        uniform vec2 planeSize;
        uniform vec2 planeOffset;
        varying vec2 vUv;
        void main() {
          vec2 lp = (vUv - .5) * planeSize + planeOffset;
          vec3 color;
          if (abs(lp.x) < WIN_HALF.x && abs(lp.y) < WIN_HALF.y) {
            float g = glassMask(lp, .0015);
            vec2 uv = lp / (WIN_HALF * 2.0) + .5;
            vec4 rain = rainOnGlass(lp, time);
            float lens = rain.x, trail = rain.y;
            vec2 bend = rain.zw;
            vec3 clear = sky(uv, time, 1.0);
            vec3 fogged = sky(uv, time, 0.0) * .7 + vec3(.012, .016, .02) * (1.0 + flash * 6.0);
            vec3 pane = mix(clear, fogged, .8 * (1.0 - trail));
            // Each drop is a small lens: a sharper, flipped and brighter view.
            vec3 refracted = sky(uv - bend * .07 + vec2(0.0, .03), time, 1.0) * 1.5 + .006;
            pane = mix(pane, refracted, lens);
            pane *= 1.0 - .55 * lens * smoothstep(.55, 1.0, length(bend));
            vec3 nrm = normalize(vec3(bend, 1.0));
            pane += lens * pow(max(0.0, dot(nrm, normalize(vec3(-.4, .6, .7)))), 24.0) * (.12 + flash * .5);
            // Frame and mullions: near black, rimmed by the light coming through.
            vec2 inner = WIN_HALF - FRAME;
            float toGlass = min(
              max(abs(lp.x) - inner.x, abs(lp.y) - inner.y) < 0.0
                ? min(abs(abs(lp.x) - MULLION), abs(abs(lp.y - MULLION_Y) - MULLION))
                : max(abs(lp.x) - inner.x, abs(lp.y) - inner.y),
              1.0);
            vec3 wood = vec3(.012, .011, .01) + vec3(.03, .036, .044) * exp(-toGlass * 70.0) * (1.0 + flash * 5.0);
            color = mix(wood, pane * GLOW, g);
          } else if (lp.y < -WIN_HALF.y) {
            float top = smoothstep(.012, .0, -WIN_HALF.y - lp.y);
            color = vec3(.014, .013, .012) + vec3(.035, .04, .05) * top * (1.0 + flash * 5.0);
          } else {
            discard;
          }
          gl_FragColor = vec4(color, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
    }));
    glass.name = 'Rain-streaked window';
    glass.rotation.y = Math.PI / 2;
    this.group.add(glass);

    // The wall around it is only revealed by its faint glow.
    const wallSize = new THREE.Vector2(7, 4.6);
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(wallSize.x, wallSize.y), new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, wallSize: { value: wallSize } },
      vertexShader: /* glsl */`
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: shared + /* glsl */`
        uniform float flash;
        uniform vec2 wallSize;
        varying vec2 vUv;
        void main() {
          vec2 lp = (vUv - .5) * wallSize;
          vec2 q = abs(lp) - (WIN_HALF + .03);
          float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
          if (d < 0.0) discard;
          float plaster = .75 + .25 * fbm(lp * 9.0) + .1 * fbm(lp * 1.3 + 4.0);
          float glow = exp(-d * 2.4) * .028 * GLOW * plaster * (1.0 + flash * 8.0);
          gl_FragColor = vec4(vec3(.55, .65, .8) * glow, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    }));
    wall.name = 'Window wall glow';
    wall.rotation.y = Math.PI / 2;
    this.group.add(wall);

    // A patch of window light on the floorboards, dappled by the same drops.
    const patchSize = new THREE.Vector2(6.5, 6);
    const patch = new THREE.Mesh(new THREE.PlaneGeometry(patchSize.x, patchSize.y), new THREE.ShaderMaterial({
      uniforms: {
        ...this.uniforms,
        floorMap: { value: floorMap },
        floorTint: { value: new THREE.Color(floorTint) },
        windowCenter: { value: new THREE.Vector3() },
        lightDirection: { value: lightDirection }
      },
      vertexShader: /* glsl */`
        varying vec3 vWorld;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: shared + /* glsl */`
        uniform float time;
        uniform float flash;
        uniform sampler2D floorMap;
        uniform vec3 floorTint;
        uniform vec3 windowCenter;
        uniform vec3 lightDirection;
        varying vec3 vWorld;
        void main() {
          // Trace back along the light to the window plane.
          float s = (vWorld.x - windowCenter.x) / lightDirection.x;
          if (s <= 0.0) discard;
          vec3 hit = vWorld - lightDirection * s;
          vec2 lp = vec2(windowCenter.z - hit.z, hit.y - windowCenter.y);
          float soft = .01 + s * .018;
          float g = glassMask(lp, soft);
          if (g < .002) discard;
          vec4 rain = rainOnGlass(lp, time);
          // Drops focus the light into bright spots ringed by shadow.
          float caustic = .72 + rain.x * 1.1 - smoothstep(.55, 1.0, length(rain.zw)) * .45 + rain.y * .08;
          vec2 floorUv = vec2((vWorld.x + 4.0) / 8.0, (4.0 - vWorld.z) / 8.0) * 2.5;
          vec3 albedo = texture2D(floorMap, floorUv).rgb * floorTint;
          float falloff = 1.0 / (1.0 + s * s * .12);
          vec3 light = vec3(.42, .55, .72) * g * caustic * falloff * GLOW * (2.6 + flash * 11.0);
          // A faint cold sheen keeps it reading as moonlight rather than warm wood.
          gl_FragColor = vec4(albedo * light + light * .012, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
    }));
    patch.name = 'Window light on the floor';
    patch.rotation.x = -Math.PI / 2;
    this.group.add(patch);

    // Lightning briefly lights the whole room from the window.
    this.lightning = new THREE.DirectionalLight(0xa8bddc, 0);
    this.lightning.target.position.set(0, 0.8, 0);
    this.group.add(this.lightning, this.lightning.target);

    Object.assign(this, { glass, wall, patch, floorY, lightDirection, planeOffset });
    this.setCenter(center);
    scene.add(this.group);
  }

  setCenter(center) {
    this.glass.position.set(center.x, center.y + this.planeOffset.y, center.z);
    this.wall.position.set(center.x - 0.02, center.y, center.z);
    // The light patch plane only needs to cover where the window's light lands.
    this.patch.position.set(center.x + 3.1, this.floorY + 0.003, center.z + 1.1);
    this.patch.material.uniforms.windowCenter.value.copy(center);
    this.lightning.position.copy(center).addScaledVector(this.lightDirection, -2).setY(center.y + 1.5);
  }

  update(time, visibility, animate) {
    if (animate) this.uniforms.time.value = time / 1000;
    this.group.visible = visibility > 0;
  }

  // Lightning runs only while the scene's atmosphere is animating.
  sync(active) {
    this.active = active;
    clearTimeout(this.flashTimer);
    this.flashTimer = null;
    this.setFlash(0);
    if (active) this.flashTimer = setTimeout(() => this.strike(), 9000 + Math.random() * 12000);
  }

  strike() {
    if (!this.active) return;
    this.onStrike?.();
    const pulses = [[0.9, 60], [0.15, 70], [0.6, 50], [0.05, 120], [0.35, 60], [0, 0]];
    let step = 0;
    const next = () => {
      if (!this.active) return;
      const [level, hold] = pulses[step++];
      this.setFlash(level);
      if (step < pulses.length) this.flashTimer = setTimeout(next, hold);
      else this.flashTimer = setTimeout(() => this.strike(), 18000 + Math.random() * 26000);
    };
    next();
  }

  setFlash(level) {
    this.uniforms.flash.value = level;
    this.lightning.intensity = level * 1.0;
    this.requestRender();
  }
}
