import fs from 'node:fs';
import { FontLoader } from '../node_modules/three/examples/jsm/loaders/FontLoader.js';
import { TextGeometry } from '../node_modules/three/examples/jsm/geometries/TextGeometry.js';
const font = new FontLoader().parse(JSON.parse(fs.readFileSync('public/fonts/tilt-neon/portfolio-neon.typeface.json')));
for (const text of ['EFFAN', 'PORTFOLIO']) {
  const geometry = new TextGeometry(text, { font, size: 1, depth: 0.045, curveSegments: 8, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.004, bevelSegments: 3, steps: 1 });
  geometry.computeBoundingBox();
  console.log(JSON.stringify({text, vertices: geometry.attributes.position.count, bounds: geometry.boundingBox, groups: geometry.groups.length}));
}
