import * as THREE from 'three';

// All sounds are synthesised into AudioBuffers at startup (shipped as code,
// no downloads). A short generated impulse response gives the depot some space.

type BufName =
  | 'swing'
  | 'stab'
  | 'splash'
  | 'coin'
  | 'shotPistol'
  | 'shotSmg'
  | 'shotShotgun'
  | 'shotRifle'
  | 'shotMarksman'
  | 'rocket'
  | 'growl'
  | 'roar'
  | 'trombone'
  | 'scream'
  | 'robotdown'
  | 'whistle'
  | 'thunder'
  | 'ding'
  | 'pump'
  | 'bolt'
  | 'switch'
  | 'grenadeBoom'
  | 'grenadeBounce'
  | 'pin'
  | 'robotStep'
  | 'laserCharge'
  | 'boltZap'
  | 'boltHit'
  | 'robotDie'
  | 'headshot'
  | 'pickupAmmo'
  | 'dry'
  | 'magOut'
  | 'magIn'
  | 'slide'
  | 'hit'
  | 'kill'
  | 'heavyKill'
  | 'hurt'
  | 'pickup'
  | 'beep'
  | 'windup'
  | 'charge'
  | 'clang'
  | 'step'
  | 'land'
  | 'alarm'
  | 'waveStart'
  | 'waveClear'
  | 'rain';

export interface HumHandle {
  osc: OscillatorNode;
  gain: GainNode;
  panner: PannerNode;
  base: number;
}

export class AudioEngine {
  ctx: AudioContext | null = null;
  master!: GainNode;
  sfx!: GainNode;
  reverbSend!: GainNode;
  buffers = new Map<BufName, AudioBuffer>();
  private rainSrc: AudioBufferSourceNode | null = null;
  private muffle!: BiquadFilterNode;
  volume = 0.8;

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.ratio.value = 4;
    this.muffle = ctx.createBiquadFilter();
    this.muffle.type = 'lowpass';
    this.muffle.frequency.value = 20000;
    this.master.connect(this.muffle).connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    const conv = ctx.createConvolver();
    conv.buffer = this.impulse(1.6, 2.6);
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.35;
    this.reverbSend.connect(conv).connect(this.master);
    this.generate();
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.ctx) this.master.gain.value = v;
  }

  setMuffled(m: boolean) {
    if (!this.ctx) return;
    this.muffle.frequency.setTargetAtTime(m ? 700 : 20000, this.ctx.currentTime, 0.08);
  }

  private impulse(seconds: number, decay: number) {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        // early reflections off containers + diffuse tail
        const early = i < ctx.sampleRate * 0.08 && Math.random() < 0.004 ? 0.8 : 0;
        d[i] = ((Math.random() * 2 - 1) * Math.pow(1 - t, decay) + early) * 0.5;
      }
    }
    return b;
  }

  private make(name: BufName, seconds: number, fn: (t: number, i: number, sr: number) => number, stereo = false) {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * seconds);
    const b = ctx.createBuffer(stereo ? 2 : 1, len, sr);
    for (let c = 0; c < b.numberOfChannels; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = fn(i / sr, i, sr);
    }
    // normalise
    let peak = 0;
    for (let c = 0; c < b.numberOfChannels; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(d[i]));
    }
    if (peak > 0)
      for (let c = 0; c < b.numberOfChannels; c++) {
        const d = b.getChannelData(c);
        for (let i = 0; i < len; i++) d[i] /= peak;
      }
    this.buffers.set(name, b);
  }

  private generate() {
    const rnd = () => Math.random() * 2 - 1;
    const TAU = Math.PI * 2;
    // simple one-pole filters as stateful closures
    const lp = (a: number) => {
      let y = 0;
      return (x: number) => (y += a * (x - y));
    };
    const hp = (a: number) => {
      let y = 0;
      let px = 0;
      return (x: number) => {
        y = a * (y + x - px);
        px = x;
        return y;
      };
    };

    // ---- Gunshots: crack + filtered body + pitch-dropping thump + depot tail, tuned per weapon
    const shot = (name: BufName, o: { len: number; crack: number; bodyA: number; bodyDecay: number; thumpF: number; thumpDecay: number; thump: number; tail: number; tailDecay: number; tailA: number; mech: number }) => {
      const f1 = lp(o.bodyA);
      const f2 = lp(o.tailA);
      const h = hp(0.97);
      let ph = 0;
      this.make(name, o.len, (t, _i, sr) => {
        const crack = t < o.crack ? rnd() * (1 - t / o.crack) : 0;
        const body = h(f1(rnd())) * Math.exp(-t * o.bodyDecay) * 0.9;
        const freq = o.thumpF * Math.exp(-t * 18) + 40;
        ph += (TAU * freq) / sr;
        const thump = Math.sin(ph) * Math.exp(-t * o.thumpDecay) * o.thump;
        const tail = f2(rnd()) * Math.exp(-t * o.tailDecay) * o.tail;
        const mech = t > 0.012 && t < 0.03 ? Math.sin(TAU * 3200 * t) * Math.exp(-(t - 0.012) * 300) * o.mech : 0;
        return crack * 1.4 + body + thump + tail + mech;
      });
    };
    shot('shotPistol', { len: 0.55, crack: 0.004, bodyA: 0.35, bodyDecay: 38, thumpF: 160, thumpDecay: 22, thump: 1.1, tail: 1.6, tailDecay: 7, tailA: 0.06, mech: 0.25 });
    shot('shotSmg', { len: 0.3, crack: 0.003, bodyA: 0.45, bodyDecay: 60, thumpF: 190, thumpDecay: 40, thump: 0.8, tail: 0.9, tailDecay: 14, tailA: 0.08, mech: 0.35 });
    shot('shotShotgun', { len: 1.0, crack: 0.008, bodyA: 0.18, bodyDecay: 18, thumpF: 110, thumpDecay: 9, thump: 1.8, tail: 2.4, tailDecay: 4, tailA: 0.04, mech: 0.1 });
    shot('shotRifle', { len: 0.6, crack: 0.003, bodyA: 0.5, bodyDecay: 30, thumpF: 140, thumpDecay: 20, thump: 1.2, tail: 1.8, tailDecay: 6, tailA: 0.07, mech: 0.2 });
    {
      // rocket launch: a whoosh with a low thump
      const f = lp(0.12);
      this.make('rocket', 1.2, (t) => f(rnd()) * Math.exp(-t * 2.2) * 1.6 + Math.sin(TAU * (70 - t * 30) * t) * Math.exp(-t * 7) * 1.2);
      // animals
      const g1 = lp(0.04);
      this.make('growl', 0.9, (t) => (g1(rnd()) * 0.8 + Math.sin(TAU * 85 * t + Math.sin(TAU * 7 * t) * 3) * 0.5) * Math.sin(Math.PI * Math.min(1, t / 0.9)) * 1.4);
      const g2 = lp(0.08);
      this.make('roar', 1.4, (t) => (g2(rnd()) * 0.9 + Math.sin(TAU * (140 - t * 50) * t + Math.sin(TAU * 11 * t) * 4) * 0.6) * Math.sin(Math.PI * Math.min(1, t / 1.4)) * 1.6);
      // coin extras: death sounds, mortar whistle, thunder, crate reveal
      this.make('trombone', 2.2, (t) => {
        const notes = [233, 220, 207, 185];
        const k = Math.min(3, Math.floor(t / 0.45));
        const f = notes[k] * (k === 3 ? 1 + Math.sin(TAU * 5 * t) * 0.02 : 1);
        const env = (k === 3 ? Math.exp(-(t - 1.35) * 1.4) : 1) * Math.min(1, (t % 0.45) * 30);
        let v = 0;
        for (let h = 1; h < 6; h++) v += Math.sin(TAU * f * h * t) / h;
        return v * env * 0.45;
      });
      this.make('scream', 1.3, (t) => (Math.sin(TAU * (900 - t * 420) * t + Math.sin(TAU * 7 * t) * 3) * 0.6 + rnd() * 0.15) * Math.sin(Math.PI * Math.min(1, t / 1.3)) * 0.9);
      this.make('robotdown', 1.6, (t) => Math.sign(Math.sin(TAU * Math.max(40, 420 - t * 260) * t)) * 0.25 * Math.exp(-t * 1.2));
      this.make('whistle', 1.6, (t) => Math.sin(TAU * (1800 - t * 900) * t) * 0.35 * Math.min(1, t * 3));
      this.make('thunder', 3.5, (t) => g2(rnd()) * (Math.exp(-t * 1.1) + Math.exp(-Math.abs(t - 0.4) * 6) * 0.8) * 2.2);
      this.make('ding', 1.2, (t) => (Math.sin(TAU * 1320 * t) + Math.sin(TAU * 1980 * t) / 2 + Math.sin(TAU * 2640 * t) / 3) * Math.exp(-t * 3.5) * 0.6);
    }
    shot('shotMarksman', { len: 1.5, crack: 0.005, bodyA: 0.55, bodyDecay: 22, thumpF: 120, thumpDecay: 10, thump: 1.6, tail: 2.6, tailDecay: 2.6, tailA: 0.05, mech: 0.1 });
    const metal = (freqs: number[], decay: number, noiseAmt: number) => (t: number) => {
      let s = 0;
      for (let k = 0; k < freqs.length; k++) s += Math.sin(TAU * freqs[k] * t) / (k + 1);
      return (s + rnd() * noiseAmt) * Math.exp(-t * decay);
    };
    this.make('dry', 0.08, metal([2400, 5100, 7300], 90, 0.6));
    this.make('magOut', 0.25, (t) => metal([1300, 2900, 4100], 40, 0.5)(t) + (t > 0.08 ? metal([900, 2100], 50, 0.3)(t - 0.08) * 0.5 : 0));
    this.make('magIn', 0.2, (t) => metal([1800, 3600, 5200], 55, 0.7)(t) + (t > 0.03 ? metal([2600, 4800], 80, 0.4)(t - 0.03) : 0));
    this.make('slide', 0.3, (t) => {
      const back = t < 0.07 ? rnd() * 0.25 * Math.sin((t / 0.07) * Math.PI) : 0;
      const snap = t > 0.12 ? metal([2100, 3900, 6100], 60, 0.9)(t - 0.12) : 0;
      return back + snap;
    });
    // ---- Hit tick: bright, short — satisfying confirmation
    this.make('hit', 0.09, (t) => (Math.sin(TAU * 1900 * t) * 0.8 + Math.sin(TAU * 3800 * t) * 0.3 + rnd() * 0.3 * Math.exp(-t * 200)) * Math.exp(-t * 55));
    // ---- Kill: crunchy pop + electric fizz
    {
      const f = lp(0.12);
      this.make('kill', 0.7, (t) => {
        const boom = f(rnd()) * Math.exp(-t * 7) * 2;
        const zap = Math.sign(Math.sin(TAU * (900 - t * 1100) * t)) * Math.exp(-t * 14) * 0.25;
        const crack = t < 0.01 ? rnd() : 0;
        return boom + zap + crack;
      });
    }
    {
      const f = lp(0.05);
      let ph = 0;
      this.make('heavyKill', 1.4, (t, _i, sr) => {
        ph += (TAU * (70 * Math.exp(-t * 3) + 30)) / sr;
        return f(rnd()) * Math.exp(-t * 3) * 2.5 + Math.sin(ph) * Math.exp(-t * 4) * 1.3 + (t < 0.015 ? rnd() : 0);
      });
    }
    {
      const f = lp(0.04);
      this.make('hurt', 0.35, (t) => f(rnd()) * Math.exp(-t * 12) * 2 + Math.sin(TAU * 90 * t) * Math.exp(-t * 15));
    }
    this.make('pickup', 0.55, (t) => {
      const notes = [660, 880, 1320];
      const idx = Math.min(2, Math.floor(t / 0.09));
      const lt = t - idx * 0.09;
      return Math.sin(TAU * notes[idx] * t) * Math.exp(-lt * 9) * 0.7;
    });
    this.make('beep', 0.18, (t) => Math.sign(Math.sin(TAU * 1400 * t)) * 0.4 * Math.exp(-t * 12));
    this.make('windup', 1.0, (t) => {
      const f = 300 + t * t * 1400;
      const gate = Math.sin(TAU * t * (6 + t * 14)) > 0 ? 1 : 0.2;
      return Math.sign(Math.sin(TAU * f * t)) * 0.35 * gate;
    });
    {
      const f = lp(0.2);
      this.make('charge', 0.8, (t) => f(rnd()) * Math.sin(Math.PI * Math.min(1, t / 0.8)) * 1.5 + Math.sin(TAU * (120 + t * 60) * t) * 0.3 * (1 - t));
    }
    this.make('clang', 0.9, metal([310, 523, 870, 1430], 6, 0.5));
    {
      const f = lp(0.25);
      this.make('swing', 0.28, (t) => f(rnd()) * Math.sin(Math.PI * Math.min(1, t / 0.28)) * 1.4);
      const g = lp(0.1);
      this.make('stab', 0.22, (t) => g(rnd()) * Math.exp(-t * 30) * 2 + Math.sin(TAU * 140 * t) * Math.exp(-t * 25));
      const w = lp(0.06);
      this.make('splash', 0.6, (t) => w(rnd()) * Math.exp(-t * 6) * (1 + Math.sin(TAU * 7 * t) * 0.4));
    }
    this.make('coin', 0.5, (t) => Math.sin(TAU * 1975 * t) * Math.exp(-t * 9) * 0.6 + (t > 0.09 ? Math.sin(TAU * 2637 * t) * Math.exp(-(t - 0.09) * 8) * 0.6 : 0));
    {
      const f = lp(0.08);
      this.make('step', 0.12, (t) => f(rnd()) * Math.exp(-t * 45) * 1.5 + rnd() * 0.15 * Math.exp(-t * 80));
    }
    {
      const f = lp(0.05);
      this.make('land', 0.25, (t) => f(rnd()) * Math.exp(-t * 20) * 2 + Math.sin(TAU * 70 * t) * Math.exp(-t * 25));
    }
    this.make('alarm', 0.6, (t) => Math.sin(TAU * (t % 0.3 < 0.15 ? 980 : 740) * t) * 0.6 * Math.min(1, (0.6 - t) * 10));
    this.make('waveStart', 1.6, (t) => {
      const f = 400 + Math.sin(TAU * t * 1.25) * 220;
      return Math.sin(TAU * f * t) * 0.5 * Math.sin(Math.PI * (t / 1.6));
    });
    this.make('waveClear', 1.0, (t) => {
      const notes = [523, 659, 784, 1047];
      let s = 0;
      for (let k = 0; k < 4; k++) if (t > k * 0.1) s += Math.sin(TAU * notes[k] * t) * Math.exp(-(t - k * 0.1) * 4);
      return s * 0.3;
    });
    this.make('pump', 0.45, (t) => (t < 0.18 ? metal([900, 1700, 2600], 30, 0.8)(t) : 0) + (t > 0.22 ? metal([1300, 2400, 3900], 45, 0.9)(t - 0.22) : 0));
    this.make('bolt', 0.6, (t) => metal([1500, 2900], 40, 0.6)(t) + (t > 0.18 ? metal([1100, 2300, 3700], 35, 0.7)(t - 0.18) : 0) + (t > 0.36 ? metal([1800, 3300], 60, 0.8)(t - 0.36) : 0));
    this.make('switch', 0.2, (t) => metal([700, 1600], 40, 0.9)(t) * 0.6 + (t > 0.09 ? metal([2100, 3400], 70, 0.5)(t - 0.09) : 0));
    this.make('pin', 0.25, (t) => metal([3900, 6100], 50, 0.3)(t) + (t > 0.1 ? metal([2600], 30, 0.2)(t - 0.1) * 0.5 : 0));
    this.make('grenadeBounce', 0.15, metal([1900, 3300], 60, 0.4));
    {
      const f = lp(0.04);
      const f2 = lp(0.2);
      let ph = 0;
      this.make('grenadeBoom', 2.2, (t, _i, sr) => {
        ph += (TAU * (55 * Math.exp(-t * 2) + 25)) / sr;
        return f(rnd()) * Math.exp(-t * 2.2) * 3 + f2(rnd()) * Math.exp(-t * 9) * 1.5 + Math.sin(ph) * Math.exp(-t * 3) * 1.6 + (t < 0.02 ? rnd() * 1.5 : 0);
      });
    }
    {
      const f = lp(0.1);
      this.make('robotStep', 0.18, (t) => f(rnd()) * Math.exp(-t * 35) * 1.2 + metal([420, 880], 30, 0.2)(t) * 0.5);
    }
    this.make('laserCharge', 0.8, (t) => Math.sin(TAU * (500 + t * 1800) * t) * 0.4 * Math.min(1, t * 8) + Math.sign(Math.sin(TAU * 60 * t)) * 0.05);
    this.make('boltZap', 0.25, (t) => (Math.sign(Math.sin(TAU * (1800 - t * 5000) * t)) * 0.5 + rnd() * 0.3) * Math.exp(-t * 18));
    this.make('boltHit', 0.15, (t) => rnd() * Math.exp(-t * 40) + Math.sin(TAU * 2400 * t) * Math.exp(-t * 30) * 0.4);
    {
      const f = lp(0.08);
      this.make('robotDie', 1.2, (t) => f(rnd()) * Math.exp(-t * 4) * 2 + Math.sign(Math.sin(TAU * (400 - t * 300) * t)) * Math.exp(-t * 3) * 0.3 + metal([310, 740], 6, 0.3)(t) * 0.5);
    }
    this.make('headshot', 0.18, (t) => (Math.sin(TAU * 2600 * t) * 0.7 + Math.sin(TAU * 5200 * t) * 0.3) * Math.exp(-t * 28) + (t > 0.05 ? Math.sin(TAU * 3400 * t) * Math.exp(-(t - 0.05) * 30) * 0.5 : 0));
    this.make('pickupAmmo', 0.4, (t) => metal([900, 1800], 20, 0.4)(t) * 0.7 + (t > 0.12 ? Math.sin(TAU * 1320 * t) * Math.exp(-(t - 0.12) * 10) * 0.5 : 0));
    {
      const f1 = lp(0.25);
      const h = hp(0.9);
      this.make(
        'rain',
        4.0,
        (t) => {
          const drop = Math.random() < 0.002 ? rnd() * 2 : 0;
          const fade = Math.min(1, t * 4, (4 - t) * 4);
          return (h(f1(rnd())) * 0.6 + drop) * (0.6 + 0.4 * fade);
        },
        true,
      );
    }
  }

  play(name: BufName, opts: { volume?: number; rate?: number; pos?: THREE.Vector3; reverb?: number; detune?: number } = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    const buf = this.buffers.get(name);
    if (!buf) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = (opts.rate ?? 1) * (1 + (opts.detune ?? 0) * (Math.random() * 2 - 1));
    const g = ctx.createGain();
    g.gain.value = opts.volume ?? 1;
    let node: AudioNode = src.connect(g);
    if (opts.pos) {
      const p = ctx.createPanner();
      p.panningModel = 'HRTF';
      p.distanceModel = 'inverse';
      p.refDistance = 3;
      p.rolloffFactor = 1.1;
      p.positionX.value = opts.pos.x;
      p.positionY.value = opts.pos.y;
      p.positionZ.value = opts.pos.z;
      node = node.connect(p);
    }
    node.connect(this.sfx);
    if (opts.reverb) {
      const s = ctx.createGain();
      s.gain.value = opts.reverb;
      node.connect(s).connect(this.reverbSend);
    }
    src.start();
  }

  startRain() {
    const ctx = this.ctx;
    if (!ctx || this.rainSrc) return;
    const src = ctx.createBufferSource();
    src.buffer = this.buffers.get('rain')!;
    src.loop = true;
    const g = ctx.createGain();
    g.gain.value = 0.09;
    src.connect(g).connect(this.master);
    src.start();
    this.rainSrc = src;
  }

  createHum(freq: number, type: OscillatorType, vol: number): HumHandle | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = freq * 4;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(vol, ctx.currentTime, 0.3);
    const panner = ctx.createPanner();
    panner.panningModel = 'equalpower';
    panner.distanceModel = 'inverse';
    panner.refDistance = 2;
    panner.rolloffFactor = 1.3;
    osc.connect(f).connect(gain).connect(panner).connect(this.sfx);
    osc.start();
    return { osc, gain, panner, base: freq };
  }

  updateHum(h: HumHandle | null, pos: THREE.Vector3, pitchMul: number) {
    if (!h || !this.ctx) return;
    const t = this.ctx.currentTime;
    h.panner.positionX.setTargetAtTime(pos.x, t, 0.03);
    h.panner.positionY.setTargetAtTime(pos.y, t, 0.03);
    h.panner.positionZ.setTargetAtTime(pos.z, t, 0.03);
    h.osc.frequency.setTargetAtTime(h.base * pitchMul, t, 0.05);
  }

  stopHum(h: HumHandle | null) {
    if (!h || !this.ctx) return;
    const t = this.ctx.currentTime;
    h.gain.gain.setTargetAtTime(0, t, 0.05);
    h.osc.stop(t + 0.3);
  }

  updateListener(cam: THREE.Camera) {
    const ctx = this.ctx;
    if (!ctx) return;
    const l = ctx.listener;
    const p = new THREE.Vector3();
    const f = new THREE.Vector3();
    cam.getWorldPosition(p);
    cam.getWorldDirection(f);
    if (l.positionX) {
      const t = ctx.currentTime;
      l.positionX.setValueAtTime(p.x, t);
      l.positionY.setValueAtTime(p.y, t);
      l.positionZ.setValueAtTime(p.z, t);
      l.forwardX.setValueAtTime(f.x, t);
      l.forwardY.setValueAtTime(f.y, t);
      l.forwardZ.setValueAtTime(f.z, t);
      l.upX.setValueAtTime(0, t);
      l.upY.setValueAtTime(1, t);
      l.upZ.setValueAtTime(0, t);
    } else {
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(f.x, f.y, f.z, 0, 1, 0);
    }
  }

  suspend() {
    void this.ctx?.suspend();
  }
  resume() {
    void this.ctx?.resume();
  }
}
