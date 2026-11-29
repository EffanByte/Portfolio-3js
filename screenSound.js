// Original synthesised security-monitor sounds for the arcade screen:
// "open" is a relay clunk, a rising servo whir and a burst of static;
// "close" is the static cut short, a falling whir and a soft clunk.
export class ScreenSound {
  constructor(context, destination) {
    this.context = context;
    this.output = new GainNode(context, { gain: 0.55 });
    this.output.connect(destination);
    // Two seconds of white noise, reused by every sound.
    const length = context.sampleRate * 2;
    this.noise = context.createBuffer(1, length, context.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    this.lastAt = -Infinity;
  }

  play(kind) {
    const now = this.context.currentTime;
    // Rapid clicks should not stack into a wall of static.
    if (now - this.lastAt < 0.06) return;
    this.lastAt = now;
    if (kind === 'close') this.close(now + 0.005);
    else this.open(now + 0.005);
  }

  open(t) {
    this.clunk(t, 0.9);
    this.whir(t + 0.02, 0.26, 380, 1900, 0.16);
    this.staticBurst(t + 0.05, 0.42, 0.34);
  }

  close(t) {
    this.staticBurst(t, 0.16, 0.3);
    this.whir(t + 0.02, 0.2, 1700, 320, 0.14);
    this.clunk(t + 0.19, 0.7);
  }

  noiseSource(when, duration) {
    const source = new AudioBufferSourceNode(this.context, { buffer: this.noise });
    // Start from a random point so repeats never sound identical.
    source.start(when, Math.random() * 1.5, duration + 0.05);
    return source;
  }

  // Relay or latch: a fast-dropping low sine with a short click on top.
  clunk(t, level) {
    const body = new OscillatorNode(this.context, { type: 'sine', frequency: 140 });
    body.frequency.setValueAtTime(140, t);
    body.frequency.exponentialRampToValueAtTime(48, t + 0.09);
    const bodyGain = new GainNode(this.context, { gain: 0 });
    bodyGain.gain.setValueAtTime(0, t);
    bodyGain.gain.linearRampToValueAtTime(0.7 * level, t + 0.004);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    body.connect(bodyGain).connect(this.output);
    body.start(t);
    body.stop(t + 0.14);

    const click = this.noiseSource(t, 0.03);
    const clickFilter = new BiquadFilterNode(this.context, { type: 'bandpass', frequency: 2600, Q: 1.2 });
    const clickGain = new GainNode(this.context, { gain: 0 });
    clickGain.gain.setValueAtTime(0.5 * level, t);
    clickGain.gain.exponentialRampToValueAtTime(0.001, t + 0.025);
    click.connect(clickFilter).connect(clickGain).connect(this.output);
  }

  // Servo motor: band-passed noise whose pitch sweeps from `from` to `to`.
  whir(t, duration, from, to, level) {
    const source = this.noiseSource(t, duration);
    const filter = new BiquadFilterNode(this.context, { type: 'bandpass', frequency: from, Q: 9 });
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + duration);
    const gain = new GainNode(this.context, { gain: 0 });
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level * 3, t + duration * 0.3);
    gain.gain.linearRampToValueAtTime(0, t + duration);
    source.connect(filter).connect(gain).connect(this.output);
  }

  // Monitor static: bright noise with a crackly tremolo, fading out.
  staticBurst(t, duration, level) {
    const source = this.noiseSource(t, duration);
    const highpass = new BiquadFilterNode(this.context, { type: 'highpass', frequency: 900 });
    const gain = new GainNode(this.context, { gain: 0 });
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level, t + 0.01);
    gain.gain.setValueAtTime(level, t + duration * 0.35);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    // A square-wave tremolo gives the burst its broken-signal crackle.
    const crackle = new GainNode(this.context, { gain: 0.6 });
    const lfo = new OscillatorNode(this.context, { type: 'square', frequency: 31 });
    const depth = new GainNode(this.context, { gain: 0.4 });
    lfo.connect(depth).connect(crackle.gain);
    lfo.start(t);
    lfo.stop(t + duration + 0.05);
    source.connect(highpass).connect(crackle).connect(gain).connect(this.output);
  }
}
