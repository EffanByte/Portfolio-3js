// Original synthesised notebook sounds: the cover flapping open or shut and
// pages rustling as they turn, all from filtered noise.
export class PaperSound {
  constructor(context, destination) {
    this.context = context;
    this.output = new GainNode(context, { gain: 0.6 });
    this.output.connect(destination);
    const length = context.sampleRate;
    this.noise = context.createBuffer(1, length, context.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  }

  play(kind) {
    const t = this.context.currentTime + 0.005;
    if (kind === 'open') {
      this.rustle(t, 0.32, 0.7, 1800, 3200);
      this.flap(t + 0.3, 0.8);
    } else if (kind === 'close') {
      this.rustle(t, 0.22, 0.5, 2600, 1600);
      this.flap(t + 0.38, 1);
    } else this.rustle(t, 0.42, 1, 1500, 3800);
  }

  noiseSource(when, duration) {
    const source = new AudioBufferSourceNode(this.context, { buffer: this.noise });
    source.start(when, Math.random() * 0.5, duration + 0.05);
    return source;
  }

  // Paper moving: band-passed noise with a crinkly, uneven loudness.
  rustle(t, duration, level, from, to) {
    const source = this.noiseSource(t, duration);
    const band = new BiquadFilterNode(this.context, { type: 'bandpass', frequency: from, Q: 0.7 });
    band.frequency.setValueAtTime(from, t);
    band.frequency.exponentialRampToValueAtTime(to, t + duration);
    const gain = new GainNode(this.context, { gain: 0 });
    gain.gain.setValueAtTime(0, t);
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
      const shape = Math.sin(Math.PI * i / steps);
      gain.gain.linearRampToValueAtTime(level * 0.5 * shape * (0.45 + Math.random() * 0.55), t + duration * i / steps);
    }
    source.connect(band).connect(gain).connect(this.output);
  }

  // The cover landing: a soft, low thump.
  flap(t, level) {
    const source = this.noiseSource(t, 0.12);
    const low = new BiquadFilterNode(this.context, { type: 'lowpass', frequency: 700 });
    const gain = new GainNode(this.context, { gain: 0 });
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level * 0.9, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    source.connect(low).connect(gain).connect(this.output);
    const body = new OscillatorNode(this.context, { type: 'sine', frequency: 120 });
    body.frequency.setValueAtTime(120, t);
    body.frequency.exponentialRampToValueAtTime(55, t + 0.08);
    const bodyGain = new GainNode(this.context, { gain: 0 });
    bodyGain.gain.setValueAtTime(0, t);
    bodyGain.gain.linearRampToValueAtTime(level * 0.35, t + 0.005);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    body.connect(bodyGain).connect(this.output);
    body.start(t);
    body.stop(t + 0.12);
  }
}
