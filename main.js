import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { LightAudio } from './lightAudio.js';
import { SceneFog } from './sceneFog.js';
import { createNeonMarquee } from './neonMarquee.js';
import { BeamDust } from './beamDust.js';
import { CoinSlotLight, COIN_DURATION } from './coinSlot.js';
import { NightWindow } from './nightWindow.js';
import { CabinetControls } from './cabinetControls.js';
import { showPortfolioFallback } from './fallback.js';
import { surfaceTransform } from './surfaceTransform.js';

const canvas = document.querySelector('#c');
const enterButton = document.querySelector('#enter-arcade');
const entranceEnter = document.querySelector('#entrance-enter');
const entranceProjects = document.querySelector('#entrance-projects');
const entrancePanel = document.querySelector('#entrance-panel');
const exitButton = document.querySelector('#exit-arcade');
const coinButton = document.querySelector('#insert-coin');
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
// Only the coin uses a clipping plane, to hide the part already in the slot.
renderer.localClippingEnabled = true;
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
let pendingDestination = null;
let fullPhoneDetail = false;
let opening = null;
let screenSurface = null;
let finishOpening = null;
let slowScreenTimer = 0;
let cabinetBounds = null;
let idleMaterial = null;
let idleDisplay = null;
// Coins put in the slot and not yet spent. Starting spends one; starting with
// none puts one in first, so the coin always drops but never blocks the way.
let credits = 0;
let coinsInFlight = 0;
let startOnLanding = false;
let startTimer = 0;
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
let controls = null;
let windowCenter = null;
// Seated at the screen, pointing well outside it turns the head that way and
// it stays turned: right towards the window, down to the controls, up to the
// marquee. Pointing back at the screen turns it back. x and y run from -1 to 1
// and move on a spring; `limits` holds the rest pose and the angle to each
// target, and `zone` the screen's place on the page while turned.
const look = { x: 0, y: 0, vx: 0, vy: 0, targetX: 0, targetY: 0, last: 0, around: false, limits: null, zone: null };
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
  // The window stays up while reading, so the visitor can turn to look at it.
  nightWindow?.update(now, 1, animate);
}

function syncAtmosphereAnimation() {
  clearInterval(atmosphereTimer);
  atmosphereTimer = null;
  // Dust, rain, lightning and the coin light only move in the live entry view.
  const live = !document.hidden && !opened && !reducedMotion.matches;
  coinSlot?.sync(live);
  nightWindow?.sync(live);
  // While reading, the rain only moves when the visitor looks away from the screen.
  const lookingAround = look.around && opened && !document.hidden && !reducedMotion.matches;
  if (atmosphere && (live || lookingAround)) {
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
    // Frame the screen with the control panel below it. Measured along the
    // screen's own up axis from its centre: the screen spans +/-0.265 m and the
    // front row of buttons sits about 0.42 m below. The camera stays parallel
    // to the screen, so the screen projects to a flat rectangle and the page
    // on it stays sharp. On narrow screens the width decides: 0.76 m keeps the
    // whole panel, buttons included, in view beside the 0.61 m screen.
    const top = 0.29, bottom = -0.47;
    const tangent = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const distance = Math.max((top - bottom) / (2 * tangent), 0.76 / (2 * tangent * camera.aspect));
    const position = target.clone().addScaledVector(normal, distance).addScaledVector(up, (top + bottom) / 2);
    const ahead = position.clone().sub(normal);
    return { position, quaternion: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(position, ahead, up)) };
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
  windowCenter = center;
}

// Angles from the seated pose to what each side of the screen looks at.
// Yaw is positive to the right about the world's vertical; pitch is positive
// upwards, relative to the rest pose's own downward tilt.
function updateLookLimits() {
  if (!screen || !cabinetBounds || !windowCenter) return;
  const rest = poseForView(true);
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(rest.quaternion);
  const ahead = new THREE.Vector3(forward.x, 0, forward.z).normalize();
  const right = new THREE.Vector3(-ahead.z, 0, ahead.x);
  const restPitch = Math.asin(forward.y);
  const angles = point => {
    const d = point.clone().sub(rest.position);
    const along = d.dot(ahead), side = d.dot(right);
    return { yaw: Math.atan2(side, along), pitch: Math.atan2(d.y, Math.hypot(along, side)) - restPitch };
  };
  const toWindow = angles(windowCenter);
  const toControls = angles(cabinet.localToWorld(new THREE.Vector3(0.45, 0.96, -0.03)));
  const center = cabinetBounds.getCenter(new THREE.Vector3());
  const toMarquee = angles(new THREE.Vector3(cabinetBounds.max.x - 0.1, cabinetBounds.max.y - 0.15, center.z));
  // The screen's rectangle at rest, in CSS pixels: pointing inside it is reading.
  const viewer = camera.clone();
  applyPose(rest, viewer);
  const corners = [[-0.305, 0.265], [0.305, -0.265]].map(([x, y]) => screen.localToWorld(new THREE.Vector3(x, y, 0)).project(viewer));
  look.limits = {
    rest,
    yawRight: THREE.MathUtils.clamp(toWindow.yaw, 0.35, 0.95),
    pitchRight: THREE.MathUtils.clamp(toWindow.pitch, -0.3, 0.45),
    yawLeft: 0.6,
    pitchDown: THREE.MathUtils.clamp(toControls.pitch * 1.25, -0.6, -0.15),
    pitchUp: THREE.MathUtils.clamp(toMarquee.pitch, 0.15, 0.5),
    rect: {
      left: (corners[0].x + 1) * innerWidth / 2, right: (corners[1].x + 1) * innerWidth / 2,
      top: (1 - corners[0].y) * innerHeight / 2, bottom: (1 - corners[1].y) * innerHeight / 2
    }
  };
  look.zone = look.targetX || look.targetY ? returnZone(look.targetX, look.targetY) : null;
}

// Where the screen will sit on the page once the head has turned to (x, y):
// pointing there turns it back. If the screen is turned out of view, a strip
// along the edge it went past stands in for it, so the way back is always there.
function returnZone(x, y) {
  const viewer = camera.clone();
  applyPose(lookPose(x, y), viewer);
  const points = [[-0.305, 0.265], [0.305, 0.265], [0.305, -0.265], [-0.305, -0.265]].map(([u, v]) => {
    const point = screen.localToWorld(new THREE.Vector3(u, v, 0)).project(viewer);
    return [(point.x + 1) * innerWidth / 2, (1 - point.y) * innerHeight / 2];
  });
  const xs = points.map(point => point[0]), ys = points.map(point => point[1]);
  const width = Math.max(56, innerWidth * 0.12), height = Math.max(56, innerHeight * 0.12);
  const left = THREE.MathUtils.clamp(Math.min(...xs), 0, innerWidth - width);
  const top = THREE.MathUtils.clamp(Math.min(...ys), 0, innerHeight - height);
  const zone = {
    left, top,
    right: THREE.MathUtils.clamp(Math.max(...xs), left + width, innerWidth),
    bottom: THREE.MathUtils.clamp(Math.max(...ys), top + height, innerHeight)
  };
  // Turned sideways, the whole cabinet stands beside the view, marquee to
  // base: anywhere on that column counts as the machine.
  if (x) { zone.top = 0; zone.bottom = innerHeight; }
  return zone;
}

function setLookTarget(x, y) {
  if (!opened || transition || reducedMotion.matches || !look.limits) x = y = 0;
  if (x === look.targetX && y === look.targetY) return;
  if (look.x === look.targetX && look.y === look.targetY) look.last = performance.now();
  look.targetX = x;
  look.targetY = y;
  look.zone = x || y ? returnZone(x, y) : null;
  const around = Math.hypot(x, y) > 0.05;
  if (around !== look.around) {
    look.around = around;
    syncAtmosphereAnimation();
  }
  requestRender();
}

function resetLook() {
  look.x = look.y = look.vx = look.vy = look.targetX = look.targetY = 0;
  look.zone = null;
  if (look.around) {
    look.around = false;
    syncAtmosphereAnimation();
  }
}

// At rest, the head turns once the pointer is well past the screen's edge: a
// third of the way to the window's edge, and at least 24 px where there is
// room. It turns all the way and stays turned until the pointer is back on
// the screen, wherever the turn has put it, so small movements never nudge it.
function lookFromPointer(clientX, clientY) {
  const { rect } = look.limits ?? {};
  // Reaching for the stick or a button never turns the head out from under it.
  if (!rect || stickDrag || overControl) return;
  if (look.targetX || look.targetY) {
    const zone = look.zone;
    if (zone && clientX >= zone.left && clientX <= zone.right && clientY >= zone.top && clientY <= zone.bottom) setLookTarget(0, 0);
    return;
  }
  const past = (value, low, high, size) => {
    // Where there is little room past the screen, most of what there is.
    const reach = margin => Math.min(Math.max(24, margin / 3), margin * 0.6);
    return value < low - reach(low) ? -1 : value > high + reach(size - high) ? 1 : 0;
  };
  const x = past(clientX, rect.left, rect.right, innerWidth);
  const y = -past(clientY, rect.top, rect.bottom, innerHeight);
  if (x || y) setLookTarget(x, y);
}

const neckOffset = new THREE.Vector3(0, 0.07, -0.1);
function lookPose(x = look.x, y = look.y) {
  const { rest, yawRight, pitchRight, yawLeft, pitchDown, pitchUp } = look.limits;
  const yaw = x >= 0 ? x * yawRight : x * yawLeft;
  const pitch = (y >= 0 ? y * pitchUp : -y * pitchDown)
    + Math.max(0, x) * pitchRight * (1 - Math.abs(y));
  const quaternion = new THREE.Quaternion().setFromAxisAngle(worldUp, -yaw)
    .multiply(rest.quaternion)
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitch));
  // Turn about the neck, a little behind and below the eyes, not the eyes themselves.
  const neck = rest.position.clone().sub(neckOffset.clone().applyQuaternion(rest.quaternion));
  return { position: neck.add(neckOffset.clone().applyQuaternion(quaternion)), quaternion };
}

function updateLook(time) {
  const dt = Math.min(0.1, Math.max(0, (time - look.last) / 1000));
  look.last = time;
  // A critically damped spring: the turn eases in and out and never overshoots.
  const omega = 6.5, steps = Math.max(1, Math.ceil(dt / 0.008));
  for (let step = 0; step < steps; step++) {
    const h = dt / steps;
    look.vx += (omega * omega * (look.targetX - look.x) - 2 * omega * look.vx) * h;
    look.vy += (omega * omega * (look.targetY - look.y) - 2 * omega * look.vy) * h;
    look.x += look.vx * h;
    look.y += look.vy * h;
  }
  if (Math.hypot(look.targetX - look.x, look.targetY - look.y) < 0.001 && Math.hypot(look.vx, look.vy) < 0.003) {
    look.x = look.targetX;
    look.y = look.targetY;
    look.vx = look.vy = 0;
    return false;
  }
  return true;
}

function applyPose(pose, target = camera) {
  target.position.copy(pose.position);
  target.quaternion.copy(pose.quaternion);
  target.updateMatrixWorld();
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
  if (!coinSlot) return;
  // The coin slot's own target, at least 44 px square for fingers.
  const corners = coinSlot.corners().map(corner => corner.project(camera));
  const xs = corners.map(point => (point.x * 0.5 + 0.5) * window.innerWidth);
  const ys = corners.map(point => (-point.y * 0.5 + 0.5) * window.innerHeight);
  const width = Math.max(44, Math.max(...xs) - Math.min(...xs)), height = Math.max(44, Math.max(...ys) - Math.min(...ys));
  coinButton.style.left = `${(Math.max(...xs) + Math.min(...xs) - width) / 2}px`;
  coinButton.style.top = `${(Math.max(...ys) + Math.min(...ys) - height) / 2}px`;
  coinButton.style.width = `${width}px`;
  coinButton.style.height = `${height}px`;
  coinButton.hidden = false;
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
  let moving = false;
  if (opened && !transition && look.limits) {
    moving = updateLook(time);
    applyPose(lookPose());
  }
  // The shadow map is normally drawn once, but the stick and buttons cast
  // shadows too: redraw it while they move, and once more as they come to rest.
  const controlsActive = controls?.active;
  if (controls?.update(time)) moving = true;
  if (controlsActive) renderer.shadowMap.needsUpdate = true;
  if (coinSlot?.update(time)) moving = true;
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
  if (transition || moving) requestRender();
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
    updateLookLimits();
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
reducedMotion.addEventListener('change', () => setLookTarget(0, 0));
window.addEventListener('pointermove', event => {
  if (event.pointerType === 'mouse' && opened) lookFromPointer(event.clientX, event.clientY);
});
canvas.addEventListener('webglcontextrestored', () => {
  renderer.shadowMap.needsUpdate = true;
  requestRender();
});
resize();

function createIdleScreen() {
  idleDisplay = document.createElement('canvas');
  idleDisplay.width = 610; idleDisplay.height = 530;
  const texture = new THREE.CanvasTexture(idleDisplay);
  texture.colorSpace = THREE.SRGBColorSpace;
  idleMaterial = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, fog: false });
  drawIdleScreen();
  return idleMaterial;
}

function drawIdleScreen() {
  const context = idleDisplay.getContext('2d');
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
  const [first, second] = credits ? ['PRESS', 'START'] : ['CLICK HERE', 'TO START'];
  context.fillText(first, 305, 258);
  context.fillText(second, 305, 330);
  // The arcade's bottom line: what to do next, and the credit count.
  context.font = 'bold 28px monospace';
  context.textAlign = 'left';
  context.fillStyle = '#7ba28d';
  context.fillText(credits ? 'CLICK TO PLAY' : 'INSERT COIN', 52, 462);
  context.textAlign = 'right';
  context.fillStyle = credits ? '#f2c66d' : '#7ba28d';
  context.fillText(`CREDIT ${String(credits).padStart(2, '0')}`, 558, 462);
  if (idleMaterial) idleMaterial.map.needsUpdate = true;
  requestRender();
}

// The 610 x 530 page sits over the display's four projected corners.
const screenCorners = [[-0.305, 0.265], [0.305, 0.265], [-0.305, -0.265], [0.305, -0.265]].map(([x, y]) => new THREE.Vector3(x, y, 0));
function positionPortfolioScreen() {
  if (fullPhoneDetail) {
    screenSurface.style.width = `${innerWidth}px`;
    screenSurface.style.height = `${innerHeight}px`;
    screenSurface.style.left = '0';
    screenSurface.style.top = '0';
    screenSurface.style.transform = 'none';
    screenSurface.style.opacity = '';
    if (screenSurface.style.visibility === 'hidden') screenSurface.style.visibility = 'visible';
    return;
  }
  screenSurface.style.width = '610px';
  screenSurface.style.height = '530px';
  const transform = surfaceTransform(screen, screenCorners, 610, 530, camera);
  // A corner behind the camera cannot be mapped; the screen is out of view then anyway.
  if (!transform) {
    screenSurface.style.opacity = '0';
    return;
  }
  screenSurface.style.opacity = '';
  screenSurface.style.transform = transform;
  if (screenSurface.style.visibility === 'hidden') {
    screenSurface.style.visibility = 'visible';
    screenSurface.querySelector('iframe').contentDocument.querySelector('[data-section]')?.focus({ preventScroll: true });
  }
}

function createPortfolioScreen() {
  if (opening) return opening;
  // Usually built ahead of the click (preloadPortfolio), hidden and parked;
  // project media are only requested once the visitor opens Projects.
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
    // Built before the game starts, the screen holds still until it does.
    iframe.toggleAttribute('data-parked', !opened);
    iframe.addEventListener('load', () => {
      if (screenSurface !== surface) { resolve(null); return; }
      wireScreenToControls(iframe);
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
        fullPhoneDetail = view === 'detail' && innerWidth <= 480;
        requestRender();
        const from = roomOfView(screenView), to = roomOfView(view);
        screenView = view;
        lightSound.playScreen(view === 'menu' ? 'close' : 'open');
        if (from !== to) {
          lightSound.playWalk(to ? 'enter' : 'leave', to || from);
          lightSound.setRoom(to);
        }
      });
      iframe.contentWindow.addEventListener('resize', () => {
        fullPhoneDetail = iframe.contentDocument.body.dataset.view === 'detail' && innerWidth <= 480;
        requestRender();
      });
      // The CV notebook in the corridor: its cover, and its pages turning.
      iframe.contentWindow.addEventListener('arcade:paper', event => lightSound.playPaper(event.detail.kind));
      screenLoaded = true;
      clearTimeout(slowScreenTimer);
      // Only the slow-loading notice is this screen's to clear; it now often
      // loads before any click, while the line may say something else.
      if (status.dataset.slowScreen) { status.hidden = true; delete status.dataset.slowScreen; }
      requestRender();
      finishOpening = null;
      resolve(iframe);
    }, { once: true });
    surface.appendChild(iframe);
    document.body.appendChild(surface);
  });
  return opening;
}

// The cabinet's controls follow what the visitor does on the screen: moving
// between items, arrow keys or scrolling push the joystick that way; choosing
// something presses the green button, going back the red one.
function wireScreenToControls(iframe) {
  const page = iframe.contentDocument, view = iframe.contentWindow;
  const interactive = 'button, a[href], [role="button"]';
  let current = null, keyedAt = -Infinity;
  const middle = element => {
    const box = element.getBoundingClientRect();
    return [box.left + box.width / 2, box.top + box.height / 2];
  };
  const moveTo = element => {
    if (!element || element === current) return;
    const previous = current;
    current = element;
    // Arrow keys already pushed the stick; focus that follows them should not again.
    if (!previous?.isConnected || performance.now() - keyedAt < 150) return;
    const [x0, y0] = middle(previous), [x1, y1] = middle(element);
    const length = Math.hypot(x1 - x0, y1 - y0);
    if (length > 4) controls?.tilt((x1 - x0) / length, (y0 - y1) / length);
  };
  const choose = element => {
    if (element.matches('.step-button')) controls?.tilt(element.id.includes('previous') ? -1 : 1, 0);
    else controls?.press(element.matches('.back-button') ? 'back' : 'yes');
  };
  // A new view moves focus by itself; that is not the visitor pushing the stick.
  view.addEventListener('arcade:view', () => { current = null; });
  page.addEventListener('pointerover', event => {
    if (event.pointerType === 'mouse') moveTo(event.target.closest?.(interactive));
  });
  page.addEventListener('focusin', event => {
    // Clicking the cabinet's controls takes focus out of the page; steering
    // carries on from here.
    lastScreenFocus = event.target;
    moveTo(event.target.closest?.(interactive));
  });
  // The page covers the screen, so pointing anywhere on it while the head is
  // turned is pointing back at the machine.
  page.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse') return;
    if (look.targetX || look.targetY) setLookTarget(0, 0);
    page.documentElement.classList.remove('is-steering');
  });
  page.addEventListener('keydown', event => {
    const direction = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[event.key];
    // Keys sent by the cabinet's own controls have already moved them.
    if (direction) keyedAt = performance.now();
    if (steering) return;
    page.documentElement.classList.remove('is-steering');
    if (direction) controls?.tilt(...direction, 200);
    else if (event.key === 'Escape') controls?.press('back');
  }, true);
  page.addEventListener('wheel', event => {
    if (Math.abs(event.deltaY) >= Math.abs(event.deltaX)) controls?.tilt(0, -Math.sign(event.deltaY), 160);
    else controls?.tilt(Math.sign(event.deltaX), 0, 160);
  }, { passive: true, capture: true });
  page.addEventListener('pointerdown', event => {
    const element = event.button === 0 && event.target.closest?.(interactive);
    if (element) choose(element);
  }, true);
  // Keyboard activation arrives as a click with no pointer behind it.
  page.addEventListener('click', event => {
    const element = event.detail === 0 && !steering && event.target.closest?.(interactive);
    if (element) choose(element);
  }, true);
}

// ---------- Playing the screen with the cabinet's controls ----------
// Drag the joystick's ball to push it; each push moves once on the screen,
// repeating while it is held over. On a touch screen, tapping the side of the
// ball pushes that way. The green button chooses, the red one goes back. They
// reach the screen as its own arrow, Enter and Escape keys, so each view
// responds as it does to the keyboard; where a view has no use for an arrow,
// focus moves to the nearest control that way, or the page scrolls.
let steering = false, stickDrag = null, overControl = null, lastScreenFocus = null;
const STICK_THROW = 38, PUSH_AT = 0.6, CENTRE_AT = 0.35, REPEAT_FIRST = 500, REPEAT_NEXT = 170;
const KEY_OF = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
const TILT_OF = { up: [0, 1], down: [0, -1], left: [-1, 0], right: [1, 0] };

function screenFrame() {
  const frame = screenSurface?.querySelector('iframe');
  return opened && screenLoaded && !transition && frame?.contentDocument ? frame : null;
}

const focusable = 'button:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])';
function isShown(element) {
  return element.getClientRects().length > 0 && !element.closest('[hidden], [aria-hidden="true"], [inert]')
    && element.ownerDocument.defaultView.getComputedStyle(element).visibility !== 'hidden';
}

// The nearest control in `direction`, preferring ones straight that way.
function nearestThatWay(page, from, direction) {
  const [dx, dy] = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[direction];
  const centre = element => { const box = element.getBoundingClientRect(); return [box.left + box.width / 2, box.top + box.height / 2]; };
  const [x0, y0] = from ? centre(from) : [0, 0];
  let best = null, bestScore = Infinity;
  for (const element of page.querySelectorAll(focusable)) {
    if (element === from || !isShown(element)) continue;
    const [x, y] = centre(element);
    const along = (x - x0) * dx + (y - y0) * dy, across = Math.abs((x - x0) * dy - (y - y0) * dx);
    if (from && along <= 4) continue;
    const score = along + across * 2.5;
    if (score < bestScore) { best = element; bestScore = score; }
  }
  return best;
}

function scrollThatWay(element, direction) {
  if (direction !== 'up' && direction !== 'down') return false;
  for (let node = element; node && node.nodeType === 1; node = node.parentElement) {
    const style = node.ownerDocument.defaultView.getComputedStyle(node);
    if (!/(auto|scroll)/.test(style.overflowY) || node.scrollHeight <= node.clientHeight + 1) continue;
    const before = node.scrollTop;
    node.scrollTop += direction === 'down' ? 60 : -60;
    if (node.scrollTop !== before) return true;
  }
  return false;
}

function sendToScreen(action) {
  const frame = screenFrame();
  if (!frame) return;
  const page = frame.contentDocument, view = frame.contentWindow;
  page.documentElement.classList.add('is-steering');
  // Start from what the visitor sees chosen: on the menu the highlighted
  // tape (the mouse may have highlighted another than the focused one),
  // otherwise the focused control, or else the first one in the view.
  // Focusing it inside the page also focuses the frame; focusing the frame
  // element itself would drop the page's focus back to its body.
  const focused = page.activeElement !== page.body ? page.activeElement : lastScreenFocus;
  const active = focused?.isConnected && focused.ownerDocument === page && isShown(focused) ? focused : null;
  const highlighted = page.querySelector('.terminal-key.is-selected');
  let target = highlighted && isShown(highlighted) && (!active || active.matches('.terminal-key')) ? highlighted : active;
  target ??= nearestThatWay(page, null, 'down');
  if (target && page.activeElement !== target) target.focus({ preventScroll: true });
  const key = action === 'yes' ? 'Enter' : action === 'back' ? 'Escape' : KEY_OF[action];
  steering = true;
  view.arcadeSteering = true;
  try {
    const event = new view.KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true });
    const handled = !(target ?? page.body).dispatchEvent(event);
    if (handled) return;
    if (action === 'yes') {
      if (!target) return;
      // A link to another site opens from this page, which has the click's
      // permission to open a tab.
      const link = target.closest('a[href]');
      if (link && (link.target === '_blank' || link.protocol === 'mailto:')) window.open(link.href, '_blank', 'noopener,noreferrer');
      else if (target.matches('button, a[href], [role="button"]')) target.click();
    } else if (action !== 'back') {
      if (scrollThatWay(target, action)) return;
      nearestThatWay(page, target, action)?.focus({ preventScroll: false });
    }
  } finally {
    steering = false;
    view.arcadeSteering = false;
  }
}

function pushStick(direction) {
  sendToScreen(direction);
  if (stickDrag) stickDrag.repeatAt = performance.now() + (stickDrag.repeats++ ? REPEAT_NEXT : REPEAT_FIRST);
}

function setControlCursor(value) {
  if (canvas.style.cursor !== value) canvas.style.cursor = value;
}

canvas.addEventListener('pointerdown', event => {
  if (event.button !== 0 || !controls) return;
  const target = screenFrame() && controls.hit(event.clientX, event.clientY, camera);
  if (!target) return;
  event.preventDefault();
  if (target.name === 'stick') {
    stickDrag = { id: event.pointerId, x0: event.clientX, y0: event.clientY, ball: target, direction: null, moved: false, repeats: 0, repeatAt: Infinity, timer: 0 };
    canvas.setPointerCapture(event.pointerId);
    setControlCursor('grabbing');
    stickDrag.timer = setInterval(() => {
      if (stickDrag?.direction && performance.now() >= stickDrag.repeatAt) pushStick(stickDrag.direction);
    }, 40);
  } else {
    controls.press(target.name);
    sendToScreen(target.name);
  }
});
canvas.addEventListener('pointermove', event => {
  if (stickDrag && event.pointerId === stickDrag.id) {
    const dx = event.clientX - stickDrag.x0, dy = event.clientY - stickDrag.y0;
    const amount = Math.min(1, Math.hypot(dx, dy) / STICK_THROW);
    if (Math.hypot(dx, dy) > 6) stickDrag.moved = true;
    const tilt = Math.hypot(dx, dy) ? [dx / Math.hypot(dx, dy) * amount, -dy / Math.hypot(dx, dy) * amount] : [0, 0];
    controls.hold(...tilt);
    // Pushed far enough one way, it moves once; it has to come back
    // towards the middle (or swing round) before it moves again.
    const direction = amount < PUSH_AT ? null : Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
    if (direction && direction !== stickDrag.direction) {
      stickDrag.direction = direction;
      stickDrag.repeats = 0;
      pushStick(direction);
    } else if (amount < CENTRE_AT) stickDrag.direction = null;
    return;
  }
  if (event.pointerType !== 'mouse') return;
  const frame = screenFrame();
  const hit = frame && controls?.hit(event.clientX, event.clientY, camera)?.name;
  // Anywhere around the panel counts, so the head holds still on the way to a button.
  overControl = hit || (frame && controls?.near(event.clientX, event.clientY, camera) ? 'panel' : null);
  setControlCursor(hit === 'stick' ? 'grab' : hit ? 'pointer' : '');
});
function endStickDrag(event) {
  if (!stickDrag || event.pointerId !== stickDrag.id) return;
  const drag = stickDrag;
  stickDrag = null;
  clearInterval(drag.timer);
  setControlCursor(overControl === 'stick' ? 'grab' : '');
  // A tap on the side of the ball pushes it that way.
  if (event.type === 'pointerup' && !drag.moved && !drag.repeats) {
    const ox = event.clientX - drag.ball.x, oy = event.clientY - drag.ball.y;
    if (Math.hypot(ox, oy) > drag.ball.r * 0.3) {
      const direction = Math.abs(ox) > Math.abs(oy) ? (ox > 0 ? 'right' : 'left') : (oy > 0 ? 'down' : 'up');
      controls.tilt(...TILT_OF[direction], 170);
      sendToScreen(direction);
      return;
    }
  }
  controls.release();
}
canvas.addEventListener('pointerup', endStickDrag);
canvas.addEventListener('pointercancel', endStickDrag);
canvas.addEventListener('pointerleave', () => { if (!stickDrag) { overControl = null; setControlCursor(''); } });

// Put a coin in the slot. With `start`, the game starts once it lands.
function insertCoin(start = false) {
  if (!coinSlot || opened || transition) return;
  if (start) startOnLanding = true;
  // A few coins can be in the air at once; a held key should not fire a stream.
  if (coinsInFlight >= 3) return;
  const instant = reducedMotion.matches;
  coinsInFlight++;
  lightSound.playCoin(instant ? 0 : COIN_DURATION);
  coinSlot.insert(() => {
    coinsInFlight--;
    credits = Math.min(9, credits + 1);
    drawIdleScreen();
    if (startOnLanding && !coinsInFlight && !opened) {
      // A beat to see the credit register before the camera moves in.
      clearTimeout(startTimer);
      startTimer = setTimeout(() => {
        startOnLanding = false;
        openPortfolio(pendingDestination);
      }, instant ? 0 : 320);
    }
  }, instant);
}

// Clicking the cabinet: start on a credit, or drop a coin in first.
function startGame(destination = null) {
  if (!cabinet || opened || startOnLanding) return;
  pendingDestination = destination;
  if (credits > 0 && !coinsInFlight) { openPortfolio(destination); return; }
  // The screen loads while the coin drops, so the coin costs no waiting.
  void createPortfolioScreen();
  if (coinsInFlight) startOnLanding = true;
  else insertCoin(true);
}

function showCredits(iframe, count) {
  const label = iframe?.contentDocument?.querySelector('.credit')?.lastChild;
  if (label?.nodeType === Node.TEXT_NODE) label.textContent = `${count} CREDIT${count === 1 ? '' : 'S'}`;
}

async function openPortfolio(destination = null) {
  if (!cabinet || opened) return;
  const destinationToOpen = destination ?? pendingDestination;
  pendingDestination = null;
  opened = true;
  // The status bar shows the credits there were when the game started.
  const playing = Math.max(1, credits);
  credits = Math.max(0, credits - 1);
  drawIdleScreen();
  coinButton.hidden = true;
  coinSlot?.hover(false);
  resetLook();
  controls?.press('yes');
  syncSpotlightFlicker();
  syncAtmosphereAnimation();
  void syncLightAudio();
  enterButton.hidden = true;
  moveToView(true, 1000);
  // On a slow connection, say so rather than leaving the idle screen up.
  clearTimeout(slowScreenTimer);
  slowScreenTimer = setTimeout(() => {
    if (!opened || screenLoaded) return;
    status.textContent = 'Loading the portfolio…';
    status.dataset.slowScreen = 'true';
    status.hidden = false;
  }, 2500);
  const ready = createPortfolioScreen();
  resumeScreen();
  const iframe = await ready;
  if (opened) {
    showCredits(iframe, playing);
    if (destinationToOpen) {
      try {
        const event = new iframe.contentWindow.CustomEvent('arcade:open-section', { detail: { section: destinationToOpen } });
        iframe.contentWindow?.dispatchEvent(event);
      } catch {}
    }
  }
}

// Let a screen that was loaded ahead of time start moving.
function resumeScreen() {
  const frame = screenSurface?.querySelector('iframe');
  if (!frame?.hasAttribute('data-parked')) return;
  frame.removeAttribute('data-parked');
  // Not loaded yet, it starts by itself once it is.
  try { frame.contentWindow?.dispatchEvent(new Event('arcade:resume')); } catch { /* not ready */ }
}

function roomOfView(view) {
  return { projects: 'monitors', detail: 'monitors', experience: 'records', contact: 'reception' }[view] || null;
}

function closePortfolio() {
  lightSound.setRoom(null);
  if (!opened) return;
  controls?.press('back');
  opened = false;
  resetLook();
  syncSpotlightFlicker();
  syncAtmosphereAnimation();
  void syncLightAudio();
  exitButton.hidden = true;
  clearTimeout(slowScreenTimer);
  if (status.dataset.slowScreen) { status.hidden = true; delete status.dataset.slowScreen; }
  // Cancel the screen's GIF and video downloads before removing it. Removing
  // the frame alone could leave them occupying the connection, and the next
  // visit's screen then waited seconds behind megabytes of preview.
  const screenFrame = screenSurface?.querySelector('iframe');
  try {
    screenFrame?.contentWindow?.stopPreviews?.();
    screenFrame?.contentWindow?.stop();
  } catch (error) {
    console.warn('Could not stop the portfolio screen downloads:', error);
  }
  screenSurface?.remove();
  screenSurface = null;
  finishOpening?.(null);
  finishOpening = null;
  opening = null;
  screenLoaded = false;
  moveToView(false, 800);
  // Have a fresh screen waiting for the next game, once the zoom out is over.
  setTimeout(schedulePortfolioPreload, 1000);
}
// Build the portfolio screen in the background once the scene is idle, or as
// soon as someone points at or focuses the cabinet, so starting a game only
// has to show it. It loads hidden and parked: its page, scripts and font
// arrive and its corridor draws one still frame, then nothing runs until the
// game starts. A finished game's screen is discarded (closePortfolio) and the
// next one is built the same way.
function preloadPortfolio() {
  if (opened || !cabinet) return;
  void createPortfolioScreen();
}
function schedulePortfolioPreload() {
  // Respect data-saver: then only an actual hover or focus triggers it.
  if (navigator.connection?.saveData) return;
  if ('requestIdleCallback' in window) requestIdleCallback(preloadPortfolio, { timeout: 4000 });
  else setTimeout(preloadPortfolio, 1500);
}
enterButton.addEventListener('pointerenter', preloadPortfolio);
enterButton.addEventListener('focus', preloadPortfolio);
enterButton.addEventListener('click', () => startGame());
entranceEnter.addEventListener('click', () => startGame());
entranceProjects.addEventListener('click', () => startGame('projects'));
coinButton.addEventListener('click', () => insertCoin());
coinButton.addEventListener('pointerenter', () => coinSlot?.hover(true));
coinButton.addEventListener('pointerleave', () => coinSlot?.hover(false));
coinButton.addEventListener('focus', () => coinSlot?.hover(true));
coinButton.addEventListener('blur', () => coinSlot?.hover(false));
exitButton.addEventListener('click', closePortfolio);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && opened) closePortfolio();
  // C drops a coin, as on an arcade's coin button.
  else if (event.key?.toLowerCase() === 'c' && !opened && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) insertCoin();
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
  createIdleScreen();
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
  controls = new CabinetControls(cabinet, requestRender);
  syncAtmosphereAnimation();
  void createNeonMarquee(cabinet).then(marquee => {
    neonMarquee = marquee;
    requestRender();
  }).catch(error => console.warn('Could not load the neon marquee:', error));
  applyPose(poseForView(false));
  placeNightWindow();
  updateLookLimits();
  canvas.setAttribute('aria-label', "An illuminated arcade cabinet with an amber EFFAN'S PORTFOLIO neon sign, a CLICK HERE TO START prompt and a lit coin slot");
  entrancePanel.hidden = false;
  updateSoundButton();
  soundButton.hidden = false;
  requestRender();
  schedulePortfolioPreload();
}, undefined, error => {
  showPortfolioFallback('The arcade could not load.');
  console.error('Could not load the arcade cabinet:', error);
});
