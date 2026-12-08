import { WeatherSound } from './weatherSound.js';
import { ScreenSound } from './screenSound.js';
import { RoomSound } from './roomSound.js';
import { CoinSound } from './coinSound.js';
import { PaperSound } from './paperSound.js';

// Decode once on user activation; flicker frames can then play short samples
// without media-element seeking, loading delays, or an independent tink loop.
// The synthesised rain and thunder share the same context and switches.
// Everything plays through one master level, kept low by default.
const MASTER_VOLUME = 0.45;

export class LightAudio {
  constructor() {
    this.context = null;
    this.master = null;
    this.loading = null;
    this.humBuffer = null;
    this.tinkBuffers = [];
    this.humSource = null;
    this.humGain = null;
    this.voices = new Set();
    this.weather = null;
    this.screen = null;
    this.rooms = null;
    this.coin = null;
    this.paper = null;
    this.room = null;
    this.enabled = false;
    this.hidden = false;
    this.opened = false;
    this.request = 0;
    this.variant = 0;
    this.lastTinkAt = -Infinity;
  }

  get playing() {
    return this.enabled && !this.hidden && this.context?.state === 'running' && !!this.humSource;
  }

  async loadBuffers() {
    const paths = ['light-hum.wav', 'light-tink-1.wav', 'light-tink-2.wav', 'light-tink-3.wav'];
    const buffers = await Promise.all(paths.map(async path => {
      const response = await fetch(`/audio/${path}`);
      if (!response.ok) throw new Error(`Could not load light audio: ${path}`);
      return this.context.decodeAudioData(await response.arrayBuffer());
    }));
    [this.humBuffer, ...this.tinkBuffers] = buffers;
  }

  async sync({ enabled, hidden, opened }) {
    const request = ++this.request;
    this.enabled = enabled;
    this.hidden = hidden;
    this.opened = opened;
    if (!enabled || hidden || opened) {
      this.stopTinks();
      this.weather?.stopThunder();
    }
    if (!enabled || hidden) {
      if (this.context?.state === 'running') await this.context.suspend();
      return;
    }
    if (!this.context) {
      this.context = new AudioContext({ latencyHint: 'interactive' });
      this.humGain = this.context.createGain();
      this.humGain.gain.value = 0;
      this.master = new GainNode(this.context, { gain: MASTER_VOLUME });
      this.master.connect(this.context.destination);
      this.humGain.connect(this.master);
    }
    // Resume before awaiting any fetch so the initial call retains user activation.
    const resumed = this.context.resume();
    if (!this.loading) {
      this.loading = this.loadBuffers().catch(error => {
        this.loading = null;
        throw error;
      });
    }
    await Promise.all([resumed, this.loading]);
    if (request !== this.request || !this.enabled || this.hidden) return;
    if (!this.humSource) {
      this.humSource = this.context.createBufferSource();
      this.humSource.buffer = this.humBuffer;
      this.humSource.loop = true;
      this.humSource.connect(this.humGain);
      this.humSource.start();
    }
    this.weather ??= new WeatherSound(this.context, this.master);
    this.weather.startRain();
    // Rain carries on, quieter, while the portfolio is being read.
    this.weather.setLevel(opened ? 0.4 : 1);
    const now = this.context.currentTime;
    this.humGain.gain.cancelScheduledValues(now);
    this.humGain.gain.setTargetAtTime(opened ? 0.018 : 0.055, now, 0.025);
    this.rooms ??= new RoomSound(this.context, this.master);
    this.rooms.setRoom(opened ? this.room : null);
  }

  // The portfolio room being shown (null for the corridor), and the walk
  // between rooms. The room's background sound follows the same switches.
  setRoom(room) {
    this.room = room;
    if (this.playing && this.rooms) this.rooms.setRoom(this.opened ? room : null);
  }

  playWalk(direction, room) {
    if (!this.playing || !this.rooms) return false;
    this.rooms.walk(direction, room);
    return true;
  }

  // Thunder follows a lightning flash after a short, distance-like delay.
  playThunder() {
    if (!this.playing || this.opened || !this.weather) return false;
    this.weather.thunder(1 + Math.random() * 2.5);
    return true;
  }

  // Arcade screen navigation: 'open' going deeper, 'close' back to the menu.
  playScreen(kind) {
    if (!this.playing) return false;
    this.screen ??= new ScreenSound(this.context, this.master);
    this.screen.play(kind);
    return true;
  }

  // A coin going into the slot, landing `landing` seconds from now. Unlike the
  // ambience this needs no decoded samples, so it can play on the very click
  // that first unlocks audio.
  playCoin(landing) {
    if (!this.enabled || this.hidden || !this.context || this.context.state === 'closed') return false;
    const play = delay => {
      this.coin ??= new CoinSound(this.context, this.master);
      this.coin.play(delay);
    };
    if (this.context.state === 'running') play(landing);
    else {
      // The first click's resume may still be settling.
      const asked = performance.now();
      this.context.resume().then(() => {
        if (this.enabled && !this.hidden) play(landing - (performance.now() - asked) / 1000);
      }, () => {});
    }
    return true;
  }

  // The CV notebook on the screen: 'open', 'turn' or 'close'.
  playPaper(kind) {
    if (!this.playing) return false;
    this.paper ??= new PaperSound(this.context, this.master);
    this.paper.play(kind);
    return true;
  }

  playTink(strength) {
    if (!this.playing || this.opened || !this.tinkBuffers.length) return false;
    const now = this.context.currentTime;
    // Keep rapid electrical chatter restrained and let existing tails finish.
    if (now - this.lastTinkAt < 0.08 || this.voices.size >= 3) return false;
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    source.buffer = this.tinkBuffers[this.variant++ % this.tinkBuffers.length];
    source.playbackRate.value = 0.97 + Math.random() * 0.06;
    const when = now + 0.008;
    gain.gain.setValueAtTime(0.1 * (0.6 + 0.4 * Math.min(1, strength)), when);
    source.connect(gain).connect(this.master);
    const voice = { source, gain };
    this.voices.add(voice);
    source.onended = () => {
      this.voices.delete(voice);
      source.disconnect();
      gain.disconnect();
    };
    source.start(when);
    this.lastTinkAt = when;
    return true;
  }

  stopTinks() {
    for (const { source, gain } of this.voices) {
      source.onended = null;
      source.stop();
      source.disconnect();
      gain.disconnect();
    }
    this.voices.clear();
    this.lastTinkAt = -Infinity;
  }
}
