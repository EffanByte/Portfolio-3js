// Original synthesised coin sounds: the coin scraping through the slot, a
// metallic clink as it lands in the cash box, a short rattle, then the
// machine's own credit blip.
export class CoinSound {
  constructor(context, destination) {
    this.context = context;
    this.output = new GainNode(context, { gain: 0.5 });
    this.output.connect(destination);
    const length = Math.round(context.sampleRate * 0.5);
    this.noise = context.createBuffer(1, length, context.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  }

  // `landing` is how many seconds from now the coin drops into the box.
  play(landing) {
    const t = this.context.currentTime + 0.005, drop = t + Math.max(0, landing);
    if (landing > 0.05) this.scrape(t, Math.min(0.2, landing));
    this.clink(drop, 1, 1);
    this.clink(drop + 0.075, 0.35, 0.93);
    this.clink(drop + 0.13, 0.18, 1.05);
    // Two quick rising square-wave steps: the credit counter ticking over.
    this.blip(drop + 0.22, 1046, 0.05);
    this.blip(drop + 0.28, 1568, 0.11);
  }

  // Metal edge sliding past the slot's lips: thin band-passed noise.
  scrape(t, duration) {
    const source = new AudioBufferSourceNode(this.context, { buffer: this.noise });
    const filter = new BiquadFilterNode(this.context, { type: 'bandpass', frequency: 4200, Q: 3 });
    const gain = new GainNode(this.context, { gain: 0 });
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.16, t + duration * 0.3);
    gain.gain.linearRampToValueAtTime(0, t + duration);
    source.connect(filter).connect(gain).connect(this.output);
    source.start(t, Math.random() * 0.2, duration + 0.02);
  }

  // A struck coin: a few inharmonic partials that ring out at different rates.
  clink(t, level, pitch) {
    for (const [frequency, decay, amount] of [[2350, 0.22, 0.5], [3790, 0.15, 0.32], [5480, 0.09, 0.22], [7960, 0.05, 0.12]]) {
      const tone = new OscillatorNode(this.context, { type: 'sine', frequency: frequency * pitch });
      const gain = new GainNode(this.context, { gain: 0 });
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(amount * level, t + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0005, t + decay);
      tone.connect(gain).connect(this.output);
      tone.start(t);
      tone.stop(t + decay + 0.02);
    }
  }

  blip(t, frequency, duration) {
    const tone = new OscillatorNode(this.context, { type: 'square', frequency });
    const filter = new BiquadFilterNode(this.context, { type: 'lowpass', frequency: 3200 });
    const gain = new GainNode(this.context, { gain: 0 });
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.07, t + 0.004);
    gain.gain.setValueAtTime(0.07, t + duration * 0.7);
    gain.gain.linearRampToValueAtTime(0, t + duration);
    tone.connect(filter).connect(gain).connect(this.output);
    tone.start(t);
    tone.stop(t + duration + 0.02);
  }
}
