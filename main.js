import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { LightAudio } from './lightAudio.js';
import { SceneFog } from './sceneFog.js';
import { createNeonMarquee } from './neonMarquee.js';
import { BeamDust } from './beamDust.js';
import { CoinSlotLight } from './coinSlot.js';
import { NightWindow } from './nightWindow.js';
import { showPortfolioFallback } from './fallback.js';

const canvas = document.querySelector('#c');
const enterButton = document.querySelector('#enter-arcade');
const exitButton = document.querySelector('#exit-arcade');
const status = document.querySelector('#scene-status');
const soundButton = document.querySelector('#toggle-sound');
const lightSound = new LightAudio();
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
scene.fog = new THREE.FogExp2(0x000000, 0.035);
const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.05, 30);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
// The cabinet and light stay in place, so its shadow only needs one update.
renderer.shadowMap.autoUpdate = false;
let cabinet = null;
let screen = null;
let screenLoaded = false;
let frame = 0;
let transition = null;
let opened = false;
let opening = null;
let screenSurface = null;
let finishOpening = null;
let cabinetBounds = null;
let idleMaterial = null;
let floor = null;
let spotlightBeam = null;
let beamVisibility = 1;
// Sound is on unless the visitor muted it on an earlier visit. Browsers only
// allow audio after an interaction, so it starts on the first click, tap or key.
const soundPreferenceKey = 'arcade-sound';
const readSoundPreference = () => { try { return localStorage.getItem(soundPreferenceKey) !== 'off'; } catch { return true; } };
const saveSoundPreference = on => { try { localStorage.setItem(soundPreferenceKey, on ? 'on' : 'off'); } catch {} };
let soundEnabled = readSoundPreference();
let audioUnlocked = false;
let audioRequest = 0;
let pendingTinkStrength = 0;
let lastRenderedLightLevel = 1;
let atmosphere = null;
let atmosphereTimer = null;
let neonMarquee = null;
let beamDust = null;
let coinSlot = null;
let nightWindow = null;
const viewDirection = new THREE.Vector3(1, 0.04, 0.14).normalize();
const worldUp = new THREE.Vector3(0, 1, 0);

// Direct lights only: ambient and environment illumination are zero.
const keyLight = new THREE.DirectionalLight(0xc5d3e6, 0.4);
keyLight.position.set(3, 4, 2);
scene.add(keyLight);
const rimLight = new THREE.DirectionalLight(0x50789e, 0.3);
rimLight.position.set(-2, 2, -3);
scene.add(rimLight);

const spotlightIntensity = 22;
const spotlight = new THREE.SpotLight(0xf2eee4, spotlightIntensity, 8, Math.PI / 7, 0.85, 2);
spotlight.name = 'Overhead arcade spotlight';
spotlight.castShadow = true;
spotlight.shadow.mapSize.set(1024, 1024);
spotlight.shadow.camera.near = 0.1;
spotlight.shadow.camera.far = 8;
spotlight.shadow.bias = -0.0001;
spotlight.shadow.normalBias = 0.025;
scene.add(spotlight, spotlight.target);
const spotlightFlicker = { timer: null, burstUntil: 0, nextFlickerAt: 0 };

function updateSoundButton() {
  // The sprite shown follows aria-pressed in CSS; the label doubles as a tooltip.
  const label = soundEnabled ? 'Mute ambience' : 'Play ambience';
  soundButton.setAttribute('aria-pressed', String(soundEnabled));
  soundButton.setAttribute('aria-label', label);
  soundButton.title = label;
}

async function syncLightAudio() {
  const request = ++audioRequest;
  updateSoundButton();
  try {
    await lightSound.sync({ enabled: soundEnabled && audioUnlocked, hidden: document.hidden, opened });
    if (request === audioRequest) soundButton.title = soundButton.getAttribute('aria-label');
  } catch {
    // Ignore an obsolete play request if the user muted or hid the tab meanwhile.
    if (request !== audioRequest) return;
    soundEnabled = false;
    void lightSound.sync({ enabled: false, hidden: document.hidden, opened });
    updateSoundButton();
    soundButton.title = 'Could not play sound. Try again.';
  }
}

soundButton.addEventListener('click', () => {
  audioUnlocked = true;
  soundEnabled = !soundEnabled;
  saveSoundPreference(soundEnabled);
  void syncLightAudio();
});

// The first real interaction anywhere starts the default-on sound. Pressing the
// speaker itself is left to its own handler, so a first click can mute instead.
const unlockEvents = ['pointerdown', 'pointerup', 'keydown', 'touchend'];
function unlockAudio(event) {
  if (audioUnlocked || soundButton.contains(event.target)) return;
  if (navigator.userActivation && !navigator.userActivation.isActive) return;
  audioUnlocked = true;
  unlockEvents.forEach(type => window.removeEventListener(type, unlockAudio, true));
  void syncLightAudio();
}
unlockEvents.forEach(type => window.addEventListener(type, unlockAudio, true));

function createSpotlightBeam() {
  const direction = spotlight.target.position.clone().sub(spotlight.position).normalize();
  const roofHeight = cabinetBounds.max.y;
  const length = (spotlight.position.y - roofHeight + 0.4) / -direction.y;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      lightColor: { value: spotlight.color },
      lightLevel: { value: 1 },
      visibility: { value: 1 },
      opacity: { value: 0.06 },
      roofHeight: { value: roofHeight }
    },
    vertexShader: `
      varying vec3 vViewNormal;
      varying vec3 vViewDirection;
      varying float vWorldHeight;
      varying float vAlong;
      void main() {
        vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
        vViewNormal = normalize(normalMatrix * normal);
        vViewDirection = -viewPosition.xyz;
        vWorldHeight = (modelMatrix * vec4(position, 1.0)).y;
        vAlong = 1.0 - uv.y;
        gl_Position = projectionMatrix * viewPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 lightColor;
      uniform float lightLevel;
      uniform float visibility;
      uniform float opacity;
      uniform float roofHeight;
      varying vec3 vViewNormal;
      varying vec3 vViewDirection;
      varying float vWorldHeight;
      varying float vAlong;
      void main() {
        float facing = max(0.0, dot(normalize(vViewNormal), normalize(vViewDirection)));
        float softSides = pow(facing, 0.8);
        float softEnds = smoothstep(0.015, 0.12, vAlong)
          * (1.0 - smoothstep(0.9, 1.0, vAlong));
        // This proxy ends above the cabinet: it cannot simulate volumetric shadows.
        float roofFade = smoothstep(roofHeight + 0.025, roofHeight + 0.32, vWorldHeight);
        float falloff = 1.0 / (1.0 + vAlong * vAlong * 1.5);
        float alpha = opacity * lightLevel * visibility * softSides * softEnds * roofFade * falloff;
        gl_FragColor = vec4(lightColor, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  spotlightBeam = new THREE.Mesh(
    new THREE.ConeGeometry(Math.tan(spotlight.angle) * length, length, 48, 1, true), material
  );
  spotlightBeam.name = 'Soft spotlight haze';
  spotlightBeam.position.copy(spotlight.position).addScaledVector(direction, length * 0.5);
  spotlightBeam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), direction);
  spotlightBeam.renderOrder = 1;
  scene.add(spotlightBeam);
}

function updateSpotlightBeam() {
  if (!spotlightBeam) return;
  const lightLevel = spotlight.intensity / spotlightIntensity;
  spotlightBeam.material.uniforms.lightLevel.value = lightLevel;
  spotlightBeam.material.uniforms.visibility.value = beamVisibility;
  spotlightBeam.visible = lightLevel > 0 && beamVisibility > 0;
  const now = performance.now(), animate = !reducedMotion.matches;
  atmosphere?.update(now, beamVisibility, animate);
  beamDust?.update(now, lightLevel, beamVisibility, animate, renderer, camera);
  nightWindow?.update(now, beamVisibility, animate);
}

function syncAtmosphereAnimation() {
  clearInterval(atmosphereTimer);
  atmosphereTimer = null;
  // Dust, rain, lightning and the coin light only move in the live entry view.
  const live = !document.hidden && !opened && !reducedMotion.matches;
  coinSlot?.sync(live);
  nightWindow?.sync(live);
  if (atmosphere && live) {
    // Slow drift needs only ten updates per second; camera moves and flashes
    // still request their own frames independently.
    atmosphereTimer = setInterval(requestRender, 100);
  }
  requestRender();
}

function updateSpotlightFlicker() {
  spotlightFlicker.timer = null;
  if (!cabinet || document.hidden || opened || reducedMotion.matches) return;
  const time = performance.now();
  const previousLevel = spotlight.intensity / spotlightIntensity;
  let delay;
  if (time >= spotlightFlicker.burstUntil) {
    spotlight.intensity = spotlightIntensity;
    if (time >= spotlightFlicker.nextFlickerAt) {
      // Same burst lengths, pauses and pulse levels as the original tube light.
      spotlightFlicker.burstUntil = time + 120 + Math.random() * 380;
      spotlightFlicker.nextFlickerAt = spotlightFlicker.burstUntil + 1800 + Math.random() * 5200;
      delay = 16;
    } else {
      delay = spotlightFlicker.nextFlickerAt - time;
    }
  } else {
    const levels = [0, 0.015, 0.08, 0.25, 0.65, 1.25];
    spotlight.intensity = spotlightIntensity * levels[Math.floor(Math.random() * levels.length)];
    delay = Math.min(25 + Math.random() * 75, spotlightFlicker.burstUntil - time);
  }
  const change = Math.abs(spotlight.intensity / spotlightIntensity - previousLevel);
  if (change >= 0.25) pendingTinkStrength = Math.max(pendingTinkStrength, change);
  requestRender();
  spotlightFlicker.timer = setTimeout(updateSpotlightFlicker, delay);
}

function syncSpotlightFlicker() {
  clearTimeout(spotlightFlicker.timer);
  spotlightFlicker.timer = null;
  spotlight.intensity = spotlightIntensity;
  spotlightFlicker.burstUntil = 0;
  spotlightFlicker.nextFlickerAt = performance.now() + 1500 + Math.random() * 1000;
  pendingTinkStrength = 0;
  requestRender();
  if (cabinet && !document.hidden && !opened && !reducedMotion.matches) {
    spotlightFlicker.timer = setTimeout(updateSpotlightFlicker, spotlightFlicker.nextFlickerAt - performance.now());
  }
}

function createFloor() {
  const loader = new THREE.TextureLoader();
  const map = loader.load('/Floor.webp', requestRender);
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = loader.load('/floor-normal-small.webp', requestRender);
  for (const texture of [map, normalMap]) {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(2.5, 2.5);
    texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  }
  const material = new THREE.MeshStandardMaterial({
    map, normalMap, normalScale: new THREE.Vector2(0.15, 0.15),
    color: 0x6a5d4f, roughness: 0.98, metalness: 0
  });
  // Let the floor disappear into black without showing the edges of a platform.
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>',
      '#include <common>\nvarying vec3 vFloorPosition;')
      .replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvFloorPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>',
      '#include <common>\nvarying vec3 vFloorPosition;')
      .replace('#include <tonemapping_fragment>',
        'gl_FragColor.rgb *= 1.0 - smoothstep(2.0, 3.9, length(vFloorPosition.xz));\n#include <tonemapping_fragment>');
  };
  floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), material);
  floor.name = 'Dim wood flooring';
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = cabinetBounds.min.y - 0.006;
  floor.receiveShadow = true;
  scene.add(floor);
}

function requestRender() {
  if (!frame && !document.hidden) frame = requestAnimationFrame(render);
}

function poseForView(zoomed) {
  if (zoomed && screen) {
    screen.updateWorldMatrix(true, false);
    const target = screen.getWorldPosition(new THREE.Vector3());
    const rotation = screen.getWorldQuaternion(new THREE.Quaternion());
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(rotation);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(rotation);
    const tangent = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const distance = Math.max(0.53 / (2 * tangent * 0.82), 0.61 / (2 * tangent * camera.aspect * 0.9));
    const position = target.clone().addScaledVector(normal, distance);
    return { position, quaternion: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(position, target, up)) };
  }
  const target = cabinetBounds.getCenter(new THREE.Vector3());
  const size = cabinetBounds.getSize(new THREE.Vector3());
  target.y += size.y * 0.09;
  const tangent = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const projectedWidth = size.z * viewDirection.x + size.x * viewDirection.z;
  const distance = Math.max(size.y / (2 * tangent * 0.68), projectedWidth / (2 * tangent * camera.aspect * 0.72));
  const position = target.clone().addScaledVector(viewDirection, distance + size.x * 0.5);
  return { position, quaternion: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(position, target, worldUp)) };
}

// The window hangs on a far wall behind the cabinet. It is placed through the
// entry camera so it sits beside the cabinet on wide screens and above its
// shoulder on tall ones.
const windowWallX = -4;
function placeNightWindow() {
  if (!nightWindow || !cabinetBounds) return;
  const pose = poseForView(false);
  const viewer = camera.clone();
  viewer.position.copy(pose.position);
  viewer.quaternion.copy(pose.quaternion);
  viewer.updateMatrixWorld();
  const aim = camera.aspect < 0.9 ? new THREE.Vector2(0.5, 0.62) : new THREE.Vector2(0.5, 0.3);
  const ray = new THREE.Raycaster();
  ray.setFromCamera(aim, viewer);
  const center = ray.ray.at((windowWallX - ray.ray.origin.x) / ray.ray.direction.x, new THREE.Vector3());
  center.y = THREE.MathUtils.clamp(center.y, 1.7, 3.6);
  nightWindow.setCenter(center);
}

function applyPose(pose) {
  camera.position.copy(pose.position);
  camera.quaternion.copy(pose.quaternion);
  camera.updateMatrixWorld();
}

function moveToView(zoomed, duration) {
  const destination = poseForView(zoomed);
  transition = {
    start: performance.now(), duration: reducedMotion.matches ? 0 : duration,
    fromPosition: camera.position.clone(), fromQuaternion: camera.quaternion.clone(),
    fromBeamVisibility: beamVisibility,
    ...destination, zoomed
  };
  requestRender();
}

function updateEntryTarget() {
  if (!cabinetBounds || opened || transition) return;
  const min = new THREE.Vector2(Infinity, Infinity);
  const max = new THREE.Vector2(-Infinity, -Infinity);
  for (const x of [cabinetBounds.min.x, cabinetBounds.max.x]) {
    for (const y of [cabinetBounds.min.y, cabinetBounds.max.y]) {
      for (const z of [cabinetBounds.min.z, cabinetBounds.max.z]) {
        const point = new THREE.Vector3(x, y, z).project(camera);
        const px = (point.x * 0.5 + 0.5) * window.innerWidth;
        const py = (-point.y * 0.5 + 0.5) * window.innerHeight;
        min.min(new THREE.Vector2(px, py));
        max.max(new THREE.Vector2(px, py));
      }
    }
  }
  enterButton.style.left = `${min.x}px`;
  enterButton.style.top = `${min.y}px`;
  enterButton.style.width = `${max.x - min.x}px`;
  enterButton.style.height = `${max.y - min.y}px`;
  enterButton.hidden = false;
}

function render(time) {
  frame = 0;
  if (document.hidden) return;
  if (transition) {
    const progress = transition.duration === 0 ? 1 : Math.min(1, (time - transition.start) / transition.duration);
    const eased = progress * progress * (3 - 2 * progress);
    camera.position.lerpVectors(transition.fromPosition, transition.position, eased);
    camera.quaternion.slerpQuaternions(transition.fromQuaternion, transition.quaternion, eased);
    beamVisibility = THREE.MathUtils.lerp(transition.fromBeamVisibility, transition.zoomed ? 0 : 1, eased);
    if (progress === 1) {
      const zoomed = transition.zoomed;
      transition = null;
      exitButton.hidden = !zoomed;
      if (!zoomed) {
        updateEntryTarget();
        enterButton.focus({ preventScroll: true });
      }
    }
  }
  camera.updateMatrixWorld();
  updateSpotlightBeam();
  renderer.render(scene, camera);
  // Start a predecoded transient on the same frame that shows the light change.
  const lightLevel = spotlight.intensity / spotlightIntensity;
  const visibleChange = Math.abs(lightLevel - lastRenderedLightLevel);
  if (pendingTinkStrength > 0 && visibleChange >= 0.25) lightSound.playTink(visibleChange);
  lastRenderedLightLevel = lightLevel;
  pendingTinkStrength = 0;
  if (opened && screenLoaded && !transition) positionPortfolioScreen();
  updateEntryTarget();
  if (transition) requestRender();
}

function resize() {
  const width = window.innerWidth, height = window.innerHeight;
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.25, Math.sqrt(1440000 / Math.max(1, width * height)));
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(width, height);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  if (cabinetBounds) {
    if (transition) moveToView(opened, 250);
    else applyPose(poseForView(opened));
    placeNightWindow();
  }
  requestRender();
}
window.addEventListener('resize', resize);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { cancelAnimationFrame(frame); frame = 0; }
  else requestRender();
  syncSpotlightFlicker();
  syncAtmosphereAnimation();
  void syncLightAudio();
});
reducedMotion.addEventListener('change', syncSpotlightFlicker);
reducedMotion.addEventListener('change', syncAtmosphereAnimation);
canvas.addEventListener('webglcontextrestored', () => {
  renderer.shadowMap.needsUpdate = true;
  requestRender();
});
resize();

function createIdleScreen() {
  const display = document.createElement('canvas');
  display.width = 610; display.height = 530;
  const context = display.getContext('2d');
  const glow = context.createRadialGradient(305, 265, 5, 305, 265, 370);
  glow.addColorStop(0, '#142b25'); glow.addColorStop(1, '#020605');
  context.fillStyle = glow; context.fillRect(0, 0, 610, 530);
  context.fillStyle = 'rgba(0, 0, 0, 0.24)';
  for (let y = 0; y < 530; y += 4) context.fillRect(0, y, 610, 2);
  context.textAlign = 'center';
  context.fillStyle = '#7ba28d'; context.font = '18px monospace';
  context.fillText("EFFAN'S / PORTFOLIO", 305, 180);
  context.fillStyle = '#e5f5e8';
  context.font = 'bold 64px monospace';
  context.fillText('CLICK HERE', 305, 258);
  context.fillText('TO START', 305, 330);
  const texture = new THREE.CanvasTexture(display);
  texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, fog: false });
}

// The reading camera faces the display head-on. Project its corners once the
// camera settles so the interactive frame can stay in a single, flat DOM layer.
function positionPortfolioScreen() {
  const corner = (x, y) => screen.localToWorld(new THREE.Vector3(x, y, 0)).project(camera);
  const topLeft = corner(-0.305, 0.265);
  const topRight = corner(0.305, 0.265);
  const scale = (topRight.x - topLeft.x) * innerWidth / (2 * 610);
  screenSurface.style.left = (1 + topLeft.x) * innerWidth / 2 + 'px';
  screenSurface.style.top = (1 - topLeft.y) * innerHeight / 2 + 'px';
  screenSurface.style.transform = `scale(${scale})`;
  if (screenSurface.style.visibility === 'hidden') {
    screenSurface.style.visibility = 'visible';
    screenSurface.querySelector('iframe').contentDocument.querySelector('[data-section]')?.focus({ preventScroll: true });
  }
}

function createPortfolioScreen() {
  if (opening) return opening;
  // HTML, artwork and project media are only requested after the first click.
  opening = new Promise(resolve => {
    finishOpening = resolve;
    const surface = document.createElement('div');
    screenSurface = surface;
    surface.className = 'arcade-screen-surface';
    surface.style.width = '610px'; surface.style.height = '530px';
    surface.style.visibility = 'hidden';
    const iframe = document.createElement('iframe');
    iframe.title = "Effan's portfolio";
    iframe.className = 'arcade-screen-frame';
    iframe.src = '/arcadescreen.html';
    iframe.addEventListener('load', () => {
      if (screenSurface !== surface) { resolve(null); return; }
      iframe.contentDocument.addEventListener('keydown', event => {
        // Escape is reserved for the portfolio's own back navigation.
        if (event.key === 'Escape' && (!iframe.contentDocument.body.dataset.view || iframe.contentDocument.body.dataset.view === 'menu')) {
          event.stopPropagation();
          closePortfolio();
        }
      }, true);
      // Monitor sounds as the visitor moves through the portfolio screen.
      // Each section is a room off the corridor: walking between them has
      // its own footsteps and door, and each room its own background sound.
      let screenView = iframe.contentDocument.body.dataset.view || 'menu';
      iframe.contentWindow.addEventListener('arcade:view', event => {
        const view = event.detail.view;
        if (view === screenView) return;
        const from = roomOfView(screenView), to = roomOfView(view);
        screenView = view;
        lightSound.playScreen(view === 'menu' ? 'close' : 'open');
        if (from !== to) {
          lightSound.playWalk(to ? 'enter' : 'leave');
          lightSound.setRoom(to);
        }
      });
      screenLoaded = true;
      status.hidden = true;
      requestRender();
      finishOpening = null;
      resolve(iframe);
    }, { once: true });
    surface.appendChild(iframe);
    document.body.appendChild(surface);
  });
  return opening;
}

async function openPortfolio() {
  if (!cabinet || opened) return;
  opened = true;
  syncSpotlightFlicker();
  syncAtmosphereAnimation();
  void syncLightAudio();
  enterButton.hidden = true;
  moveToView(true, 1000);
  await createPortfolioScreen();
}

function roomOfView(view) {
  return { projects: 'monitors', detail: 'monitors', experience: 'records', contact: 'reception' }[view] || null;
}

function closePortfolio() {
  lightSound.setRoom(null);
  if (!opened) return;
  opened = false;
  syncSpotlightFlicker();
  syncAtmosphereAnimation();
  void syncLightAudio();
  exitButton.hidden = true;
  // Removing the frame also stops videos/GIFs, freeing them until the next visit.
  screenSurface?.remove();
  screenSurface = null;
  finishOpening?.(null);
  finishOpening = null;
  opening = null;
  screenLoaded = false;
  moveToView(false, 800);
}
// Warm the browser cache with the portfolio screen once the scene is idle, or
// as soon as someone points at or focuses the cabinet, so the zoom never waits
// for it. Only the files are fetched; the iframe itself is still created on click.
// Plain low-priority fetches fill the regular HTTP cache that the iframe's
// styles, scripts and font are loaded from. (<link rel="prefetch"> is kept
// separately for page navigations, and the 8 KB page itself is cached per
// frame, so it is left to load on click.)
const portfolioFiles = [
  '/arcade-menu.css', '/arcade-projects.js', '/arcade-experience.js',
  '/arcade-menu.js', '/arcade-horror.js', '/arcade-assets/PixelifySans.ttf',
  '/arcade-assets/chevron-left.svg', '/arcade-assets/chevron-right.svg'
];
let portfolioPrefetched = false;
function prefetchPortfolio() {
  if (portfolioPrefetched || opened) return;
  portfolioPrefetched = true;
  for (const url of portfolioFiles) {
    // Reading the body lets the response finish and be stored in the cache.
    fetch(url, { priority: 'low' }).then(response => response.arrayBuffer()).catch(() => {});
  }
}
function schedulePortfolioPrefetch() {
  // Respect data-saver: then only an actual hover or focus triggers it.
  if (navigator.connection?.saveData) return;
  if ('requestIdleCallback' in window) requestIdleCallback(prefetchPortfolio, { timeout: 4000 });
  else setTimeout(prefetchPortfolio, 1500);
}
enterButton.addEventListener('pointerenter', prefetchPortfolio);
enterButton.addEventListener('focus', prefetchPortfolio);
enterButton.addEventListener('click', openPortfolio);
exitButton.addEventListener('click', closePortfolio);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && opened) closePortfolio();
});

new GLTFLoader().load('/arcade-machine/Arcade_Machine.glb', gltf => {
  cabinet = gltf.scene;
  cabinet.name = 'Arcade cabinet';
  cabinet.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(cabinet);
  const center = bounds.getCenter(new THREE.Vector3());
  cabinet.position.set(-center.x, -bounds.min.y, -center.z);
  scene.add(cabinet);
  cabinet.updateMatrixWorld(true);
  cabinetBounds = new THREE.Box3().setFromObject(cabinet);
  const cabinetCenter = cabinetBounds.getCenter(new THREE.Vector3());
  spotlight.position.set(cabinetBounds.max.x + 0.85, cabinetBounds.max.y + 1.5, cabinetCenter.z + 0.25);
  spotlight.target.position.copy(cabinetCenter).setY(cabinetCenter.y * 0.8);
  createSpotlightBeam();
  cabinet.traverse(object => {
    if (object.isMesh) { object.castShadow = true; object.receiveShadow = true; }
  });
  createFloor();
  atmosphere = new SceneFog(scene, spotlight, keyLight, rimLight, spotlightIntensity);
  beamDust = new BeamDust(scene, spotlight, floor.position.y);
  nightWindow = new NightWindow(scene, {
    center: new THREE.Vector3(-4, 1.95, -2.9),
    floorY: floor.position.y,
    floorMap: floor.material.map,
    floorTint: floor.material.color,
    requestRender,
    onStrike: () => lightSound.playThunder()
  });
  syncAtmosphereAnimation();
  renderer.shadowMap.needsUpdate = true;
  syncSpotlightFlicker();
  idleMaterial = createIdleScreen();
  screen = new THREE.Mesh(new THREE.PlaneGeometry(0.61, 0.53), idleMaterial);
  screen.name = 'Arcade display';
  screen.position.set(0.3, 1.348, 0);
  screen.rotation.set(-0.3, Math.PI / 2, 0, 'YXZ');
  cabinet.add(screen);
  const screenGlow = new THREE.PointLight(0x8cc5b1, 0.3, 1.1, 2);
  screenGlow.position.copy(screen.position).add(new THREE.Vector3(0.25, 0.05, 0));
  cabinet.add(screenGlow);
  // Mounted on the coin door in the lower front panel.
  coinSlot = new CoinSlotLight(cabinet, new THREE.Vector3(0.318, 0.4, -0.2), requestRender);
  syncAtmosphereAnimation();
  void createNeonMarquee(cabinet).then(marquee => {
    neonMarquee = marquee;
    requestRender();
  }).catch(error => console.warn('Could not load the neon marquee:', error));
  applyPose(poseForView(false));
  placeNightWindow();
  canvas.setAttribute('aria-label', "An illuminated arcade cabinet with an amber EFFAN'S PORTFOLIO neon sign and a CLICK HERE TO START prompt");
  updateSoundButton();
  soundButton.hidden = false;
  requestRender();
  schedulePortfolioPrefetch();
}, undefined, error => {
  showPortfolioFallback('The arcade could not load.');
  console.error('Could not load the arcade cabinet:', error);
});
