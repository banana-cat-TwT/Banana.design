/* =========================================================
 * audio.js — 程序化 8-bit 音效（无外部音频素材）
 * 使用 WebAudio 实时合成，首次交互后解锁。
 * ========================================================= */
const SFX = {
  ctx: null,
  master: null,
  muted: false,

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
  },

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  },

  /** 单个振荡器音符 */
  tone(freq, dur, type = 'square', vol = 0.12, endFreq = null, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  },

  /** 噪声爆破，用于打击感 */
  noise(dur, vol = 0.18, filterFreq = 1200, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterFreq;
    const gain = this.ctx.createGain();
    gain.gain.value = vol;
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t0);
  },

  ui()      { this.tone(880, 0.06, 'square', 0.05); },
  confirm() { this.tone(660, 0.06, 'square', 0.06); this.tone(990, 0.1, 'square', 0.06, null, 0.06); },
  jump()    { this.tone(300, 0.11, 'square', 0.05, 620); },
  swing()   { this.noise(0.07, 0.06, 900); this.tone(240, 0.06, 'triangle', 0.04, 140); },
  hit()     { this.noise(0.1, 0.16, 1500); this.tone(190, 0.1, 'square', 0.1, 70); },
  heavyHit(){ this.noise(0.18, 0.22, 900); this.tone(140, 0.22, 'sawtooth', 0.12, 50); },
  block()   { this.tone(1200, 0.08, 'triangle', 0.08, 600); this.noise(0.05, 0.06, 2600); },
  guardBreak() { this.tone(160, 0.3, 'sawtooth', 0.13, 40); this.noise(0.2, 0.12, 700); },
  shoot()   { this.tone(950, 0.14, 'sawtooth', 0.08, 170); this.noise(0.06, 0.05, 2400); },
  dash()    { this.noise(0.12, 0.08, 1800); this.tone(420, 0.12, 'triangle', 0.05, 120); },
  ko()      { this.tone(260, 0.6, 'sawtooth', 0.14, 35); this.noise(0.5, 0.16, 600); },
  round()   { this.tone(523, 0.1, 'square', 0.07); this.tone(659, 0.1, 'square', 0.07, null, 0.12); this.tone(784, 0.16, 'square', 0.07, null, 0.24); },
  timeout() { this.tone(880, 0.5, 'square', 0.06, 220); }
};
