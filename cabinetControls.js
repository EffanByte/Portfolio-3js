import * as THREE from 'three';

// The cabinet model is a single merged mesh. At load time the joystick (stick
// and ball) and the caps of two buttons are cut out of it into their own
// meshes so they can move. They share the cabinet's vertex buffers; only the
// triangle lists are split. Positions are in the model's own coordinates,
// where the cabinet faces +x and the player's right is -z.
const PANEL_NORMAL = new THREE.Vector3(0.182, 0.983, 0).normalize();
const STICK_PIVOT = new THREE.Vector3(0.4255, 0.97, 0);
const STICK_RADIUS = 0.026;
const MAX_TILT = THREE.MathUtils.degToRad(20);
// Height along the panel normal: the washer's top is about 1.032 here.
const WELL_HEIGHT = 1.0302;
// The right-hand pair of the back row: green confirms, red goes back.
// Caps stand above the bezel ring, which tops out 1.0296 m along the panel normal.
const BUTTONS = {
  yes: new THREE.Vector3(0.389, 0.9725, -0.331),
  back: new THREE.Vector3(0.389, 0.9725, -0.255)
};
const BUTTON_RADIUS = 0.032;
const CAP_ABOVE = 1.031;
const BUTTON_TRAVEL = 0.0035;

function splitTriangles(mesh, tests) {
  const geometry = mesh.geometry;
  const index = geometry.index.array;
  const position = geometry.attributes.position;
  const keep = [], parts = tests.map(() => []);
  const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < index.length; i += 3) {
    corners.forEach((corner, k) => corner.fromBufferAttribute(position, index[i + k]));
    const part = tests.findIndex(test => corners.every(test));
    (part < 0 ? keep : parts[part]).push(index[i], index[i + 1], index[i + 2]);
  }
  geometry.setIndex(keep);
  return parts.map(indices => {
    const part = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes)) part.setAttribute(name, attribute);
    part.setIndex(indices);
    part.boundingSphere = geometry.boundingSphere;
    part.boundingBox = geometry.boundingBox;
    return part;
  });
}

const inStick = point => point.y > STICK_PIVOT.y - 0.0005
  && Math.hypot(point.x - STICK_PIVOT.x, point.z - STICK_PIVOT.z) < STICK_RADIUS;
const inCap = center => {
  const offset = new THREE.Vector3();
  return point => {
    if (point.dot(PANEL_NORMAL) < CAP_ABOVE) return false;
    offset.subVectors(point, center);
    return offset.addScaledVector(PANEL_NORMAL, -offset.dot(PANEL_NORMAL)).length() < BUTTON_RADIUS;
  };
};

export class CabinetControls {
  constructor(cabinet, requestRender) {
    this.requestRender = requestRender;
    let body = null;
    cabinet.traverse(object => { if (!body && object.isMesh) body = object; });
    const [stickGeometry, yesGeometry, backGeometry] = splitTriangles(body, [
      inStick, inCap(BUTTONS.yes), inCap(BUTTONS.back)
    ]);

    // The stick turns about its foot on the panel.
    this.stick = new THREE.Group();
    this.stick.position.copy(STICK_PIVOT);
    const stickMesh = new THREE.Mesh(stickGeometry, body.material);
    stickMesh.position.copy(STICK_PIVOT).negate();
    this.stick.add(stickMesh);
    body.add(this.stick);
    // The dust washer's hole would show the yellow panel as the stick leans;
    // a dark disc just under the washer keeps it black.
    const well = new THREE.Mesh(
      new THREE.CircleGeometry(0.013, 20),
      new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.8 })
    );
    well.position.copy(PANEL_NORMAL).multiplyScalar(WELL_HEIGHT);
    well.position.add(STICK_PIVOT.clone().projectOnPlane(PANEL_NORMAL));
    well.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), PANEL_NORMAL);
    body.add(well);

    // Each cap gets its own material so a press can light it from within.
    this.buttons = {};
    for (const [name, geometry] of [['yes', yesGeometry], ['back', backGeometry]]) {
      const material = body.material.clone();
      material.emissive = new THREE.Color(0xffffff);
      material.emissiveMap = body.material.map;
      material.emissiveIntensity = 0;
      const mesh = new THREE.Mesh(geometry, material);
      body.add(mesh);
      this.buttons[name] = { mesh, material, depth: 0, glow: 0, pressedUntil: 0 };
    }
    for (const mesh of [stickMesh, ...Object.values(this.buttons).map(button => button.mesh)]) {
      mesh.castShadow = mesh.receiveShadow = true;
    }

    this.tiltTarget = new THREE.Vector2();
    this.tiltPosition = new THREE.Vector2();
    this.tiltVelocity = new THREE.Vector2();
    this.holdUntil = 0;
    this.last = 0;
    this.active = false;
  }

  // Push the stick: x to the player's right, y away from them (up on screen),
  // each between -1 and 1. It springs back once `hold` milliseconds pass.
  tilt(x, y, hold = 170) {
    this.tiltTarget.set(x, y).clampLength(0, 1);
    this.holdUntil = performance.now() + hold;
    this.wake();
  }

  press(name) {
    const button = this.buttons[name];
    if (!button) return;
    button.pressedUntil = performance.now() + 110;
    button.glow = 1;
    this.wake();
  }

  wake() {
    if (!this.active) this.last = performance.now();
    this.active = true;
    this.requestRender();
  }

  // Advance the springs; returns true while anything is still moving.
  update(now) {
    if (!this.active) return false;
    // Long frames on slow devices are split into short steps so the spring
    // stays stable and the motion keeps to real time.
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    let moving = false;

    // A slightly underdamped spring, so the stick wobbles once as it recentres.
    const target = now < this.holdUntil ? this.tiltTarget : new THREE.Vector2();
    const stiffness = 420, damping = 18;
    const steps = Math.max(1, Math.ceil(dt / 0.008));
    for (let step = 0; step < steps; step++) {
      const h = dt / steps;
      this.tiltVelocity.x += (stiffness * (target.x - this.tiltPosition.x) - damping * this.tiltVelocity.x) * h;
      this.tiltVelocity.y += (stiffness * (target.y - this.tiltPosition.y) - damping * this.tiltVelocity.y) * h;
      this.tiltPosition.addScaledVector(this.tiltVelocity, h);
    }
    if (now < this.holdUntil || this.tiltPosition.length() > 0.002 || this.tiltVelocity.length() > 0.02) moving = true;
    else { this.tiltPosition.set(0, 0); this.tiltVelocity.set(0, 0); }
    // Rotating about x moves the ball sideways (+z is the player's left);
    // rotating about z moves it towards or away from the player.
    this.stick.rotation.set(-this.tiltPosition.x * MAX_TILT, 0, this.tiltPosition.y * MAX_TILT);

    for (const button of Object.values(this.buttons)) {
      const down = now < button.pressedUntil ? BUTTON_TRAVEL : 0;
      button.depth += (down - button.depth) * (1 - Math.exp(-dt * (down ? 70 : 28)));
      button.glow *= Math.exp(-dt * 4.5);
      if (Math.abs(down - button.depth) < 0.00005 && button.glow < 0.01) {
        button.depth = down;
        button.glow = 0;
      } else moving = true;
      if (now < button.pressedUntil) moving = true;
      button.mesh.position.copy(PANEL_NORMAL).multiplyScalar(-button.depth);
      button.material.emissiveIntensity = button.glow * 1.6;
    }
    this.active = moving;
    return moving;
  }
}
