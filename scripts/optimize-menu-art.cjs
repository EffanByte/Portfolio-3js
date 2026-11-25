// Runtime artwork keeps its PNG sources; generate smaller WebP delivery assets.
// Requires FFmpeg on PATH. Run: node scripts/optimize-menu-art.cjs
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const directory = path.resolve('public/arcade-assets');
let before = 0, after = 0;
for (const name of ['world', 'globe', 'journal', 'telephone', 'microphone']) {
  const input = path.join(directory, `adventure-${name}.png`);
  const output = input.replace(/\.png$/, '.webp');
  const size = name === 'world' ? 1280 : 256;
  const result = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', input,
    '-vf', `scale=w='min(${size},iw)':h='min(${size},ih)':force_original_aspect_ratio=decrease:flags=lanczos`,
    '-c:v', 'libwebp', '-quality', '85', '-compression_level', '6', output], { encoding: 'utf8', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(result.stderr);
  before += fs.statSync(input).size; after += fs.statSync(output).size;
}
console.log(JSON.stringify({ before, after, reductionPercent: +(100 * (1 - after / before)).toFixed(1) }));
