import * as THREE from 'three';

// Feathered procedural layers approximate thin mist without a full-screen pass.
// Their tint follows the existing direct lights; they add no ambient light.
export class SceneFog {
  constructor(scene, spotlight, keyLight, rimLight, referenceIntensity) {
    this.spotlight = spotlight;
    this.keyLight = keyLight;
    this.rimLight = rimLight;
    this.referenceIntensity = referenceIntensity;
    this.rimColor = new THREE.Color();
    this.group = new THREE.Group();
    this.group.name = 'Scene atmosphere';
    this.uniforms = {
      time: { value: 0 },
      visibility: { value: 1 },
      lightLevel: { value: 1 },
      lightPosition: { value: spotlight.position },
      lightDirection: { value: new THREE.Vector3() },
      lightColor: { value: spotlight.color },
      coneOuter: { value: Math.cos(spotlight.angle) },
      coneInner: { value: Math.cos(spotlight.angle * (1 - spotlight.penumbra)) },
      fillColor: { value: new THREE.Color() }
    };
    const vertexShader = `
      varying vec2 vUv;
      varying vec3 vWorldPosition;
      void main() {
        vUv = uv;
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPosition.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `;
    const fragmentShader = `
      uniform float time;
      uniform float visibility;
      uniform float lightLevel;
      uniform vec3 lightPosition;
      uniform vec3 lightDirection;
      uniform vec3 lightColor;
      uniform vec3 fillColor;
      uniform float coneOuter;
      uniform float coneInner;
      uniform float opacity;
      uniform float seed;
      uniform float airborne;
      varying vec2 vUv;
      varying vec3 vWorldPosition;

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 345.45));
        p += dot(p, p + 34.345);
        return fract(p.x * p.y);
      }
      float noise(vec2 p) {
        vec2 cell = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(cell), hash(cell + vec2(1.0, 0.0)), f.x),
          mix(hash(cell + vec2(0.0, 1.0)), hash(cell + vec2(1.0, 1.0)), f.x), f.y);
      }
      float wisps(vec2 p) {
        return noise(p) * 0.55 + noise(p * 2.03 + 5.7) * 0.28
          + noise(p * 4.11 - 3.1) * 0.17;
      }
      void main() {
        vec2 q = (vUv - 0.5) * 2.0;
        float edge = pow(max(0.0, 1.0 - dot(q, q)), 1.6);
        float ground = smoothstep(0.005, 0.06, vWorldPosition.y)
          * (1.0 - smoothstep(0.38, 1.1, vWorldPosition.y));
        float air = smoothstep(0.02, 0.35, vWorldPosition.y)
          * (1.0 - smoothstep(1.8, 2.85, vWorldPosition.y));
        float heightFade = mix(ground, air, airborne);
        if (edge < 0.002 || heightFade < 0.002) discard;
        vec2 drift = vec2(time * 0.04, time * 0.012);
        vec2 p = vec2(vUv.x * 3.8, vUv.y * 2.1) + vec2(seed, seed * 0.7);
        float density = smoothstep(0.2, 0.78, wisps(p - drift));
        density *= 0.72 + noise(p * vec2(3.2, 1.5) + drift) * 0.28;
        vec3 fromLight = vWorldPosition - lightPosition;
        float distanceSquared = dot(fromLight, fromLight);
        float cone = smoothstep(coneOuter, coneInner,
          dot(normalize(fromLight), lightDirection));
        float illumination = cone * lightLevel / (1.0 + distanceSquared * 0.15);
        vec3 tint = fillColor + lightColor * illumination * 0.75;
        float alpha = opacity * visibility * edge * density * heightFade;
        gl_FragColor = vec4(tint, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `;
    const layers = [
      { x: -0.85, y: 1.15, z: 0, width: 4.8, height: 3.1, opacity: 0.20, seed: 2.3, airborne: 1 },
      { x: -0.45, y: 0.35, z: 0.1, width: 4.8, height: 1.3, opacity: 0.24, seed: 7.1, airborne: 0 },
      { x: 0.8, y: 0.35, z: 1.1, width: 3.6, height: 1.3, opacity: 0.24, seed: 12.4, airborne: 0 },
      { x: 1.05, y: 0.32, z: -1.1, width: 3.9, height: 1.25, opacity: 0.20, seed: 19.6, airborne: 0 }
    ];
    for (const layer of layers) {
      const material = new THREE.ShaderMaterial({
        uniforms: { ...this.uniforms, opacity: { value: layer.opacity },
          seed: { value: layer.seed }, airborne: { value: layer.airborne } },
        vertexShader, fragmentShader,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(layer.width, layer.height), material);
      mesh.name = layer.airborne ? 'Cabinet air haze' : 'Ground mist';
      mesh.position.set(layer.x, layer.y, layer.z);
      mesh.rotation.y = Math.PI / 2;
      mesh.renderOrder = 2;
      this.group.add(mesh);
    }
    scene.add(this.group);
    this.update(0, 1, false);
  }

  update(time, visibility, animate) {
    if (animate) this.uniforms.time.value = time / 1000;
    this.uniforms.visibility.value = visibility;
    this.uniforms.lightLevel.value = this.spotlight.intensity / this.referenceIntensity;
    this.uniforms.lightDirection.value.subVectors(this.spotlight.target.position, this.spotlight.position).normalize();
    this.uniforms.fillColor.value.copy(this.keyLight.color).multiplyScalar(this.keyLight.intensity * 0.32);
    this.rimColor.copy(this.rimLight.color).multiplyScalar(this.rimLight.intensity * 0.6);
    this.uniforms.fillColor.value.add(this.rimColor);
    this.group.visible = visibility > 0;
  }
}
