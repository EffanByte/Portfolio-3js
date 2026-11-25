// Rain and thunder synthesised with Web Audio: no recordings to download.
// The rain is a looped noise bed with droplet ticks, muffled as if heard
// through the window; thunder is a filtered brown-noise rumble that follows
// each lightning flash after a short, distance-like delay.

// Small seeded generator so each thunder variant has its own shape.
function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeRain(context, seconds = 8) {
  const rate = context.sampleRate, length = Math.floor(seconds * rate);
  const buffer = context.createBuffer(2, length, rate);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel), next = random(17 + channel * 101);
    // A soft hiss for the bulk of the rain...
    let low = 0;
    for (let i = 0; i < length; i++) {
      const white = next() * 2 - 1;
      low += (white - low) * 0.25;
      data[i] = (white * 0.35 + low * 0.65) * 0.32;
    }
    // ...and individual drops striking the glass and sill.
    const drops = Math.floor(seconds * 75);
    for (let d = 0; d < drops; d++) {
      const start = Math.floor(next() * length);
      const size = Math.floor(rate * (0.003 + next() * 0.01));
      const amplitude = next() ** 3 * 0.9;
      for (let i = 0; i < size && start + i < length; i++) {
        data[start + i] += (next() * 2 - 1) * amplitude * Math.exp(-i / (size * 0.25));
      }
    }
  }
  return buffer;
}

function makeThunder(context, seed, seconds = 7) {
  const rate = context.sampleRate, length = Math.floor(seconds * rate);
  const buffer = context.createBuffer(2, length, rate);
  const shape = random(seed);
  // A few rolling swells after a faint initial crack.
  const swells = Array.from({ length: 4 }, () => ({
    at: 0.15 + shape() * 2.2, amount: 0.5 + shape() * 0.5, decay: 0.5 + shape() * 1.4
  }));
  let peak = 0;
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel), next = random(seed * 977 + channel);
    let brown = 0;
    for (let i = 0; i < length; i++) {
      const t = i / rate, white = next() * 2 - 1;
      brown = (brown + 0.02 * white) / 1.02;
      let envelope = 0;
      for (const swell of swells) {
        const since = t - swell.at;
        if (since > 0) envelope += swell.amount * (1 - Math.exp(-since / 0.08)) * Math.exp(-since / swell.decay);
      }
      const crack = Math.exp(-t / 0.12);
      const fade = Math.min(1, t / 0.03, (seconds - t) / 0.5);
      data[i] = (brown * 3.5 * envelope + white * crack * 0.12) * fade;
      peak = Math.max(peak, Math.abs(data[i]));
    }
  }
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i++) data[i] *= 0.9 / peak;
  }
  return buffer;
}

export class WeatherSound {
  constructor(context, destination) {
    this.context = context;
    // Master level for all weather; rain and thunder have their own mix below.
    this.output = context.createGain();
    this.output.gain.value = 0;
    this.output.connect(destination);
    this.rainLevel = new GainNode(context, { gain: 0.06 });
    this.rainLevel.connect(this.output);
    this.rainBuffer = makeRain(context);
    this.thunderBuffers = [makeThunder(context, 3), makeThunder(context, 8)];
    this.rain = null;
    this.thunders = new Set();
    this.variant = 0;
  }

  startRain() {
    if (this.rain) return;
    const { context } = this;
    const source = context.createBufferSource();
    source.buffer = this.rainBuffer;
    source.loop = true;
    const highpass = new BiquadFilterNode(context, { type: 'highpass', frequency: 350 });
    // Heard through the glass: the top end is rolled off.
    const lowpass = new BiquadFilterNode(context, { type: 'lowpass', frequency: 2600, Q: 0.5 });
    // Slow gusts swell and ease the rain.
    const gust = context.createGain();
    const wind = new OscillatorNode(context, { frequency: 0.06 });
    const depth = new GainNode(context, { gain: 0.25 });
    wind.connect(depth).connect(gust.gain);
    source.connect(highpass).connect(lowpass).connect(gust).connect(this.rainLevel);
    source.start();
    wind.start();
    this.rain = { source, wind };
  }

  setLevel(level) {
    const now = this.context.currentTime;
    this.output.gain.cancelScheduledValues(now);
    this.output.gain.setTargetAtTime(level, now, 0.4);
  }

  thunder(delay) {
    const { context } = this;
    if (this.thunders.size >= 2) return;
    const source = context.createBufferSource();
    source.buffer = this.thunderBuffers[this.variant++ % this.thunderBuffers.length];
    source.playbackRate.value = 0.85 + Math.random() * 0.25;
    const lowpass = new BiquadFilterNode(context, { type: 'lowpass', frequency: 500 + Math.random() * 400 });
    // The window is off to one side of the cabinet.
    const pan = new StereoPannerNode(context, { pan: 0.35 });
    const gain = new GainNode(context, { gain: 0.4 });
    source.connect(lowpass).connect(pan).connect(gain).connect(this.output);
    const voice = { source, nodes: [lowpass, pan, gain] };
    this.thunders.add(voice);
    source.onended = () => {
      this.thunders.delete(voice);
      source.disconnect();
      voice.nodes.forEach(node => node.disconnect());
    };
    source.start(context.currentTime + delay);
  }

  stopThunder() {
    for (const voice of this.thunders) {
      voice.source.onended = null;
      voice.source.stop();
      voice.source.disconnect();
      voice.nodes.forEach(node => node.disconnect());
    }
    this.thunders.clear();
  }
}
