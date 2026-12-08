// Original synthesised sounds for walking between the portfolio's rooms:
// footsteps and a door, and a quiet background sound for each room.
//   monitors   CRT buzz and a thin line whine
//   records    ventilation rumble
//   reception  fluorescent hum and a wall clock ticking
const FADE = 0.45;
// Footfalls (seconds) on the walk to each side door, matching the head bob
// in public/arcade-horror.js (stride 1.3 along the path).
const SIDE_STEPS = { monitors: [0.23, 0.44, 0.62, 0.86], records: [0.28, 0.54, 0.85] };

export class RoomSound {
  constructor(context, destination) {
    this.context = context;
    this.output = new GainNode(context, { gain: 1 });
    this.output.connect(destination);
    const length = context.sampleRate * 2;
    this.noise = context.createBuffer(1, length, context.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    this.room = null;
    this.tone = null;
  }

  noiseSource(when, duration, loop = false) {
    const source = new AudioBufferSourceNode(this.context, { buffer: this.noise, loop });
    if (loop) source.start(when, Math.random() * 1.5);
    else source.start(when, Math.random() * 1.5, duration + 0.05);
    return source;
  }

  // Walking in: two quick steps, the latch, the hinge. Walking out: the
  // hinge, the door shutting behind you, two steps. The side rooms (monitors,
  // records) have a longer walk through a door, timed to the screen's
  // background: footfalls on its head bob, the door opening while you wait
  // and shutting behind you; leaving them rewinds the tape.
  walk(direction, room) {
    const t = this.context.currentTime + 0.01;
    const steps = SIDE_STEPS[room];
    if (steps && direction === 'enter') {
      steps.forEach((when, i) => this.step(t + when, i === 0 ? 0.8 : 1));
      this.latch(t + 0.58);
      this.creak(t + 0.6, 0.6, 1);
      this.step(t + 1.38, 0.9);
      this.thud(t + 1.78, 0.55);
    } else if (steps) {
      this.rewind(t, 1);
      this.thud(t + 0.67, 0.45);
    } else if (direction === 'enter') {
      this.step(t, 0.9);
      this.step(t + 0.15, 1);
      this.latch(t + 0.27);
      this.creak(t + 0.3, 0.42, 1);
    } else {
      this.creak(t, 0.28, -1);
      this.thud(t + 0.24);
      this.step(t + 0.34, 1);
      this.step(t + 0.49, 0.85);
    }
  }

  // A heel on a hard floor: a low knock and a little grit.
  step(t, level) {
    const knock = new OscillatorNode(this.context, { type: 'sine', frequency: 95 });
    knock.frequency.setValueAtTime(95 + Math.random() * 15, t);
    knock.frequency.exponentialRampToValueAtTime(55, t + 0.07);
    const knockGain = new GainNode(this.context, { gain: 0 });
    knockGain.gain.setValueAtTime(0, t);
    knockGain.gain.linearRampToValueAtTime(0.5 * level, t + 0.004);
    knockGain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    knock.connect(knockGain).connect(this.output);
    knock.start(t);
    knock.stop(t + 0.1);

    const grit = this.noiseSource(t, 0.06);
    const filter = new BiquadFilterNode(this.context, { type: 'bandpass', frequency: 1300 + Math.random() * 500, Q: 0.9 });
    const gritGain = new GainNode(this.context, { gain: 0 });
    gritGain.gain.setValueAtTime(0.12 * level, t);
    gritGain.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    grit.connect(filter).connect(gritGain).connect(this.output);
  }

  latch(t) {
    const click = this.noiseSource(t, 0.025);
    const filter = new BiquadFilterNode(this.context, { type: 'bandpass', frequency: 3200, Q: 2 });
    const gain = new GainNode(this.context, { gain: 0 });
    gain.gain.setValueAtTime(0.35, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.022);
    click.connect(filter).connect(gain).connect(this.output);
  }

  // A dry hinge: a buzzy tone whose pitch stutters, through a resonant band.
  creak(t, duration, direction) {
    const hinge = new OscillatorNode(this.context, { type: 'sawtooth' });
    const steps = 24, curve = new Float32Array(steps);
    for (let i = 0; i < steps; i++) {
      const p = i / (steps - 1), sweep = direction > 0 ? p : 1 - p;
      curve[i] = 70 + sweep * 70 + (Math.random() - 0.5) * 30;
    }
    hinge.frequency.setValueCurveAtTime(curve, t, duration);
    const band = new BiquadFilterNode(this.context, { type: 'bandpass', frequency: 950, Q: 5 });
    const gain = new GainNode(this.context, { gain: 0 });
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.32, t + duration * 0.15);
    gain.gain.setValueAtTime(0.32, t + duration * 0.7);
    gain.gain.linearRampToValueAtTime(0, t + duration);
    hinge.connect(band).connect(gain).connect(this.output);
    hinge.start(t);
    hinge.stop(t + duration + 0.02);
  }

  // A tape spooling back: a whirring band sweeping up over a motor whine,
  // stopping with a click.
  rewind(t, duration) {
    const spool = this.noiseSource(t, duration);
    const band = new BiquadFilterNode(this.context, { type: 'bandpass', frequency: 500, Q: 4 });
    band.frequency.setValueAtTime(500, t);
    band.frequency.exponentialRampToValueAtTime(2400, t + duration * 0.85);
    const spoolGain = new GainNode(this.context, { gain: 0 });
    spoolGain.gain.setValueAtTime(0, t);
    spoolGain.gain.linearRampToValueAtTime(0.22, t + 0.08);
    spoolGain.gain.setValueAtTime(0.22, t + duration - 0.12);
    spoolGain.gain.linearRampToValueAtTime(0, t + duration);
    spool.connect(band).connect(spoolGain).connect(this.output);

    const motor = new OscillatorNode(this.context, { type: 'sawtooth', frequency: 70 });
    motor.frequency.setValueAtTime(70, t);
    motor.frequency.exponentialRampToValueAtTime(160, t + duration * 0.85);
    const motorFilter = new BiquadFilterNode(this.context, { type: 'lowpass', frequency: 500 });
    const motorGain = new GainNode(this.context, { gain: 0 });
    motorGain.gain.setValueAtTime(0, t);
    motorGain.gain.linearRampToValueAtTime(0.06, t + 0.1);
    motorGain.gain.setValueAtTime(0.06, t + duration - 0.12);
    motorGain.gain.linearRampToValueAtTime(0, t + duration);
    motor.connect(motorFilter).connect(motorGain).connect(this.output);
    motor.start(t);
    motor.stop(t + duration + 0.02);
    this.latch(t + duration - 0.02);
  }

  // The door closing: a soft, heavy thump.
  thud(t, level = 1) {
    const body = new OscillatorNode(this.context, { type: 'sine', frequency: 70 });
    body.frequency.setValueAtTime(70, t);
    body.frequency.exponentialRampToValueAtTime(38, t + 0.16);
    const gain = new GainNode(this.context, { gain: 0 });
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.6 * level, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    body.connect(gain).connect(this.output);
    body.start(t);
    body.stop(t + 0.24);
    this.latch(t + 0.01);
  }

  // Crossfade the background to another room, or to silence with null.
  setRoom(room) {
    if (room === this.room) return;
    this.room = room;
    const now = this.context.currentTime;
    if (this.tone) {
      const { gain, sources } = this.tone;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0, now + FADE);
      sources.forEach(source => source.stop(now + FADE + 0.05));
      this.tone = null;
    }
    if (!room) return;
    const gain = new GainNode(this.context, { gain: 0 });
    gain.connect(this.output);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1, now + FADE);
    const sources = this[room]?.(gain, now) || [];
    this.tone = { gain, sources };
  }

  monitors(out, now) {
    // Mains buzz from the sets, filtered dark, and a faint high whine.
    const buzz = new OscillatorNode(this.context, { type: 'sawtooth', frequency: 60 });
    const buzzFilter = new BiquadFilterNode(this.context, { type: 'lowpass', frequency: 320 });
    const buzzGain = new GainNode(this.context, { gain: 0.05 });
    buzz.connect(buzzFilter).connect(buzzGain).connect(out);
    const whine = new OscillatorNode(this.context, { type: 'sine', frequency: 7860 });
    const whineGain = new GainNode(this.context, { gain: 0.004 });
    whine.connect(whineGain).connect(out);
    const hiss = this.noiseSource(now, 0, true);
    const hissFilter = new BiquadFilterNode(this.context, { type: 'highpass', frequency: 2500 });
    const hissGain = new GainNode(this.context, { gain: 0.012 });
    hiss.connect(hissFilter).connect(hissGain).connect(out);
    [buzz, whine].forEach(source => source.start(now));
    return [buzz, whine, hiss];
  }

  records(out, now) {
    // Air moving through old ducts, slowly swelling and settling.
    const air = this.noiseSource(now, 0, true);
    const filter = new BiquadFilterNode(this.context, { type: 'lowpass', frequency: 260, Q: 0.7 });
    const gain = new GainNode(this.context, { gain: 0.16 });
    const swell = new OscillatorNode(this.context, { type: 'sine', frequency: 0.09 });
    const depth = new GainNode(this.context, { gain: 0.06 });
    swell.connect(depth).connect(gain.gain);
    air.connect(filter).connect(gain).connect(out);
    swell.start(now);
    return [air, swell];
  }

  reception(out, now) {
    // Fluorescent hum.
    const hum = new OscillatorNode(this.context, { type: 'sawtooth', frequency: 100 });
    const humFilter = new BiquadFilterNode(this.context, { type: 'bandpass', frequency: 420, Q: 1.5 });
    const humGain = new GainNode(this.context, { gain: 0.035 });
    hum.connect(humFilter).connect(humGain).connect(out);
    hum.start(now);
    // A clock that still ticks, though its hands never move: tick and tock
    // baked into a two-second loop.
    const rate = this.context.sampleRate, buffer = this.context.createBuffer(1, rate * 2, rate);
    const data = buffer.getChannelData(0);
    for (const [start, pitch] of [[0, 1], [1, 0.8]]) {
      const offset = Math.floor(start * rate);
      for (let i = 0; i < rate * 0.025; i++) {
        const fade = Math.exp(-i / (rate * 0.004));
        data[offset + i] = Math.sin(i / rate * 2 * Math.PI * 2600 * pitch) * fade * (0.6 + 0.4 * (Math.random() * 2 - 1));
      }
    }
    const tick = new AudioBufferSourceNode(this.context, { buffer, loop: true });
    const tickGain = new GainNode(this.context, { gain: 0.09 });
    tick.connect(tickGain).connect(out);
    tick.start(now + 0.2);
    return [hum, tick];
  }
}
