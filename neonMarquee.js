import * as THREE from 'three';
import { FontLoader } from 'three/addons/loaders/FontLoader.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const fontPath = '/fonts/tilt-neon/portfolio-neon.typeface.json';

function createGlow(font, lines) {
  const width = 0.92, height = 0.46;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const context = canvas.getContext('2d');
  const path = new Path2D();
  const addContour = (contour, line) => {
    contour.getPoints(20).forEach((point, index) => {
      const x = ((point.x * line.scale + line.offsetX) / width + 0.5) * canvas.width;
      const y = (0.5 - (point.y * line.scale + line.offsetY) / height) * canvas.height;
      if (index === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    });
    path.closePath();
  };
  for (const line of lines) {
    for (const shape of font.generateShapes(line.text, 1)) {
      addContour(shape, line);
      for (const hole of shape.holes) addContour(hole, line);
    }
  }
  // A local glow mask follows the exact glyph contours, avoiding a full-scene
  // bloom pass and keeping the CRT and nearby yellow paint from blooming.
  for (const [blur, opacity] of [[30, 0.28], [12, 0.65], [3, 0.9]]) {
    context.fillStyle = `rgba(255, 149, 40, ${opacity})`;
    context.shadowColor = `rgba(255, 116, 12, ${opacity})`;
    context.shadowBlur = blur;
    context.fill(path, 'evenodd');
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({
    map: texture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    toneMapped: false, fog: false, opacity: 0.8
  }));
  glow.name = 'Marquee amber halo';
  glow.position.z = 0.0155;
  glow.renderOrder = 1;
  return glow;
}

export async function createNeonMarquee(cabinet) {
  const font = await new FontLoader().loadAsync(fontPath);
  const group = new THREE.Group();
  group.name = "EFFAN'S PORTFOLIO neon marquee";
  group.userData = { text: "EFFAN'S PORTFOLIO", sourceFont: 'Tilt Neon', fontPath };
  // The cabinet faces +X. Stand the sign slightly clear of its curved hood.
  group.position.set(0.575, 1.885, 0);
  group.rotation.y = Math.PI / 2;

  const frame = new THREE.Mesh(new RoundedBoxGeometry(0.84, 0.262, 0.016, 2, 0.012),
    new THREE.MeshStandardMaterial({ color: 0x24231f, roughness: 0.36, metalness: 0.75 }));
  frame.name = 'Marquee metal frame';
  group.add(frame);
  const backplate = new THREE.Mesh(new RoundedBoxGeometry(0.812, 0.234, 0.005, 2, 0.01),
    new THREE.MeshStandardMaterial({ color: 0x080b0b, roughness: 0.64, metalness: 0.15 }));
  backplate.name = 'Marquee dark backplate';
  backplate.position.z = 0.010;
  group.add(backplate);

  const core = new THREE.MeshBasicMaterial({ color: 0xffe3ad, toneMapped: false, fog: false });
  const tube = new THREE.MeshStandardMaterial({
    color: 0xffc269, emissive: 0xff7300, emissiveIntensity: 1.8,
    roughness: 0.22, metalness: 0, toneMapped: false, fog: false
  });
  const lines = [];
  for (const [text, width, height, y] of [
    ["EFFAN'S", 0.70, 0.095, 0.058],
    ['PORTFOLIO', 0.65, 0.065, -0.055]
  ]) {
    const geometry = new TextGeometry(text, {
      font, size: 1, depth: 0.045, curveSegments: 8,
      bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.004, bevelSegments: 3, steps: 1
    });
    geometry.computeBoundingBox();
    const size = geometry.boundingBox.getSize(new THREE.Vector3());
    const scale = Math.min(width / size.x, height / size.y);
    geometry.scale(scale, scale, scale);
    geometry.computeBoundingBox();
    const center = geometry.boundingBox.getCenter(new THREE.Vector3());
    const offsetX = -center.x, offsetY = y - center.y;
    geometry.translate(offsetX, offsetY, 0.018);
    geometry.computeBoundingBox();
    const mesh = new THREE.Mesh(geometry, [core, tube]);
    mesh.name = `Neon ${text}`;
    mesh.userData.text = text;
    group.add(mesh);
    lines.push({ text, scale, offsetX, offsetY });
  }
  group.add(createGlow(font, lines));
  const spill = new THREE.PointLight(0xffa22e, 0.12, 0.65, 2);
  spill.name = 'Neon marquee light spill';
  spill.position.set(0, 0, 0.075);
  group.add(spill);
  cabinet.add(group);
  return group;
}
