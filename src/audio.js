// サウンド：Web Audio API でその場で合成する（音声ファイルは使わない）
//  環境音（低いうなり・ガスの漏れる音・水滴）、体の音（心音・呼吸・咳）、出来事の音
(function () {
  const GM = (window.GM = window.GM || {});

  const load = (key, def) => {
    try {
      const v = localStorage.getItem(key);
      return v === null ? def : v === '1';
    } catch (e) {
      return def;
    }
  };
  const save = (key, v) => {
    try { localStorage.setItem(key, v ? '1' : '0'); } catch (e) { /* 保存できなくても続ける */ }
  };

  GM.Audio = class {
    constructor() {
      this.ctx = null;
      this.enabled = load('gasmaze.sound', true);
      this.stepTimer = 0;
      this.dripTimer = 3;
    }

    // 最初のタップ／クリックのときに呼ぶ（ブラウザは操作なしに音を出せない）
    init() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
      } catch (e) {
        return;
      }
      const c = this.ctx;
      this.master = c.createGain();
      this.master.gain.value = this.enabled ? 0.8 : 0;
      // 肺が重いと音がこもる
      this.muffle = c.createBiquadFilter();
      this.muffle.type = 'lowpass';
      this.muffle.frequency.value = 18000;
      this.master.connect(this.muffle);
      this.muffle.connect(c.destination);

      // 白色雑音
      const len = c.sampleRate * 2;
      this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

      // 低いうなり
      const droneFilter = c.createBiquadFilter();
      droneFilter.type = 'lowpass';
      droneFilter.frequency.value = 180;
      const droneGain = c.createGain();
      droneGain.gain.value = 0.11;
      for (const [f, type, g] of [[55, 'sawtooth', 0.6], [55.4, 'sawtooth', 0.5], [82.4, 'triangle', 0.4]]) {
        const o = c.createOscillator();
        o.type = type;
        o.frequency.value = f;
        const og = c.createGain();
        og.gain.value = g;
        o.connect(og);
        og.connect(droneFilter);
        o.start();
      }
      const lfo = c.createOscillator();
      lfo.frequency.value = 0.07;
      const lfoGain = c.createGain();
      lfoGain.gain.value = 60;
      lfo.connect(lfoGain);
      lfoGain.connect(droneFilter.frequency);
      lfo.start();
      droneFilter.connect(droneGain);
      droneGain.connect(this.master);

      // ガスが漏れるシューッという音（足元の濃さで大きくなる）
      const hiss = c.createBufferSource();
      hiss.buffer = this.noiseBuf;
      hiss.loop = true;
      const hissFilter = c.createBiquadFilter();
      hissFilter.type = 'bandpass';
      hissFilter.frequency.value = 2400;
      hissFilter.Q.value = 0.6;
      this.hissGain = c.createGain();
      this.hissGain.gain.value = 0;
      hiss.connect(hissFilter);
      hissFilter.connect(this.hissGain);
      this.hissGain.connect(this.master);
      hiss.start();

      // 耳鳴り（肺が重度以上）
      const tin = c.createOscillator();
      tin.type = 'sine';
      tin.frequency.value = 6800;
      this.tinGain = c.createGain();
      this.tinGain.gain.value = 0;
      tin.connect(this.tinGain);
      this.tinGain.connect(c.destination); // こもらせない
      tin.start();
    }

    setEnabled(v) {
      this.enabled = v;
      save('gasmaze.sound', v);
      if (this.master) this.master.gain.setTargetAtTime(v ? 0.8 : 0, this.ctx.currentTime, 0.05);
      if (this.tinGain && !v) this.tinGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }

    get ready() {
      return this.ctx && this.enabled && this.ctx.state === 'running';
    }

    // 毎フレーム：環境音と足音
    update(dt, info) {
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      const playing = info && info.playing;
      const conc = playing ? info.conc : 0.2;
      this.hissGain.gain.setTargetAtTime(this.enabled ? 0.012 + Math.min(1, conc) * 0.06 : 0, t, 0.3);
      const lung = playing ? info.lung : 0;
      const cutoff = lung > 70 ? 18000 - (lung - 70) / 30 * 17000 : 18000;
      this.muffle.frequency.setTargetAtTime(Math.max(700, cutoff), t, 0.4);
      const tin = this.enabled && lung > 75 ? ((lung - 75) / 25) * 0.012 : 0;
      this.tinGain.gain.setTargetAtTime(tin, t, 0.5);

      // 水滴
      this.dripTimer -= dt;
      if (this.dripTimer <= 0) {
        this.dripTimer = 2 + Math.random() * 5;
        this.drip();
      }
      // 足音
      if (playing && info.moving) {
        this.stepTimer -= dt * info.speed;
        if (this.stepTimer <= 0) {
          this.stepTimer = 0.42;
          this.noise(0.07, { type: 'lowpass', freq: 500 + Math.random() * 200, gain: info.running ? 0.22 : 0.14 });
        }
      } else {
        this.stepTimer = 0.1;
      }
    }

    // ---- 音を作る部品 ----
    tone(freq, dur, o) {
      if (!this.ready) return;
      const opt = o || {};
      const c = this.ctx, t = c.currentTime + (opt.delay || 0);
      const osc = c.createOscillator();
      osc.type = opt.type || 'sine';
      osc.frequency.setValueAtTime(freq, t);
      if (opt.freqEnd) osc.frequency.exponentialRampToValueAtTime(opt.freqEnd, t + dur);
      const g = c.createGain();
      const peak = opt.gain || 0.2;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + (opt.attack || 0.005));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g);
      g.connect(opt.dest || this.master);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    }

    noise(dur, o) {
      if (!this.ready) return;
      const opt = o || {};
      const c = this.ctx, t = c.currentTime + (opt.delay || 0);
      const src = c.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      src.playbackRate.value = opt.rate || 1;
      const f = c.createBiquadFilter();
      f.type = opt.type || 'bandpass';
      f.frequency.setValueAtTime(opt.freq || 1000, t);
      if (opt.freqEnd) f.frequency.exponentialRampToValueAtTime(opt.freqEnd, t + dur);
      f.Q.value = opt.q || 1;
      const g = c.createGain();
      const peak = opt.gain || 0.2;
      const attack = opt.attack || 0.005;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + attack);
      if (opt.hold) g.gain.setValueAtTime(peak, t + attack + opt.hold);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f);
      f.connect(g);
      g.connect(this.master);
      src.start(t, Math.random() * 1.5);
      src.stop(t + dur + 0.05);
    }

    drip() {
      const f = 900 + Math.random() * 900;
      this.tone(f, 0.18, { freqEnd: f * 0.45, gain: 0.05 + Math.random() * 0.04 });
    }

    // ---- 出来事の音 ----
    play(name, vol) {
      if (!this.ready) return;
      const v = vol === undefined ? 1 : vol;
      if (v <= 0.01) return;
      switch (name) {
        case 'beat': // 心音：ドクン（2つの低い音）
          this.tone(58, 0.16, { gain: 0.5 * v, freqEnd: 40 });
          this.tone(50, 0.14, { gain: 0.35 * v, freqEnd: 36, delay: 0.13 });
          break;
        case 'breath': // 普段の呼吸（吸う音）
          this.noise(0.75, { type: 'bandpass', freq: 900, q: 0.8, gain: 0.045 * v, attack: 0.35 });
          break;
        case 'release': // ぷはっ（息止めをやめた）
          this.noise(0.5, { type: 'bandpass', freq: 1300, freqEnd: 700, q: 0.9, gain: 0.16 * v, attack: 0.02 });
          break;
        case 'gasp': // ゼェッ（大きく吸い込む）
          this.noise(0.9, { type: 'bandpass', freq: 600, freqEnd: 2600, q: 2.5, gain: 0.45 * v, attack: 0.05, hold: 0.3 });
          this.noise(0.6, { type: 'highpass', freq: 3000, gain: 0.12 * v, attack: 0.1 });
          for (let k = 0; k < 3; k++) this.cough(0.6 * v, 1.1 + k * 0.5);
          break;
        case 'cough':
          this.cough(v, 0);
          this.cough(v * 0.8, 0.28);
          break;
        case 'faint': // 心電図の平坦な音
          this.tone(980, 2.4, { type: 'sine', gain: 0.08 * v, attack: 0.02 });
          this.noise(1.5, { type: 'lowpass', freq: 300, gain: 0.25 * v, attack: 0.05 });
          break;
        case 'bubble': // ゴボッ（噴出の前兆）
          for (let k = 0; k < 3; k++) {
            const f = 90 + Math.random() * 120;
            this.tone(f, 0.12, { freqEnd: f * 2.2, gain: 0.3 * v, delay: k * 0.09, type: 'sine' });
          }
          break;
        case 'burst': // 噴出
          this.noise(1.4, { type: 'bandpass', freq: 400, freqEnd: 1800, q: 0.7, gain: 0.5 * v, attack: 0.04, hold: 0.5 });
          this.tone(70, 0.8, { freqEnd: 40, gain: 0.35 * v });
          break;
        case 'rumble': // 落盤の前兆
          this.noise(1.7, { type: 'lowpass', freq: 160, gain: 0.6 * v, attack: 0.3, hold: 1, rate: 0.6 });
          break;
        case 'crash': // 落盤
          this.noise(1.2, { type: 'lowpass', freq: 900, freqEnd: 120, gain: 0.8 * v, attack: 0.005 });
          for (let k = 0; k < 6; k++) this.noise(0.08, { type: 'bandpass', freq: 300 + Math.random() * 900, gain: 0.3 * v, delay: 0.05 + Math.random() * 0.6 });
          break;
        case 'pickup':
          this.tone(660, 0.18, { gain: 0.12 * v, type: 'triangle' });
          this.tone(990, 0.25, { gain: 0.1 * v, type: 'triangle', delay: 0.08 });
          break;
        case 'oxygen':
          this.noise(1.2, { type: 'highpass', freq: 2500, gain: 0.22 * v, attack: 0.02, hold: 0.6 });
          break;
        case 'salts':
          this.noise(0.35, { type: 'bandpass', freq: 2000, q: 1.2, gain: 0.15 * v, attack: 0.1 });
          this.tone(520, 0.3, { gain: 0.06 * v, delay: 0.2 });
          break;
        case 'fuel':
          for (let k = 0; k < 4; k++) this.tone(300 + k * 60, 0.09, { gain: 0.08 * v, delay: k * 0.07, freqEnd: 500 + k * 60 });
          break;
        case 'chalk':
          this.noise(0.22, { type: 'highpass', freq: 3500, gain: 0.1 * v, attack: 0.01 });
          break;
        case 'mask':
          this.noise(0.15, { type: 'lowpass', freq: 800, gain: 0.2 * v });
          this.tone(220, 0.1, { gain: 0.08 * v, delay: 0.05, type: 'square' });
          break;
        case 'cleanse': // 安全地帯の新鮮な空気
          [523, 659, 784].forEach((f, k) => this.tone(f, 1.6, { gain: 0.05 * v, attack: 0.3, delay: k * 0.15 }));
          this.noise(2.0, { type: 'bandpass', freq: 700, q: 0.6, gain: 0.08 * v, attack: 0.8 });
          break;
        case 'exit':
          [392, 523, 659, 784].forEach((f, k) => this.tone(f, 1.2, { gain: 0.08 * v, attack: 0.02, delay: k * 0.12, type: 'triangle' }));
          break;
        case 'click':
          this.tone(880, 0.06, { gain: 0.06 * v, type: 'square' });
          break;
      }
    }

    cough(v, delay) {
      this.noise(0.16, { type: 'bandpass', freq: 500 + Math.random() * 150, q: 1.5, gain: 0.4 * v, attack: 0.008, delay });
      this.noise(0.1, { type: 'lowpass', freq: 250, gain: 0.3 * v, delay: delay + 0.02 });
    }
  };
})();
