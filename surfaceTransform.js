import * as THREE from 'three';

// Place an HTML element of `width` x `height` CSS pixels over a rectangle in
// the 3D scene. The element is positioned at the window's top-left with
// `transform-origin: 0 0`; this returns the CSS transform that maps it onto the
// rectangle's four projected corners. When the camera faces the rectangle
// square on, the map is a plain 2D matrix, which keeps text sharp; otherwise it
// is a perspective transform.
const adjugate = m => [
  m[4] * m[8] - m[5] * m[7], m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4],
  m[5] * m[6] - m[3] * m[8], m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5],
  m[3] * m[7] - m[4] * m[6], m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3]
];
const multiply3 = (a, b) => [0, 1, 2, 3, 4, 5, 6, 7, 8].map(i =>
  a[i - i % 3] * b[i % 3] + a[i - i % 3 + 1] * b[i % 3 + 3] + a[i - i % 3 + 2] * b[i % 3 + 6]);
// The projective map taking the unit square's corners to four points.
function squareTo([x0, y0, x1, y1, x2, y2, x3, y3]) {
  const m = [x0, x1, x2, y0, y1, y2, 1, 1, 1];
  const a = adjugate(m);
  const v = [0, 3, 6].map(i => a[i] * x3 + a[i + 1] * y3 + a[i + 2]);
  return multiply3(m, [v[0], 0, 0, 0, v[1], 0, 0, 0, v[2]]);
}

const fromSizes = new Map();
const point = new THREE.Vector3();

// `corners` are the rectangle's top-left, top-right, bottom-left and
// bottom-right points in `object`'s local space. Returns null when a corner is
// behind the camera, where no map exists (the rectangle is out of view then).
export function surfaceTransform(object, corners, width, height, camera) {
  const key = `${width}x${height}`;
  if (!fromSizes.has(key)) fromSizes.set(key, adjugate(squareTo([0, 0, width, 0, 0, height, width, height])));
  const points = [];
  for (const corner of corners) {
    object.localToWorld(point.copy(corner));
    if (point.clone().applyMatrix4(camera.matrixWorldInverse).z > -camera.near) return null;
    point.project(camera);
    points.push((1 + point.x) * innerWidth / 2, (1 - point.y) * innerHeight / 2);
  }
  const t = multiply3(squareTo(points), fromSizes.get(key)).map((value, i, all) => value / all[8]);
  return Math.abs(t[6] * width) + Math.abs(t[7] * height) < 1e-5
    ? `matrix(${t[0]}, ${t[3]}, ${t[1]}, ${t[4]}, ${t[2]}, ${t[5]})`
    : `matrix3d(${t[0]}, ${t[3]}, 0, ${t[6]}, ${t[1]}, ${t[4]}, 0, ${t[7]}, 0, 0, 1, 0, ${t[2]}, ${t[5]}, 0, ${t[8]})`;
}
