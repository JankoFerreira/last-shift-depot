import * as THREE from 'three';

// All sounds are synthesised into AudioBuffers at startup (shipped as code,
// no downloads). A short generated impulse response gives the depot some space.

type BufName =
  | 'shot'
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

    // ---- Pistol shot: sharp crack + body + low thump + short tail
    {
      const f1 = lp(0.35);
      const f2 = lp(0.06);
      const h = hp(0.97);
      let ph = 0;
      this.make('shot', 0.55, (t, _i, sr) => {
        const crack = t < 0.004 ? rnd() * (1 - t / 0.004) : 0;
        const body = h(f1(rnd())) * Math.exp(-t * 38) * 0.9;
        const freq = 160 * Math.exp(-t * 18) + 45;
        ph += (TAU * freq) / sr;
        const thump = Math.sin(ph) * Math.exp(-t * 22) * 1.1;
        const tail = f2(rnd()) * Math.exp(-t * 7) * 1.6;
        const mech = t > 0.012 && t < 0.03 ? Math.sin(TAU * 3200 * t) * Math.exp(-(t - 0.012) * 300) * 0.25 : 0;
        return crack * 1.4 + body + thump + tail + mech;
      });
    }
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
