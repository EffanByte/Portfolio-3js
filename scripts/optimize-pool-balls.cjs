// Preserve the generated pool balls' positions, UVs and normals on a coarser grid.
// Keep the original model as source. Requires FFmpeg on PATH.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const input = 'public/pool-balls/eight-ball-set.gltf';
const output = 'public/pool-balls/eight-ball-set-laptop.gltf';
const model = JSON.parse(fs.readFileSync(input, 'utf8'));
const source = Buffer.from(model.buffers[0].uri.split(',')[1], 'base64');
assert.equal(model.accessors[0].count, 81 * 49, 'Source sphere is the expected 80 by 48 grid');
assert(model.meshes.every(mesh => mesh.primitives.every(p => p.attributes.POSITION === 0 && p.indices === 3)));
const chunks = [];
let offset = 0;
for (const [attribute, components] of [[0, 3], [1, 3], [2, 2]]) {
  const accessor = model.accessors[attribute];
  const view = model.bufferViews[accessor.bufferView];
  const data = Buffer.alloc(41 * 25 * components * 4);
  let target = 0;
  for (let row = 0; row <= 48; row += 2) {
    for (let column = 0; column <= 80; column += 2) {
      const index = row * 81 + column;
      const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0) + index * components * 4;
      source.copy(data, target, start, start + components * 4);
      target += components * 4;
    }
  }
  accessor.count = 41 * 25;
  accessor.byteOffset = 0;
  model.bufferViews[attribute] = { buffer: 0, byteOffset: offset, byteLength: data.length, target: 34962 };
  offset += data.length;
  chunks.push(data);
}
const indices = Buffer.alloc(40 * 24 * 6 * 2);
let cursor = 0;
for (let row = 0; row < 24; row++) {
  for (let column = 0; column < 40; column++) {
    const a = row * 41 + column, b = a + 41;
    // Match the source winding exactly.
    for (const index of [a, a + 1, b, a + 1, b + 1, b]) {
      indices.writeUInt16LE(index, cursor); cursor += 2;
    }
  }
}
model.accessors[3].count = indices.length / 2;
model.bufferViews[3] = { buffer: 0, byteOffset: offset, byteLength: indices.length, target: 34963 };
chunks.push(indices);
const buffer = Buffer.concat(chunks);
model.buffers[0] = { byteLength: buffer.length, uri: `data:application/octet-stream;base64,${buffer.toString('base64')}` };
for (const image of model.images) {
  const result = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0',
    '-vf', 'scale=256:256:flags=lanczos', '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', 'pipe:1'], {
    input: Buffer.from(image.uri.split(',')[1], 'base64'), windowsHide: true, maxBuffer: 8 * 1024 * 1024
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(result.stderr.toString());
  assert.equal(result.stdout.readUInt32BE(16), 256);
  assert.equal(result.stdout.readUInt32BE(20), 256);
  image.uri = `data:image/png;base64,${result.stdout.toString('base64')}`;
}
fs.writeFileSync(output, JSON.stringify(model));
console.log(JSON.stringify({ beforeBytes: fs.statSync(input).size, afterBytes: fs.statSync(output).size,
  beforeTriangles: 16 * 80 * 48 * 2, afterTriangles: 16 * 40 * 24 * 2,
  texturePixelsBefore: model.images.length * 1024 * 1024, texturePixelsAfter: model.images.length * 256 * 256 }));
