// Convert generated surface grain to a UV-masked OpenGL normal map and embed it.
// Usage: node scripts/prepare-arcade-normal.cjs path/to/generated-normal.png
// Requires FFmpeg on PATH, as do the other asset preparation scripts.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const directory = path.resolve(__dirname, '../public/arcade-machine');
const modelPath = path.join(directory, 'Arcade_Machine.glb');
const normalPath = path.join(directory, 'Arcade_Machine_Normal.png');
const sourcePath = process.argv[2];
if (!sourcePath) throw Error('Pass the generated normal-map source PNG as the first argument.');
const size = 512;

function ffmpeg(args, input) {
  const result = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], {
    input, maxBuffer: 16 * 1024 * 1024, windowsHide: true
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(result.stderr.toString());
  return result.stdout;
}

const atlas = ffmpeg(['-i', path.join(directory, 'Arcade_Machine_Basecolor.png'),
  '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
if (atlas.length !== size * size * 3) throw Error('Expected a 512x512 base-color atlas.');
// Use only an interior patch: generated island edges and colors are not geometry.
const grain = ffmpeg(['-i', path.resolve(sourcePath), '-vf',
  `crop=trunc(iw/3):trunc(iw/3):trunc(iw/40):trunc(ih/12),scale=${size}:${size}:flags=lanczos`,
  '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
if (grain.length !== atlas.length) throw Error('Unexpected generated texture dimensions.');

const region = new Uint8Array(size * size);
for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    const i = y * size + x, p = i * 3;
    const [r, g, b] = atlas.subarray(p, p + 3);
    if (x < 223 && y < 455 && r > 20 && Math.max(r, g, b) - Math.min(r, g, b) < 25) region[i] = 1;
    else if (x >= 223 && x < 395 && g > 60 && r > g * 0.85 && b < g * 0.6) region[i] = 2;
  }
}

// Feather to flat normals around UV seams and unused areas, including atlas edges.
const distance = new Float32Array(region.length).fill(size);
for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    const i = y * size + x;
    if (!region[i] || !x || !y || x === size - 1 || y === size - 1) distance[i] = 0;
    else distance[i] = Math.min(distance[i], distance[i - 1] + 1, distance[i - size] + 1);
  }
}
for (let y = size - 1; y >= 0; y--) {
  for (let x = size - 1; x >= 0; x--) {
    const i = y * size + x;
    if (x < size - 1) distance[i] = Math.min(distance[i], distance[i + 1] + 1);
    if (y < size - 1) distance[i] = Math.min(distance[i], distance[i + size] + 1);
  }
}

const normals = Buffer.alloc(atlas.length);
let detailedPixels = 0;
for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    const i = y * size + x, p = i * 3;
    let nx = 0, ny = 0;
    if (distance[i] > 1) {
      let red = 0, green = 0, samples = 0;
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          const sample = (Math.max(0, Math.min(size - 1, y + dy)) * size
            + Math.max(0, Math.min(size - 1, x + dx))) * 3;
          red += grain[sample]; green += grain[sample + 1]; samples++;
        }
      }
      const fade = Math.min(1, (distance[i] - 1) / 6);
      const weight = fade * fade * (3 - 2 * fade);
      // Remove broad color bias; keep restrained high-frequency surface detail.
      nx = Math.max(-0.2, Math.min(0.2, (grain[p] - red / samples) * 0.02)) * weight;
      ny = Math.max(-0.2, Math.min(0.2, (grain[p + 1] - green / samples) * 0.02)) * weight;
    }
    const inverseLength = 1 / Math.hypot(nx, ny, 1);
    normals[p] = Math.round((nx * inverseLength * 0.5 + 0.5) * 255);
    normals[p + 1] = Math.round((ny * inverseLength * 0.5 + 0.5) * 255);
    normals[p + 2] = Math.round((inverseLength * 0.5 + 0.5) * 255);
    if (Math.abs(normals[p] - 128) > 1 || Math.abs(normals[p + 1] - 128) > 1) detailedPixels++;
  }
}
if (detailedPixels < size * size * 0.1) throw Error('Normal map has insufficient surface detail.');
const png = ffmpeg(['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${size}x${size}`,
  '-i', 'pipe:0', '-frames:v', '1', '-c:v', 'png', '-compression_level', '9',
  '-f', 'image2pipe', 'pipe:1'], normals);

const model = fs.readFileSync(modelPath);
if (model.readUInt32LE(0) !== 0x46546c67 || model.readUInt32LE(4) !== 2) throw Error('Expected glTF 2 GLB.');
const jsonLength = model.readUInt32LE(12);
const gltf = JSON.parse(model.subarray(20, 20 + jsonLength).toString());
const binaryHeader = 20 + jsonLength;
if (model.readUInt32LE(binaryHeader + 4) !== 0x004e4942) throw Error('Expected a binary GLB chunk.');
let binary = model.subarray(binaryHeader + 8, binaryHeader + 8 + gltf.buffers[0].byteLength);
const material = gltf.materials.find(item => item.name === 'Arcade_Machine');
if (!material?.pbrMetallicRoughness) throw Error('Arcade PBR material not found.');
const name = 'Arcade_Machine_Normal';
let imageIndex = gltf.images.findIndex(item => item.name === name);
let viewIndex, textureIndex;
if (imageIndex >= 0) {
  viewIndex = gltf.images[imageIndex].bufferView;
  const view = gltf.bufferViews[viewIndex];
  if (Math.ceil((view.byteOffset + view.byteLength) / 4) * 4 !== Math.ceil(binary.length / 4) * 4) {
    throw Error('Existing normal map must be the last buffer view for safe replacement.');
  }
  binary = binary.subarray(0, view.byteOffset);
  textureIndex = gltf.textures.findIndex(item => item.source === imageIndex);
  if (textureIndex < 0) throw Error('Existing normal texture not found.');
} else {
  viewIndex = gltf.bufferViews.length;
  imageIndex = gltf.images.push({ bufferView: viewIndex, mimeType: 'image/png', name }) - 1;
  textureIndex = gltf.textures.push({ sampler: gltf.textures[0].sampler, source: imageIndex }) - 1;
}
const alignedOffset = Math.ceil(binary.length / 4) * 4;
gltf.bufferViews[viewIndex] = { buffer: 0, byteOffset: alignedOffset, byteLength: png.length };
binary = Buffer.concat([binary, Buffer.alloc(alignedOffset - binary.length), png]);
gltf.buffers[0].byteLength = binary.length;
material.normalTexture = { index: textureIndex, texCoord: 0, scale: 0.12 };

const json = Buffer.from(JSON.stringify(gltf));
const paddedJson = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
const paddedBinary = Buffer.concat([binary, Buffer.alloc((4 - binary.length % 4) % 4)]);
const header = Buffer.alloc(12), jsonHeader = Buffer.alloc(8), binHeader = Buffer.alloc(8);
header.writeUInt32LE(0x46546c67); header.writeUInt32LE(2, 4);
header.writeUInt32LE(28 + paddedJson.length + paddedBinary.length, 8);
jsonHeader.writeUInt32LE(paddedJson.length); jsonHeader.writeUInt32LE(0x4e4f534a, 4);
binHeader.writeUInt32LE(paddedBinary.length); binHeader.writeUInt32LE(0x004e4942, 4);
fs.writeFileSync(normalPath, png);
fs.writeFileSync(modelPath, Buffer.concat([header, jsonHeader, paddedJson, binHeader, paddedBinary]));
console.log(JSON.stringify({ normalPath, width: size, height: size, detailedPixels,
  normalBytes: png.length, modelBytes: fs.statSync(modelPath).size, scale: material.normalTexture.scale }, null, 2));
