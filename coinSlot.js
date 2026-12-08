import * as THREE from 'three';

// A lit coin slot on the cabinet's coin door that blinks INSERT COIN and now
// and then stutters. Timers only run while the entry view is live. A coin can
// be pushed into it: the coin is drawn, not loaded, and the part already
// inside the slot is clipped away.
const COIN_RADIUS = 0.0195;
const SLOT_FACE = 0.0041;
// Seconds: the throw towards the slot, then the push through it.
const COIN_FLIGHT = 0.42;
const COIN_PUSH = 0.32;
// Slightly turned while it goes in, so some of its face still shows.
const PUSH_YAW = 0.45;
export const COIN_DURATION = COIN_FLIGHT + COIN_PUSH;
const ease = t => t * t * (3 - 2 * t);

export class CoinSlotLight {
  constructor(parent, position, requestRender) {
    this.requestRender = requestRender;
    this.timer = null;
    this.active = false;
    this.hovered = false;
    this.flashUntil = 0;
    this.level = 1;
    this.coins = [];
    this.group = new THREE.Group();
    this.group.name = 'Coin slot light';
    this.group.position.copy(position);
    // The cabinet's front faces +x.
    this.group.rotation.y = Math.PI / 2;

    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.085, 0.008),
      new THREE.MeshStandardMaterial({ color: 0x1a1918, metalness: 0.7, roughness: 0.45 })
    );
    plate.castShadow = false;
    this.group.add(plate);

    this.slotMaterial = new THREE.MeshBasicMaterial({ color: 0xff2414, toneMapped: false });
    const slot = new THREE.Mesh(new THREE.PlaneGeometry(0.008, 0.046), this.slotMaterial);
    slot.position.z = 0.0042;
    this.group.add(slot);

    this.labelMaterial = new THREE.MeshBasicMaterial({ color: 0xff2414, toneMapped: false, transparent: true });
    const label = new THREE.Mesh(new THREE.PlaneGeometry(0.03, 0.006), this.labelMaterial);
    label.position.set(0, -0.033, 0.0042);
    this.group.add(label);

    const halo = document.createElement('canvas');
    halo.width = halo.height = 64;
    const context = halo.getContext('2d');
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(255, 60, 30, 0.9)');
    gradient.addColorStop(0.25, 'rgba(255, 30, 15, 0.35)');
    gradient.addColorStop(1, 'rgba(255, 0, 0, 0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 64, 64);
    const haloTexture = new THREE.CanvasTexture(halo);
    haloTexture.colorSpace = THREE.SRGBColorSpace;
    this.haloMaterial = new THREE.MeshBasicMaterial({
      map: haloTexture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
    });
    const haloMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.15), this.haloMaterial);
    haloMesh.position.z = 0.006;
    haloMesh.renderOrder = 2;
    this.group.add(haloMesh);

    // Just enough to tint the recessed coin door, not the whole panel.
    this.light = new THREE.PointLight(0xff2a18, 0, 0.3, 2);
    this.light.position.z = 0.035;
    this.group.add(this.light);

    // A gold token, standing on edge so it fits the vertical slot. The room
    // has no reflections for metal to pick up, so it glows a little from
    // within to read as bright gold in the dark; a darker rim outlines it.
    this.coinGeometry = new THREE.CylinderGeometry(COIN_RADIUS, COIN_RADIUS, 0.0024, 32).rotateZ(Math.PI / 2);
    this.clip = new THREE.Plane();
    this.coinFace = new THREE.MeshStandardMaterial({
      color: 0xffd23a, metalness: 0.3, roughness: 0.22,
      emissive: 0xe0a012, emissiveIntensity: 0.6, clippingPlanes: [this.clip]
    });
    const coinRim = new THREE.MeshStandardMaterial({
      color: 0xb07818, metalness: 0.4, roughness: 0.35,
      emissive: 0x6a4208, emissiveIntensity: 0.5, clippingPlanes: [this.clip]
    });
    // CylinderGeometry's groups are its side, then its two faces.
    this.coinMaterials = [coinRim, this.coinFace, this.coinFace];
    // A soft gold glow that travels with the coin.
    const sheen = document.createElement('canvas');
    sheen.width = sheen.height = 64;
    const sheenContext = sheen.getContext('2d');
    const sheenGradient = sheenContext.createRadialGradient(32, 32, 0, 32, 32, 32);
    sheenGradient.addColorStop(0, 'rgba(255, 220, 110, 0.9)');
    sheenGradient.addColorStop(0.3, 'rgba(255, 180, 40, 0.35)');
    sheenGradient.addColorStop(1, 'rgba(255, 150, 0, 0)');
    sheenContext.fillStyle = sheenGradient;
    sheenContext.fillRect(0, 0, 64, 64);
    const sheenTexture = new THREE.CanvasTexture(sheen);
    sheenTexture.colorSpace = THREE.SRGBColorSpace;
    this.sheenMaterial = new THREE.SpriteMaterial({
      map: sheenTexture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
    });

    parent.add(this.group);
    this.set(1);
  }

  set(level) {
    this.level = level;
    const now = performance.now();
    if (now < this.flashUntil) {
      // A coin just registered: the slot burns amber for a moment.
      this.slotMaterial.color.setRGB(3, 1.3, 0.35);
      this.labelMaterial.opacity = 1;
      this.haloMaterial.opacity = 1;
      this.light.intensity = 0.09;
    } else {
      const on = level > 0.5;
      const lift = this.hovered ? 1.35 : 1;
      this.slotMaterial.color.setRGB((on ? 2.2 : 0.16) * lift, on ? 0.18 : 0.012, on ? 0.08 : 0.01);
      this.labelMaterial.opacity = on ? 0.85 : 0.12;
      this.haloMaterial.opacity = Math.min(1, (level * 0.6 + (this.hovered ? 0.25 : 0)));
      this.light.intensity = (level + (this.hovered ? 0.5 : 0)) * 0.035;
    }
    this.requestRender();
  }

  sync(active) {
    this.active = active;
    clearTimeout(this.timer);
    this.timer = null;
    this.set(1);
    if (active) this.timer = setTimeout(() => this.blink(true), 700);
  }

  // Pointing at the slot lights it a little brighter.
  hover(on) {
    if (this.hovered === on) return;
    this.hovered = on;
    this.set(this.level);
  }

  flash() {
    this.flashUntil = performance.now() + 320;
    clearTimeout(this.timer);
    this.set(1);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.set(1);
      if (this.active) this.timer = setTimeout(() => this.blink(true), 500);
    }, 330);
  }

  // The slot plate's corners in world space, for placing its click target.
  corners() {
    this.group.updateWorldMatrix(true, false);
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) =>
      this.group.localToWorld(new THREE.Vector3(x * 0.025, y * 0.0425, 0.004)));
  }

  // Throw a coin into the slot; `onLand` runs as it drops inside. With
  // `instant` it lands at once.
  insert(onLand, instant = false) {
    if (instant) {
      this.flash();
      onLand();
      return;
    }
    const mesh = new THREE.Mesh(this.coinGeometry, this.coinMaterials);
    mesh.castShadow = false;
    const sheen = new THREE.Sprite(this.sheenMaterial);
    sheen.scale.setScalar(COIN_RADIUS * 4.5);
    sheen.renderOrder = 3;
    this.group.add(mesh, sheen);
    // Thrown in from up and to the right (local +x), so it crosses the view
    // rather than coming straight at it; each throw starts a little differently.
    const from = new THREE.Vector3(0.09 + Math.random() * 0.03, 0.1 + Math.random() * 0.03, 0.11);
    this.coins.push({ mesh, sheen, from, start: performance.now(), spin: 1.4 + Math.random() * 0.5, onLand });
    this.requestRender();
  }

  // Move any coins in flight; returns true while one is still moving.
  update(now) {
    if (!this.coins.length) return false;
    this.group.updateWorldMatrix(true, false);
    const normal = new THREE.Vector3(0, 0, 1).transformDirection(this.group.matrixWorld);
    this.clip.setFromNormalAndCoplanarPoint(normal, this.group.localToWorld(new THREE.Vector3(0, 0, SLOT_FACE)));
    const reach = COIN_RADIUS * Math.cos(PUSH_YAW) + 0.0015;
    const mouth = SLOT_FACE + reach;
    this.coins = this.coins.filter(coin => {
      const t = (now - coin.start) / 1000;
      const { mesh, sheen, from } = coin;
      if (t < COIN_FLIGHT) {
        // Thrown face-on, it turns nearly edge-on to line up with the slot,
        // catching the light once on the way.
        const p = t / COIN_FLIGHT, e = 1 - (1 - p) ** 3;
        mesh.position.set(from.x * (1 - e), from.y * (1 - e) + Math.sin(Math.PI * e) * 0.03, from.z + (mouth - from.z) * e);
        mesh.rotation.set(Math.sin(p * 9) * 0.25 * (1 - p), PUSH_YAW + (coin.spin - PUSH_YAW) * (1 - ease(p)), 0, 'YXZ');
        const glint = Math.exp(-(((p - 0.5) / 0.14) ** 2));
        this.coinFace.emissiveIntensity = 0.6 + glint * 0.9;
        this.sheenMaterial.opacity = 0.75 + glint * 0.25;
        sheen.position.copy(mesh.position);
      } else {
        const p = Math.min(1, (t - COIN_FLIGHT) / COIN_PUSH);
        mesh.position.set(0, 0, mouth - (reach * 2 + 0.002) * p * p);
        mesh.rotation.set(0, PUSH_YAW, 0, 'YXZ');
        sheen.position.copy(mesh.position);
        this.coinFace.emissiveIntensity = 0.6;
        // The glow sinks into the slot with the coin.
        this.sheenMaterial.opacity = 0.75 * (1 - p);
        if (p === 1) {
          this.group.remove(mesh, sheen);
          this.flash();
          coin.onLand();
          return false;
        }
      }
      return true;
    });
    return true;
  }

  blink(on) {
    let delay;
    if (on) {
      this.set(0);
      delay = 450;
    } else if (Math.random() < 0.15) {
      // A dying contact: a few weak sputters before it catches.
      const sputters = [0.4, 0, 0.7, 0, 1];
      let step = 0;
      const sputter = () => {
        this.set(sputters[step++]);
        if (step < sputters.length) this.timer = setTimeout(sputter, 40 + Math.random() * 60);
        else this.timer = setTimeout(() => this.blink(true), 650);
      };
      sputter();
      return;
    } else {
      this.set(1);
      delay = 650;
    }
    this.timer = setTimeout(() => this.blink(!on), delay);
  }
}
