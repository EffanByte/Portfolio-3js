import * as THREE from 'three';

// A lit coin slot on the cabinet's coin door that blinks INSERT COIN and now
// and then stutters. Timers only run while the entry view is live.
export class CoinSlotLight {
  constructor(parent, position, requestRender) {
    this.requestRender = requestRender;
    this.timer = null;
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

    parent.add(this.group);
    this.set(1);
  }

  set(level) {
    const on = level > 0.5;
    this.slotMaterial.color.setRGB(on ? 2.2 : 0.16, on ? 0.18 : 0.012, on ? 0.08 : 0.01);
    this.labelMaterial.opacity = on ? 0.85 : 0.12;
    this.haloMaterial.opacity = level * 0.6;
    this.light.intensity = level * 0.035;
    this.requestRender();
  }

  sync(active) {
    clearTimeout(this.timer);
    this.timer = null;
    this.set(1);
    if (active) this.timer = setTimeout(() => this.blink(true), 700);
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
