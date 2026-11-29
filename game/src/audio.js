// INKBLADE — Zero-dependency WebAudio Procedural Sound Engine
(function (root) {
  'use strict';
  const IB = (root.InkBlade = root.InkBlade || {});

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.noiseBuf = null;
      this.muted = false;
      this.bgmEnabled = true;
      this.bgmTimer = null;
      this.bgmStep = 0;
      this.inMatch = false;
      this.paused = false;
    }

    init() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.72;
        // Soft limiter via DynamicsCompressor so rapid combos never clip
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -10;
        comp.knee.value = 12;
        comp.ratio.value = 6;
        comp.attack.value = 0.002;
        comp.release.value = 0.08;
        this.master.connect(comp);
        comp.connect(this.ctx.destination);

        // Pre-generate 1.5s white noise buffer
        const sr = this.ctx.sampleRate;
        const len = Math.floor(sr * 1.5);
        this.noiseBuf = this.ctx.createBuffer(1, len, sr);
        const data = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          data[i] = Math.random() * 2 - 1;
        }
      } catch (_) {
        this.ctx = null;
      }
    }

    setMuted(m) {
      this.muted = !!m;
      if (this.master && this.ctx) {
        this.master.gain.setTargetAtTime(this.muted ? 0 : 0.72, this.ctx.currentTime, 0.02);
      }
    }

    toggleMute() {
      this.setMuted(!this.muted);
      return this.muted;
    }

    toggleBgm() {
      this.bgmEnabled = !this.bgmEnabled;
      if (!this.bgmEnabled) this.stopBgm();
      else if (this.inMatch) this.startBgm();
      return this.bgmEnabled;
    }

    _ready() {
      if (this.muted) return false;
      if (!this.ctx) this.init();
      if (!this.ctx) return false;
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return true;
    }

    _osc(type, f0, f1, dur, vol, delay) {
      if (!this._ready()) return;
      const t = this.ctx.currentTime + (delay || 0);
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      if (f1 !== null && f1 !== f0) {
        o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      }
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      g.connect(this.master);
      o.start(t);
      o.stop(t + dur + 0.02);
    }

    _noise(filterType, f0, f1, q, dur, vol, delay) {
      if (!this._ready() || !this.noiseBuf) return;
      const t = this.ctx.currentTime + (delay || 0);
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = filterType;
      flt.Q.value = q || 1;
      flt.frequency.setValueAtTime(f0, t);
      if (f1 !== null && f1 !== f0) {
        flt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
      }
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(flt);
      flt.connect(g);
      g.connect(this.master);
      src.start(t, Math.random() * 0.4, dur + 0.02);
    }

    // Hyoshigi wooden clapper (classic kabuki/samurai sound)
    uiClick() {
      this._osc('triangle', 1420, 1180, 0.045, 0.18, 0);
      this._osc('sine', 2840, 2200, 0.03, 0.10, 0);
      this._noise('bandpass', 2600, 1800, 4, 0.03, 0.08, 0);
    }

    uiConfirm() {
      this.uiClick();
      this._osc('triangle', 1680, 1480, 0.06, 0.2, 0.055);
      this._osc('sine', 110, 52, 0.18, 0.25, 0.05);
    }

    whoosh(heavy) {
      if (heavy) {
        this._noise('bandpass', 1400, 320, 2.2, 0.16, 0.28, 0);
        this._osc('sine', 240, 95, 0.12, 0.12, 0);
      } else {
        this._noise('bandpass', 2200, 680, 2.0, 0.09, 0.18, 0);
      }
    }

    hitLight() {
      this._osc('triangle', 190, 58, 0.09, 0.42, 0);
      this._noise('bandpass', 1800, 600, 1.5, 0.065, 0.34, 0);
      this._osc('square', 520, 140, 0.035, 0.12, 0);
    }

    hitHeavy() {
      // Taiko punch + metallic slice
      this._osc('sine', 145, 36, 0.22, 0.65, 0);
      this._osc('sawtooth', 260, 55, 0.11, 0.22, 0);
      this._noise('bandpass', 2900, 720, 1.2, 0.14, 0.44, 0);
      this._osc('triangle', 1850, 920, 0.08, 0.18, 0.01);
    }

    hitSuper() {
      this._osc('sine', 120, 28, 0.42, 0.78, 0);
      this._osc('sawtooth', 420, 90, 0.24, 0.24, 0);
      this._noise('bandpass', 3400, 480, 1.0, 0.26, 0.5, 0);
      this._osc('sine', 660, 640, 0.5, 0.18, 0.03);
      this._osc('sine', 995, 970, 0.45, 0.12, 0.03);
    }

    block() {
      this._osc('triangle', 980, 420, 0.06, 0.28, 0);
      this._osc('sine', 160, 75, 0.08, 0.25, 0);
      this._noise('highpass', 1900, 1100, 2.0, 0.05, 0.2, 0);
    }

    // Mikiri / Just-Guard metallic temple bell chime
    parry() {
      this._osc('sine', 1318.5, 1312, 0.38, 0.34, 0);
      this._osc('sine', 2637, 2610, 0.30, 0.18, 0);
      this._osc('triangle', 3951, 3890, 0.22, 0.10, 0);
      this._noise('bandpass', 4200, 2800, 5, 0.07, 0.22, 0);
    }

    // Weapon Clash steel clang
    clash() {
      this._osc('square', 1120, 880, 0.18, 0.22, 0);
      this._osc('triangle', 2280, 1890, 0.26, 0.26, 0);
      this._osc('sine', 3340, 3100, 0.32, 0.16, 0);
      this._noise('bandpass', 3800, 1500, 3, 0.12, 0.32, 0);
    }

    guardBreak() {
      this._osc('sawtooth', 320, 60, 0.3, 0.42, 0);
      this._noise('bandpass', 2400, 420, 0.9, 0.28, 0.45, 0);
      this._osc('triangle', 1200, 280, 0.18, 0.24, 0.04);
    }

    jump() {
      this._noise('bandpass', 520, 1100, 1.8, 0.08, 0.11, 0);
      this._osc('sine', 150, 270, 0.07, 0.08, 0);
    }

    land() {
      this._osc('sine', 115, 48, 0.07, 0.16, 0);
      this._noise('lowpass', 480, 180, 1, 0.06, 0.11, 0);
    }

    dash() {
      this._noise('bandpass', 1800, 520, 1.4, 0.11, 0.2, 0);
    }

    superFlash() {
      this._osc('sine', 85, 32, 0.48, 0.6, 0);
      this._osc('sine', 587.3, 880, 0.35, 0.22, 0);
      this._osc('triangle', 1174.6, 1760, 0.32, 0.14, 0.04);
      this._noise('bandpass', 900, 3600, 2, 0.28, 0.24, 0);
    }

    projectile() {
      this._noise('bandpass', 1900, 900, 3.0, 0.14, 0.22, 0);
      this._osc('triangle', 640, 290, 0.14, 0.18, 0);
    }

    roundStart() {
      // Double taiko + hyoshigi
      this._osc('sine', 115, 44, 0.24, 0.55, 0);
      this._osc('sine', 125, 46, 0.32, 0.62, 0.18);
      this._osc('triangle', 1560, 1400, 0.06, 0.24, 0.36);
      this._osc('triangle', 1760, 1580, 0.08, 0.26, 0.44);
    }

    ko() {
      // Massive gong + taiko thunder
      this._osc('sine', 105, 26, 0.7, 0.8, 0);
      this._osc('triangle', 220, 196, 0.9, 0.24, 0.02);
      this._osc('sine', 330, 312, 0.85, 0.16, 0.02);
      this._osc('sine', 495, 460, 0.75, 0.11, 0.04);
      this._noise('lowpass', 1600, 180, 0.8, 0.65, 0.42, 0);
    }

    victory() {
      // Hirajoshi Japanese pentatonic shamisen pluck flourish: D4, E4, F4, A4, Bb4, D5
      const notes = [293.66, 329.63, 440.0, 466.16, 587.33];
      notes.forEach((f, idx) => {
        const d = idx * 0.11;
        this._osc('sawtooth', f, f * 0.995, 0.32, 0.14, d);
        this._osc('triangle', f * 2, f * 1.99, 0.18, 0.08, d);
      });
      this._osc('sine', 110, 42, 0.45, 0.5, 0.44);
    }

    setPaused(p) {
      this.paused = !!p;
    }

    // Subtle procedural taiko & shamisen battle beat
    startBgm() {
      this.inMatch = true;
      this.paused = false;
      if (!this.bgmEnabled || this.bgmTimer) return;
      this.bgmStep = 0;
      const stepMs = 158; // ~95 BPM sixteenth/eighth groove
      const bassScale = [146.83, 146.83, 164.81, 174.61, 220.0, 174.61, 164.81, 130.81];
      this.bgmTimer = setInterval(() => {
        if (!this.inMatch || this.paused || !this.bgmEnabled || this.muted || !this.ctx || this.ctx.state !== 'running') {
          return;
        }
        const s = this.bgmStep % 16;
        // Taiko pulse
        if (s === 0 || s === 6 || s === 10) {
          this._osc('sine', 96, 42, 0.15, 0.16, 0);
        }
        // Rim / hyoshigi tick
        if (s === 4 || s === 12 || s === 14) {
          this._osc('triangle', 1150, 880, 0.03, 0.045, 0);
        }
        // Low shamisen ostinato
        if (s % 2 === 0) {
          const note = bassScale[(s / 2) % bassScale.length];
          this._osc('triangle', note, note * 0.99, 0.14, 0.048, 0);
        }
        this.bgmStep++;
      }, stepMs);
    }

    stopBgm() {
      this.inMatch = false;
      if (this.bgmTimer) {
        clearInterval(this.bgmTimer);
        this.bgmTimer = null;
      }
    }
  }

  IB.sound = new SoundEngine();
})(window);
