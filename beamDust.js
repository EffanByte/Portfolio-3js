import * as THREE from 'three';

// Dust motes drifting through the spotlight cone. Positions are computed in the
// vertex shader from a time uniform, so the motes move only when the scene's
// atmosphere tick renders a frame. They glint with the light and vanish when it
// flickers off.
export class BeamDust {
  constructor(scene, spotlight, floorY, count = 220) {
    const apex = spotlight.position.clone();
    const axis = spotlight.target.position.clone().sub(apex).normalize();
    const side = new THREE.Vector3().crossVectors(axis, new THREE.Vector3(0, 0, 1)).normalize();
    const side2 = new THREE.Vector3().crossVectors(axis, side).normalize();
    const lengthToFloor = (apex.y - floorY) / -axis.y;

    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      seeds[i * 4] = Math.random();                  // starting point along the beam
      seeds[i * 4 + 1] = Math.random() ** 0.75;      // distance from the axis, gathered towards the core
      seeds[i * 4 + 2] = Math.random() * Math.PI * 2;
      seeds[i * 4 + 3] = Math.random();
    }
    const geometry = new THREE.BufferGeometry();
    // Positions are generated in the shader; this attribute only sets the count.
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));

    this.uniforms = {
      time: { value: 0 },
      lightLevel: { value: 1 },
      visibility: { value: 1 },
      pixelScale: { value: 500 },
      apex: { value: apex },
      axis: { value: axis },
      side: { value: side },
      side2: { value: side2 },
      coneTan: { value: Math.tan(spotlight.angle) * 0.85 },
      lengthToFloor: { value: lengthToFloor },
      lightColor: { value: spotlight.color }
    };
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */`
        uniform float time;
        uniform float lightLevel;
        uniform float visibility;
        uniform float pixelScale;
        uniform vec3 apex;
        uniform vec3 axis;
        uniform vec3 side;
        uniform vec3 side2;
        uniform float coneTan;
        uniform float lengthToFloor;
        attribute vec4 seed;
        varying float vAlpha;
        void main() {
          // Motes sink very slowly and circle the beam, with a little turbulence.
          float along = fract(seed.x + time * (.0025 + .004 * seed.w));
          float turn = seed.z + time * (.03 + .06 * seed.w) * (seed.w > .5 ? 1.0 : -1.0);
          // Kept to the lower beam, where it falls across the cabinet; none near the lamp.
          float dist = mix(.4, 1.0, along) * lengthToFloor;
          vec3 p = apex + axis * dist + (side * cos(turn) + side2 * sin(turn)) * coneTan * dist * seed.y;
          p += .025 * vec3(sin(time * .31 + seed.w * 40.0), sin(time * .23 + seed.z * 7.0), cos(time * .27 + seed.x * 13.0));
          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          float worldSize = .005 + .009 * fract(seed.w * 7.31);
          gl_PointSize = max(1.6, worldSize * pixelScale / -mvPosition.z);
          float ends = smoothstep(0.0, .1, along) * (1.0 - smoothstep(.85, 1.0, along));
          float core = 1.0 - seed.y * seed.y * .85;
          // Motes catch the light as they turn: mostly faint, briefly bright.
          float glint = pow(.5 + .5 * sin(time * (1.1 + seed.w * 2.2) + seed.z * 20.0), 3.0);
          vAlpha = lightLevel * visibility * ends * core * (.25 + .75 * glint);
        }
      `,
      fragmentShader: /* glsl */`
        uniform vec3 lightColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - .5);
          float alpha = vAlpha * smoothstep(.5, 0.0, d) * .6;
          if (alpha < .004) discard;
          gl_FragColor = vec4(lightColor, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    this.points = new THREE.Points(geometry, material);
    this.points.name = 'Dust in the spotlight';
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    scene.add(this.points);
  }

  update(time, lightLevel, visibility, animate, renderer, camera) {
    if (animate) this.uniforms.time.value = time / 1000;
    this.uniforms.lightLevel.value = lightLevel;
    this.uniforms.visibility.value = visibility;
    // Pixels per world unit at distance 1, so motes keep a physical size.
    this.uniforms.pixelScale.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    this.points.visible = lightLevel > 0 && visibility > 0;
  }
}
