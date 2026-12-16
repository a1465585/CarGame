/**
 * Procedural WebAudio sound: engine, skid, wind, horn, crashes and UI chimes.
 * No audio assets required. Must be initialised from a user gesture.
 */
export class GameAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.started = false;
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();

    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(ctx.destination);

    // --- engine: two detuned oscillators through a lowpass ---
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 500;
    this.engineFilter.Q.value = 2.2;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.0;
    this.engineFilter.connect(this.engineGain).connect(this.master);

    this.eng1 = ctx.createOscillator();
    this.eng1.type = 'sawtooth';
    this.eng2 = ctx.createOscillator();
    this.eng2.type = 'square';
    const g2 = ctx.createGain(); g2.gain.value = 0.5;
    this.eng1.connect(this.engineFilter);
    this.eng2.connect(g2).connect(this.engineFilter);
    this.eng1.start(); this.eng2.start();

    // --- shared noise buffer ---
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    const makeNoise = (type, freq, q) => {
      const src = ctx.createBufferSource();
      src.buffer = buf; src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(this.master);
      src.start();
      return { src, f, g };
    };
    this.skid = makeNoise('bandpass', 900, 1.4);   // tyre squeal
    this.wind = makeNoise('lowpass', 500, 0.4);    // wind rush
    this.exhaust = makeNoise('bandpass', 320, 0.7); // exhaust bark under load

    this.started = true;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.05);
  }

  /**
   * @param {number} rpmNorm 0..1
   * @param {number} speedNorm 0..1
   * @param {number} throttle 0..1
   * @param {number} skidAmt 0..1 lateral slip amount
   * @param {boolean} running engine on
   */
  update(rpmNorm, speedNorm, throttle, skidAmt, running) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = Math.max(0, Math.min(1, rpmNorm));
    const freq = 55 + rpm * 240; // 55 -> 295 Hz fundamental
    this.eng1.frequency.setTargetAtTime(freq, t, 0.03);
    this.eng2.frequency.setTargetAtTime(freq * 0.5 + 2, t, 0.03);
    this.engineFilter.frequency.setTargetAtTime(320 + rpm * 1600 + throttle * 500, t, 0.05);
    this.engineGain.gain.setTargetAtTime(running ? 0.055 + rpm * 0.11 + throttle * 0.05 : 0.0, t, 0.08);
    this.skid.g.gain.setTargetAtTime(Math.min(0.16, skidAmt * 0.2) * (running ? 1 : 0), t, 0.06);
    this.skid.f.frequency.setTargetAtTime(700 + skidAmt * 900, t, 0.1);
    this.wind.g.gain.setTargetAtTime(running ? Math.pow(speedNorm, 2) * 0.11 : 0, t, 0.15);
    this.exhaust.g.gain.setTargetAtTime(running ? 0.012 + throttle * 0.075 + rpm * 0.02 : 0, t, 0.06);
    this.exhaust.f.frequency.setTargetAtTime(240 + rpm * 750, t, 0.08);
  }

  _burst(duration, filterType, freq, gainVal, sweepTo = null) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.7 + Math.random() * 0.6;
    const f = ctx.createBiquadFilter();
    f.type = filterType; f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(Math.max(40, sweepTo), t + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 1.2, duration + 0.05);
    src.stop(t + duration + 0.1);
  }

  crash(intensity = 0.5) {
    if (!this.ctx) return;
    const v = Math.min(1, intensity);
    this._burst(0.28 + v * 0.3, 'lowpass', 900 + v * 600, 0.12 + v * 0.4, 120);
    this._burst(0.1, 'highpass', 2500, v * 0.18);
    // metallic ping
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(220 + Math.random() * 180, t);
    o.frequency.exponentialRampToValueAtTime(70, t + 0.18);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.08 + v * 0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + 0.25);
  }

  thud() { this._burst(0.12, 'lowpass', 300, 0.25, 90); }

  backfire() {
    if (!this.ctx) return;
    this._burst(0.16, 'lowpass', 700, 0.3, 110);
    this._burst(0.07, 'highpass', 1800, 0.14);
    if (Math.random() > 0.5) this._burst(0.1, 'lowpass', 500, 0.16, 140);
  }

  horn(dual = true) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    for (const freq of (dual ? [370, 440] : [400])) {
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = freq;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1800;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.07, t + 0.02);
      g.gain.setValueAtTime(0.07, t + 0.32);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
      o.connect(f).connect(g).connect(this.master);
      o.start(t); o.stop(t + 0.45);
    }
  }

  chime(notes = [880, 1174.7]) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    notes.forEach((freq, i) => {
      const t = ctx.currentTime + i * 0.09;
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.09, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      o.connect(g).connect(this.master);
      o.start(t); o.stop(t + 0.4);
    });
  }

  fail() { this.chime([392, 311, 261.6]); }
  click() { this.chime([1320]); }
  cash() { this.chime([990, 1318.5, 1760]); }
}
