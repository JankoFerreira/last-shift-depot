import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { World, Gate } from './World';
import { Player, PLAYER } from './Player';
import { Viewmodel } from './Viewmodel';
import { EnemyManager, Drone } from './Enemies';
import { RobotManager, Robot } from './Robots';
import { Grenades, GRENADE_DAMAGE, GRENADE_RADIUS } from './Grenades';
import { Effects } from './Effects';
import { AudioEngine } from './Audio';
import { Input } from './Input';
import { rayBox } from './physics';
import { ARENAS } from './arenas';
import { DIFFICULTIES, Difficulty, DifficultyId } from './difficulty';
import { WeaponId, PRIMARIES } from './weapons';

export type GameState = 'menu' | 'playing' | 'paused' | 'intermission' | 'victory' | 'gameover';
type SpawnType = 'rusher' | 'heavy' | 'robot';

export interface HudState {
  state: GameState;
  health: number;
  ammo: number;
  magSize: number;
  reloading: boolean;
  weaponId: WeaponId;
  weaponName: string;
  weaponModel: string;
  slots: WeaponId[];
  slot: number;
  grenades: number;
  maxGrenades: number;
  arena: number;
  arenaName: string;
  totalArenas: number;
  wave: number;
  totalWaves: number;
  remaining: number;
  score: number;
  best: number;
  newBest: boolean;
  difficulty: DifficultyId;
  banner: string;
  bannerSub: string;
  shots: number;
  hits: number;
  kills: number;
  headshots: number;
  accuracy: number;
  finalScore: number;
  lockFallback: boolean;
  lockRetry: boolean;
  ctrlCrouch: boolean;
  scoped: boolean;
  aiming: boolean;
  crouched: boolean;
  popup: string;
  popupId: number;
  timeSurvived: number;
  nextArenaName: string;
}

export interface HudDom {
  hitmarker: HTMLElement;
  vignette: HTMLElement;
  damageDir: HTMLElement;
  medkit: HTMLElement;
  threats: HTMLElement;
  crosshair: HTMLElement;
  scope: HTMLElement;
}

const BREATHER = 6;
const MAX_GRENADES = 4;
const SENS_KEY = 'lastShift.sensitivity';
const PREFS_KEY = 'lastShift.prefs';
const bestKey = (d: DifficultyId) => `lastShift.best.${d}`;

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer;
  private mainPass: RenderPass;
  world!: World;
  player = new Player();
  vm: Viewmodel;
  enemies!: EnemyManager;
  robots!: RobotManager;
  grenadeSys!: Grenades;
  effects!: Effects;
  audio = new AudioEngine();
  input: Input;
  state: GameState = 'menu';
  testMode: boolean;
  debug = { freezeEnemies: false, freezeWaves: false, invulnerable: false };
  diff: Difficulty = DIFFICULTIES.moderate;
  primary: WeaponId = 'rifle';
  fullscreenPref = true;

  // run state
  arena = 0;
  wave = 0;
  phase: 'active' | 'breather' | 'cleared' = 'active';
  phaseT = 0;
  queue: SpawnType[] = [];
  pending: { type: SpawnType; gate: Gate; t: number }[] = [];
  spawnT = 0;
  lastGate = -1;
  score = 0;
  shots = 0;
  hits = 0;
  kills = 0;
  headshots = 0;
  time = 0;
  runTime = 0;
  grenades = 3;
  medkitActive = true;
  medkitT = 0;
  ammoActive = true;
  ammoT = 0;
  invulnT = 0;
  hurtFx = 0;
  dying = false;
  endT = 0;
  banner = '';
  bannerSub = '';
  bannerT = 0;
  popup = '';
  popupId = 0;
  finalScore = 0;
  best = 0;
  newBest = false;
  lockFallback = false;
  locked = false;
  everLocked = false;
  lockRetry = false;
  pausedAt = 0;
  private throwPending = -1;
  private listeners = new Set<(s: HudState) => void>();
  private lastHud = '';
  private raf = 0;
  private clock = new THREE.Clock();
  private muzzleLight!: THREE.PointLight;
  private muzzleFresh = false;
  private dom: HudDom | null = null;
  private tmpV = new THREE.Vector3();
  private tmpN = new THREE.Vector3();
  private threatEls: HTMLElement[] = [];
  private shake = 0;
  private baseFov = 75;

  constructor(private container: HTMLElement) {
    this.testMode = new URLSearchParams(location.search).has('test');
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';

    const aspect = container.clientWidth / container.clientHeight;
    this.camera = new THREE.PerspectiveCamera(this.baseFov, aspect, 0.05, 240);
    this.vm = new Viewmodel(aspect);
    this.vm.onSound = (n) => this.audio.play(n, { volume: n === 'switch' ? 0.5 : 0.7 });
    this.vm.onReloadDone = () => this.emit(true);
    this.vm.onSwitch = () => this.emit(true);

    this.composer = new EffectComposer(this.renderer);
    this.mainPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.mainPass);
    const vmPass = new RenderPass(this.vm.scene, this.vm.camera);
    vmPass.clear = false;
    vmPass.clearDepth = true;
    this.composer.addPass(vmPass);
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(container.clientWidth, container.clientHeight), 0.45, 0.45, 0.9));
    this.composer.addPass(new OutputPass());

    this.input = new Input(this.renderer.domElement);
    this.input.enabled = false;
    this.input.lookActive = () => this.locked || this.lockFallback || this.testMode;
    this.input.onEscape = () => {
      if (this.state === 'playing') this.pause();
      else if (this.state === 'paused' && (this.testMode || this.lockFallback || this.input.ctrlCrouch) && performance.now() - this.pausedAt > 250) this.resume();
    };

    this.player.events = {
      onStep: () => this.audio.play('step', { volume: this.player.crouched ? 0.1 : 0.22, detune: 0.15 }),
      onLand: (impact) => this.audio.play('land', { volume: Math.min(0.6, impact * 0.05) }),
      onJump: () => this.audio.play('step', { volume: 0.18, rate: 0.8 }),
      onSlide: () => this.audio.play('land', { volume: 0.4, rate: 0.6 }),
    };

    try {
      const sens = Number(localStorage.getItem(SENS_KEY));
      if (sens > 0) this.player.sensitivity = sens;
      const prefs = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
      if (prefs.diff && DIFFICULTIES[prefs.diff as DifficultyId]) this.diff = DIFFICULTIES[prefs.diff as DifficultyId];
      if (prefs.primary && PRIMARIES.includes(prefs.primary)) this.primary = prefs.primary;
      if (typeof prefs.fullscreen === 'boolean') this.fullscreenPref = prefs.fullscreen;
    } catch {
      /* storage blocked */
    }
    this.best = this.readBest(this.diff.id);

    document.addEventListener('pointerlockchange', this.onLockChange);
    document.addEventListener('pointerlockerror', this.onLockError);
    document.addEventListener('fullscreenchange', this.onFullscreenChange);
    window.addEventListener('resize', this.onResize);
    this.loadArena(0);
    this.onResize();
    this.player.reset(this.world.playerStart, this.world.playerYaw);
    this.loop();
    (window as unknown as { __lastShift: Game }).__lastShift = this;
  }

  attachDom(dom: HudDom) {
    this.dom = dom;
  }

  subscribe(fn: (s: HudState) => void) {
    this.listeners.add(fn);
    fn(this.hudState());
    return () => this.listeners.delete(fn);
  }

  setSensitivity(v: number) {
    this.player.sensitivity = v;
    try {
      localStorage.setItem(SENS_KEY, String(v));
    } catch {
      /* ignore */
    }
  }

  setDifficulty(id: DifficultyId) {
    this.diff = DIFFICULTIES[id];
    this.best = this.readBest(id);
    this.savePrefs();
    this.emit(true);
  }

  setPrimary(id: WeaponId) {
    this.primary = id;
    this.savePrefs();
    this.emit(true);
  }

  setFullscreenPref(v: boolean) {
    this.fullscreenPref = v;
    this.savePrefs();
    this.emit(true);
  }

  private savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ diff: this.diff.id, primary: this.primary, fullscreen: this.fullscreenPref }));
    } catch {
      /* ignore */
    }
  }

  private readBest(id: DifficultyId) {
    try {
      return Number(localStorage.getItem(bestKey(id)) || 0) || 0;
    } catch {
      return 0;
    }
  }

  // ---------------------------------------------------------------- arenas
  private loadArena(index: number) {
    const old = this.world;
    if (old) {
      this.enemies.clear();
      this.robots.clear();
      this.grenadeSys.clear();
      old.dispose();
    }
    this.arena = index;
    this.scene = new THREE.Scene();
    this.scene.add(this.camera);
    this.mainPass.scene = this.scene;
    this.world = new World(this.scene, this.renderer, ARENAS[index]);
    this.vm.scene.environment = this.scene.environment;
    this.vm.scene.environmentIntensity = 0.9;
    this.effects = new Effects(this.scene);
    this.enemies = new EnemyManager(this.scene, this.audio, this.effects, this.diff, this.world.half);
    this.enemies.onKill = (d, counter) => this.onDroneKill(d, counter);
    this.robots = new RobotManager(this.scene, this.world, this.audio, this.effects, this.diff);
    this.robots.onKill = (r, head) => this.onRobotKill(r, head);
    this.grenadeSys = new Grenades(this.scene, this.audio, this.effects);
    this.grenadeSys.onExplode = (p) => this.onGrenade(p);
    this.muzzleLight = new THREE.PointLight(0xffb060, 0, 14, 1.6);
    this.scene.add(this.muzzleLight);
    this.medkitActive = true;
    this.ammoActive = true;
    this.onResize();
  }

  // ---------------------------------------------------------------- flow
  start(diff?: DifficultyId, primary?: WeaponId) {
    if (diff) this.diff = DIFFICULTIES[diff];
    if (primary) this.primary = primary;
    this.savePrefs();
    this.best = this.readBest(this.diff.id);
    this.audio.init();
    this.audio.startRain();
    this.audio.resume();
    this.audio.setMuffled(false);
    this.loadArena(0);
    this.vm.setLoadout(this.primary);
    this.score = this.shots = this.hits = this.kills = this.headshots = 0;
    this.runTime = 0;
    this.grenades = 3;
    this.newBest = false;
    this.finalScore = 0;
    this.enterArena();
    this.requestLock();
    this.requestFullscreen();
    this.emit(true);
  }

  private enterArena() {
    this.effects.clear();
    this.player.reset(this.world.playerStart, this.world.playerYaw);
    this.vm.reset();
    this.medkitT = this.ammoT = 0;
    this.invulnT = 0;
    this.hurtFx = 0;
    this.dying = false;
    this.endT = 0;
    this.pending = [];
    this.lastGate = -1;
    this.throwPending = -1;
    this.startWave(0);
    this.state = 'playing';
    this.input.reset();
    this.input.enabled = true;
  }

  restart() {
    this.start();
  }

  /** Called from the armory screen between arenas. */
  continueToNextArena(primary?: WeaponId) {
    if (this.state !== 'intermission') return;
    if (primary) this.primary = primary;
    this.savePrefs();
    const keep = { ...this.vm.ammo };
    this.loadArena(this.arena + 1);
    this.vm.setLoadout(this.primary);
    void keep;
    this.grenades = Math.max(this.grenades, 2);
    this.audio.resume();
    this.audio.setMuffled(false);
    this.enterArena();
    this.requestLock();
    this.requestFullscreen();
    this.emit(true);
  }

  pause() {
    if (this.state !== 'playing' || this.dying) return;
    this.state = 'paused';
    this.pausedAt = performance.now();
    this.input.enabled = false;
    this.input.reset();
    this.audio.setMuffled(true);
    this.audio.suspend();
    if (document.pointerLockElement) document.exitPointerLock();
    this.emit(true);
  }

  resume() {
    if (this.state !== 'paused') return;
    this.audio.resume();
    this.audio.setMuffled(false);
    this.state = 'playing';
    this.input.reset();
    this.input.enabled = true;
    this.clock.getDelta();
    this.requestLock();
    this.requestFullscreen();
    this.emit(true);
  }

  quitToMenu() {
    this.enemies.clear();
    this.robots.clear();
    this.grenadeSys.clear();
    this.effects.clear();
    if (this.arena !== 0) this.loadArena(0);
    this.state = 'menu';
    this.input.enabled = false;
    if (document.pointerLockElement) document.exitPointerLock();
    this.exitFullscreen();
    this.audio.setMuffled(false);
    this.audio.resume();
    this.emit(true);
  }

  private requestLock() {
    if (this.testMode) return;
    const el = this.renderer.domElement as HTMLCanvasElement & { requestPointerLock: (o?: unknown) => Promise<void> | void };
    try {
      const r = el.requestPointerLock();
      if (r && typeof (r as Promise<void>).catch === 'function') (r as Promise<void>).catch(() => this.onLockError());
    } catch {
      this.onLockError();
    }
  }

  /** Fullscreen + Keyboard Lock lets Ctrl be used for crouch without Ctrl+W closing the tab. */
  private requestFullscreen() {
    if (this.testMode || !this.fullscreenPref) return;
    const el = document.documentElement;
    const lockKeys = () => {
      const kb = (navigator as unknown as { keyboard?: { lock?: (keys?: string[]) => Promise<void> } }).keyboard;
      if (kb?.lock)
        kb
          .lock()
          .then(() => {
            this.input.ctrlCrouch = true;
            this.emit(true);
          })
          .catch(() => {});
    };
    if (document.fullscreenElement) {
      lockKeys();
      return;
    }
    if (!el.requestFullscreen) return;
    el.requestFullscreen({ navigationUI: 'hide' })
      .then(lockKeys)
      .catch(() => {});
  }

  private exitFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }

  private onFullscreenChange = () => {
    if (!document.fullscreenElement) {
      this.input.ctrlCrouch = false;
      const kb = (navigator as unknown as { keyboard?: { unlock?: () => void } }).keyboard;
      kb?.unlock?.();
      this.emit(true);
    }
  };

  private onLockChange = () => {
    this.locked = document.pointerLockElement === this.renderer.domElement;
    if (this.locked) {
      this.lockFallback = false;
      this.everLocked = true;
      if (this.lockRetry) {
        this.lockRetry = false;
        this.emit(true);
      }
    }
    if (!this.locked && this.state === 'playing' && !this.dying && !this.lockFallback) this.pause();
  };

  private onLockError = () => {
    if (this.state !== 'playing') return;
    if (this.everLocked) {
      this.lockRetry = true;
      this.pause();
      return;
    }
    this.lockFallback = true;
    this.emit(true);
  };

  private onResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.vm.setAspect(w / h);
    const scale = (h * this.renderer.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(this.baseFov / 2)));
    this.effects?.setPointScale(scale);
  };

  // ---------------------------------------------------------------- waves
  get waves() {
    return ARENAS[this.arena].waves;
  }

  private startWave(i: number) {
    this.wave = i;
    this.phase = 'active';
    const def = this.waves[i];
    const n = (v: number) => (v > 0 ? Math.max(1, Math.round(v * this.diff.count)) : 0);
    const q: SpawnType[] = [];
    for (let k = 0; k < n(def.rushers); k++) q.push('rusher');
    const insert = (type: SpawnType, count: number) => {
      for (let k = 0; k < count; k++) {
        const at = Math.min(q.length, 2 + Math.floor(((k + 1) * q.length) / (count + 1)));
        q.splice(at, 0, type);
      }
    };
    insert('heavy', n(def.heavies));
    insert('robot', n(def.robots));
    this.queue = q;
    this.spawnT = i === 0 ? 0.15 : 0.8;
    const title = i === 0 ? ARENAS[this.arena].name.toUpperCase() : `WAVE ${i + 1}`;
    const sub = i === 0 ? `Wave 1 of ${this.waves.length} · ${def.tip}` : def.tip;
    this.showBanner(title, sub, i === 0 ? 3 : 3.2);
    if (i > 0) this.audio.play('waveStart', { volume: 0.35 });
  }

  private showBanner(title: string, sub: string, t: number) {
    this.banner = title;
    this.bannerSub = sub;
    this.bannerT = t;
  }

  private pickGate(): number {
    const gates = this.world.gates;
    if (this.lastGate === -1) return 0;
    let idx = Math.floor(Math.random() * gates.length);
    if (idx === this.lastGate && Math.random() < 0.7) idx = (idx + 1) % gates.length;
    return idx;
  }

  private updateWaves(dt: number) {
    const def = this.waves[this.wave];
    const maxAlive = Math.round(def.maxAlive * Math.min(1.3, this.diff.count));
    if (this.phase === 'active') {
      this.spawnT -= dt;
      if (this.spawnT <= 0 && this.queue.length > 0 && this.enemies.aliveCount + this.robots.aliveCount + this.pending.length < maxAlive) {
        const gi = this.pickGate();
        this.lastGate = gi;
        const gate = this.world.gates[gi];
        const first = this.arena === 0 && this.wave === 0 && this.kills === 0 && this.pending.length === 0 && this.enemies.aliveCount === 0;
        const warn = first ? 1.0 : 1.4;
        this.world.warnGate(gate, warn + (this.queue[0] === 'robot' ? 0.6 : 0));
        this.audio.play('alarm', { pos: gate.entry, volume: 0.9 });
        this.pending.push({ type: this.queue.shift()!, gate, t: warn });
        this.spawnT = def.interval;
      }
      for (const p of [...this.pending]) {
        p.t -= dt;
        if (p.t <= 0) {
          if (p.type === 'robot') this.robots.spawn(p.gate.groundSpawn, p.gate.groundEntry);
          else this.enemies.spawn(p.type, p.gate.spawn, p.gate.entry, this.wave + 1 + this.arena);
          this.pending.splice(this.pending.indexOf(p), 1);
        }
      }
      if (this.queue.length === 0 && this.pending.length === 0 && this.enemies.aliveCount === 0 && this.robots.aliveCount === 0) {
        const bonus = Math.round(250 * (this.wave + 1) * this.diff.scoreMul);
        this.score += bonus;
        if (this.wave === this.waves.length - 1) {
          const arenaBonus = Math.round(1000 * (this.arena + 1) * this.diff.scoreMul);
          this.score += arenaBonus;
          this.phase = 'cleared';
          this.phaseT = 2.2;
          this.audio.play('waveClear', { volume: 0.6 });
          const last = this.arena === ARENAS.length - 1;
          this.showBanner(last ? 'ALL ARENAS CLEARED' : 'ARENA CLEARED', `+${bonus + arenaBonus}`, 2.4);
          if (last) this.finish(true);
        } else {
          this.phase = 'breather';
          this.phaseT = BREATHER;
          const heal = this.diff.waveHeal;
          this.player.health = Math.min(PLAYER.maxHealth, this.player.health + heal);
          this.grenades = Math.min(MAX_GRENADES, this.grenades + 1);
          this.audio.play('waveClear', { volume: 0.5 });
          this.showBanner(`WAVE ${this.wave + 1} CLEARED`, `+${bonus}${heal ? `  ·  +${heal} health` : ''}  ·  +1 grenade`, 2.5);
        }
      }
    } else if (this.phase === 'breather') {
      this.phaseT -= dt;
      if (this.bannerT <= 0) this.showBanner('', `Next wave in ${Math.ceil(this.phaseT)}`, 0.2);
      if (this.phaseT <= 0) this.startWave(this.wave + 1);
    } else if (this.phase === 'cleared' && this.arena < ARENAS.length - 1) {
      this.phaseT -= dt;
      if (this.phaseT <= 0) this.toIntermission();
    }
  }

  private toIntermission() {
    this.state = 'intermission';
    this.input.enabled = false;
    this.input.reset();
    this.vm.refill();
    this.player.health = Math.min(PLAYER.maxHealth, this.player.health + 25);
    if (document.pointerLockElement) document.exitPointerLock();
    this.emit(true);
  }

  get remaining() {
    return this.queue.length + this.pending.length + this.enemies.aliveCount + this.robots.aliveCount;
  }

  // ---------------------------------------------------------------- combat
  private fire(pressed: boolean, held: boolean) {
    const res = this.vm.trigger(pressed, held);
    if (res === 'empty') {
      this.audio.play('dry', { volume: 0.6 });
      this.vm.startReload();
      this.emit(true);
      return;
    }
    if (res !== 'fired') return;
    const def = this.vm.def;
    this.shots++;
    this.audio.play(def.sound, { volume: def.id === 'smg' ? 0.7 : 0.9, reverb: def.id === 'marksman' ? 0.9 : 0.55, detune: 0.03 });
    const adsK = 1 - this.vm.adsT * 0.45;
    this.player.kick(def.recoilPitch * adsK, (Math.random() - 0.5) * def.recoilYaw * 2);

    const origin = this.camera.getWorldPosition(new THREE.Vector3());
    const fwd = this.camera.getWorldDirection(new THREE.Vector3());
    const right = new THREE.Vector3().crossVectors(fwd, this.camera.up).normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
    const speed01 = Math.min(1, Math.hypot(this.player.vel.x, this.player.vel.z) / PLAYER.sprint);
    const spread = this.vm.spread(speed01, this.player.grounded, this.player.crouched);
    const muzzle = this.camera.localToWorld(this.vm.muzzleWorld.clone());
    this.muzzleLight.position.copy(muzzle);
    this.muzzleLight.intensity = 30 * Math.min(1.6, def.flashScale);
    this.muzzleFresh = true;

    let anyHit = false;
    let anyKill = false;
    let anyHead = false;
    for (let pI = 0; pI < def.pellets; pI++) {
      // random point in a cone
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * spread;
      const dir = fwd.clone().addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
      let worldT = def.range;
      const normal = new THREE.Vector3(0, 1, 0);
      let groundHit = false;
      if (dir.y < -1e-4) {
        const tg = -origin.y / dir.y;
        if (tg < worldT) {
          worldT = tg;
          groundHit = true;
        }
      }
      for (const c of this.world.colliders) {
        if (c.playerOnly) continue;
        const t = rayBox(origin, dir, c, worldT, this.tmpN);
        if (t >= 0 && t < worldT) {
          worldT = t;
          normal.copy(this.tmpN);
          groundHit = false;
        }
      }
      if (groundHit) normal.set(0, 1, 0);
      const dHit = this.enemies.raycast(origin, dir, worldT);
      const rHit = this.robots.raycast(origin, dir, dHit ? dHit.dist : worldT);
      // damage falloff beyond 40% of range
      const falloff = (dist: number) => (dist > def.range * 0.4 ? Math.max(0.35, 1 - (dist - def.range * 0.4) / (def.range * 0.6)) : 1);
      let endDist = worldT;
      if (rHit) {
        endDist = rHit.dist;
        const point = origin.clone().addScaledVector(dir, rHit.dist);
        const killed = this.robots.damage(rHit.robot, def.damage * falloff(rHit.dist), point, rHit.head);
        anyHit = true;
        anyKill ||= killed;
        anyHead ||= rHit.head;
      } else if (dHit) {
        endDist = dHit.dist;
        const point = origin.clone().addScaledVector(dir, dHit.dist);
        const killed = this.enemies.damage(dHit.drone, def.damage * falloff(dHit.dist), point);
        anyHit = true;
        anyKill ||= killed;
      } else if (worldT < def.range) {
        const point = origin.clone().addScaledVector(dir, worldT);
        if (pI < 4) this.effects.impact(point, normal);
      }
      if (pI < 3) this.effects.tracer(muzzle, origin.clone().addScaledVector(dir, Math.min(endDist, def.range)));
    }
    if (anyHit) {
      this.hits++;
      if (anyHead) {
        this.headshots++;
        this.audio.play('headshot', { volume: 0.8 });
      }
      this.audio.play('hit', { volume: anyKill ? 0.9 : 0.7, rate: anyKill ? 0.8 : 1 });
      this.showHitmarker(anyKill, anyHead);
    }
    this.emit(true);
  }

  private showHitmarker(kill: boolean, head: boolean) {
    const el = this.dom?.hitmarker;
    if (!el) return;
    el.classList.remove('show', 'kill', 'head');
    void el.offsetWidth;
    el.classList.add('show');
    if (kill) el.classList.add('kill');
    if (head) el.classList.add('head');
  }

  private award(pts: number, text: string) {
    const p = Math.round(pts * this.diff.scoreMul);
    this.score += p;
    this.popup = text.replace('#', String(p));
    this.popupId++;
  }

  private onDroneKill(d: Drone, counter: boolean) {
    this.kills++;
    if (d.type === 'heavy') this.award(counter ? 450 : 300, counter ? 'COUNTER +#' : '+#');
    else this.award(100, '+#');
  }

  private onRobotKill(_r: Robot, head: boolean) {
    this.kills++;
    this.award(head ? 350 : 250, head ? 'HEADSHOT +#' : '+#');
  }

  private throwGrenade() {
    if (this.grenades <= 0 || this.vm.busy) return;
    if (!this.vm.throwGrenade()) return;
    this.grenades--;
    this.throwPending = 0.18;
    this.emit(true);
  }

  private onGrenade(p: THREE.Vector3) {
    this.enemies.blast(p, GRENADE_RADIUS, GRENADE_DAMAGE * 0.75);
    this.robots.blast(p, GRENADE_RADIUS, GRENADE_DAMAGE);
    const pl = new THREE.Vector3(this.player.pos.x, this.player.pos.y + 0.9, this.player.pos.z);
    const d = pl.distanceTo(p);
    this.shake = Math.max(this.shake, Math.max(0, 1 - d / 22) * 0.6);
    if (d < GRENADE_RADIUS) {
      const dmg = 55 * (1 - d / GRENADE_RADIUS) * Math.max(0.5, this.diff.enemyDamage * 0.75);
      const knock = pl.clone().sub(p).normalize().multiplyScalar(6 * (1 - d / GRENADE_RADIUS));
      this.invulnT = 0;
      this.onPlayerHit(dmg, p, knock.setY(3));
    }
  }

  private onPlayerHit(dmg: number, from: THREE.Vector3, knock: THREE.Vector3) {
    if (this.invulnT > 0 || this.dying || this.state !== 'playing') return;
    if (!this.debug.invulnerable) this.player.health = Math.max(0, this.player.health - dmg);
    this.invulnT = 0.25;
    this.hurtFx = Math.min(1, this.hurtFx + dmg / 30 + 0.3);
    this.player.vel.x += knock.x * 0.6;
    this.player.vel.z += knock.z * 0.6;
    if (knock.y > 0 && this.player.grounded) this.player.vel.y = Math.min(5, knock.y * 0.6);
    const dx = from.x - this.player.pos.x;
    const dz = from.z - this.player.pos.z;
    const ang = Math.atan2(dx, -dz) + this.player.yaw;
    const side = Math.sin(ang) >= 0 ? 1 : -1;
    this.player.hurtShake(-side);
    if (this.dom) {
      this.dom.damageDir.style.transform = `translate(-50%,-50%) rotate(${ang}rad)`;
      this.dom.damageDir.style.opacity = '1';
    }
    this.audio.play('hurt', { volume: 0.8 });
    if (this.player.health <= 0) this.die();
    this.emit(true);
  }

  private die() {
    this.dying = true;
    this.endT = 1.4;
    this.input.enabled = false;
    this.input.reset();
  }

  private finish(victory: boolean) {
    if (victory) {
      this.dying = true;
      this.endT = 2.2;
      this.input.enabled = false;
    }
  }

  private finalize() {
    const victory = this.player.health > 0;
    this.finalScore = this.score + (victory ? Math.round(this.player.health * 10 * this.diff.scoreMul) : 0);
    this.newBest = this.finalScore > this.best;
    if (this.newBest) {
      this.best = this.finalScore;
      try {
        localStorage.setItem(bestKey(this.diff.id), String(this.best));
      } catch {
        /* ignore */
      }
    }
    this.state = victory ? 'victory' : 'gameover';
    this.dying = false;
    this.enemies.clear();
    this.robots.clear();
    this.grenadeSys.clear();
    this.input.enabled = false;
    if (document.pointerLockElement) document.exitPointerLock();
    this.emit(true);
  }

  // ---------------------------------------------------------------- loop
  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, this.clock.getDelta());
    this.time += dt;
    if (this.state === 'playing') this.update(dt);
    else if (this.state === 'menu') this.menuCamera();
    if (this.state !== 'paused') {
      this.world.update(dt, this.time, this.camera.position, this.medkitActive, this.ammoActive);
      this.effects.update(dt);
    }
    this.composer.render();
  };

  private menuCamera() {
    const t = this.time * 0.06;
    this.camera.position.set(3 + Math.sin(t) * 4, 4.2 + Math.sin(t * 1.3) * 0.4, 13 + Math.cos(t) * 2);
    this.camera.lookAt(-18, 1.2, -6);
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
    this.vm.scene.visible = false;
  }

  /** Advance the simulation (also used by automated tests). */
  update(dt: number) {
    this.vm.scene.visible = true;
    this.runTime += dt;
    const inp = this.input;
    const vm = this.vm;
    if (!this.dying) {
      // weapons
      if (inp.pressed.has('Digit1')) vm.switchTo(0);
      if (inp.pressed.has('Digit2')) vm.switchTo(1);
      if (inp.pressed.has('KeyQ') || inp.wheel !== 0) vm.toggle();
      if (inp.pressed.has('KeyG')) this.throwGrenade();
      vm.wantAds = inp.aimHeld && !(this.player.sprinting && !inp.aimHeld);
      // aim slows you down and reduces sensitivity with the zoom
      this.player.speedMul = THREE.MathUtils.lerp(1, vm.def.adsMoveMul, vm.adsT);
      const fovRatio = this.camera.fov / this.baseFov;
      const sens = this.player.sensitivity;
      this.player.sensitivity = sens * fovRatio;
      this.player.look(inp);
      this.player.sensitivity = sens;
      this.player.update(dt, inp, this.world.colliders, inp.crouchHeld);
      if (inp.reloadPressed && vm.startReload()) this.emit(true);
      this.fire(inp.firePressed, inp.fireHeld);
    }
    if (this.throwPending > 0) {
      this.throwPending -= dt;
      if (this.throwPending <= 0) {
        const dir = this.camera.getWorldDirection(new THREE.Vector3());
        const origin = this.camera.getWorldPosition(new THREE.Vector3()).addScaledVector(dir, 0.5).add(new THREE.Vector3(0, -0.1, 0));
        this.grenadeSys.throw(origin, dir, this.player.vel);
      }
    }
    this.player.applyCamera(this.camera, this.time);
    // grenade / damage shake (kept small)
    if (this.shake > 0) {
      this.camera.rotation.x += (Math.random() - 0.5) * this.shake * 0.03;
      this.camera.rotation.y += (Math.random() - 0.5) * this.shake * 0.03;
      this.shake = Math.max(0, this.shake - dt * 2.5);
    }
    // FOV: aim zoom
    const targetFov = THREE.MathUtils.lerp(this.baseFov, vm.def.adsFov, vm.adsT);
    if (Math.abs(this.camera.fov - targetFov) > 0.01) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    if (this.dying) {
      this.endT -= dt;
      if (this.player.health <= 0) {
        const k = 1 - Math.max(0, this.endT / 1.4);
        this.camera.position.y -= k * 1.2;
        this.camera.rotation.z += k * 0.6;
      }
      if (this.endT <= 0) {
        this.finalize();
        return;
      }
    } else if (!this.debug.freezeEnemies && !this.debug.freezeWaves) {
      this.updateWaves(dt);
    }
    if (this.state !== 'playing') return;

    if (!this.debug.freezeEnemies) {
      this.enemies.update(
        dt,
        { playerPos: this.player.pos, playerEyeY: this.player.eyeY, colliders: this.world.colliders, wave: this.wave + 1 + this.arena, onPlayerHit: (d, f, k) => this.onPlayerHit(d, f, k) },
        this.time,
      );
      this.robots.update(dt, { playerPos: this.player.pos, playerEyeY: this.player.eyeY, colliders: this.world.colliders, onPlayerHit: (d, f, k) => this.onPlayerHit(d, f, k) }, this.time);
    }
    this.grenadeSys.update(dt, this.world.colliders, this.time);

    // pickups
    const pp = this.player.pos;
    if (this.medkitActive) {
      const mp = this.world.medkitPos;
      if ((pp.x - mp.x) ** 2 + (pp.z - mp.z) ** 2 < 1.6 && Math.abs(pp.y - mp.y) < 1.2 && this.player.health < PLAYER.maxHealth && !this.dying) {
        this.player.health = Math.min(PLAYER.maxHealth, this.player.health + 50);
        this.medkitActive = false;
        this.medkitT = this.diff.medkitRespawn;
        this.audio.play('pickup', { volume: 0.7 });
        this.popup = '+50 HEALTH';
        this.popupId++;
      }
    } else if ((this.medkitT -= dt) <= 0) this.medkitActive = true;
    if (this.ammoActive) {
      const ap = this.world.ammoPos;
      if ((pp.x - ap.x) ** 2 + (pp.z - ap.z) ** 2 < 2.2 && Math.abs(pp.y - ap.y) < 1.4 && this.grenades < MAX_GRENADES && !this.dying) {
        this.grenades = MAX_GRENADES;
        this.ammoActive = false;
        this.ammoT = 25;
        this.audio.play('pickupAmmo', { volume: 0.8 });
        this.popup = 'GRENADES REFILLED';
        this.popupId++;
      }
    } else if ((this.ammoT -= dt) <= 0) this.ammoActive = true;

    this.invulnT = Math.max(0, this.invulnT - dt);
    this.hurtFx = Math.max(0, this.hurtFx - dt * 1.6);
    this.bannerT -= dt;
    if (this.muzzleFresh) this.muzzleFresh = false;
    else this.muzzleLight.intensity *= Math.max(0, 1 - dt * 40);

    vm.update(dt, {
      lookDX: inp.mouseDX,
      lookDY: inp.mouseDY,
      bobPhase: this.player.bobPhase,
      speed01: Math.min(1, Math.hypot(this.player.vel.x, this.player.vel.z) / PLAYER.sprint),
      sprinting: this.player.sprinting && this.player.grounded,
      grounded: this.player.grounded,
      vy: this.player.vel.y,
      crouched: this.player.crouched,
    });
    this.audio.updateListener(this.camera);
    this.updateDom();
    inp.consumeFrame();
    this.emit();
  }

  private updateDom() {
    const dom = this.dom;
    if (!dom) return;
    const lowHp = this.player.health <= 35 ? (Math.sin(this.time * 5) * 0.5 + 0.5) * 0.35 : 0;
    dom.vignette.style.opacity = String(Math.min(1, this.hurtFx * 0.9 + lowHp));
    const cur = parseFloat(dom.damageDir.style.opacity || '0');
    if (cur > 0) dom.damageDir.style.opacity = String(Math.max(0, cur - 0.025));

    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    // dynamic crosshair gap from current spread
    const speed01 = Math.min(1, Math.hypot(this.player.vel.x, this.player.vel.z) / PLAYER.sprint);
    const spread = this.vm.spread(speed01, this.player.grounded, this.player.crouched);
    const px = (Math.tan(spread) / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) * (h / 2);
    dom.crosshair.style.setProperty('--gap', `${Math.min(80, 4 + px)}px`);
    dom.crosshair.style.opacity = String(Math.max(0, 1 - this.vm.adsT * 1.6));
    dom.scope.style.display = this.vm.scoped ? 'block' : 'none';

    if (this.medkitActive && this.player.health <= 60) {
      const p = this.tmpV.copy(this.world.medkitPos).setY(this.world.medkitPos.y + 1.2).project(this.camera);
      const behind = p.z > 1;
      let x = p.x;
      let y = p.y;
      if (behind) {
        x = -x;
        y = -y;
      }
      const m = 0.9;
      if (behind || Math.abs(x) > m || Math.abs(y) > m) {
        const s = m / Math.max(Math.abs(x), Math.abs(y), 1e-3);
        x *= s;
        y *= s;
      }
      dom.medkit.style.display = 'flex';
      dom.medkit.style.left = `${((x + 1) / 2) * w}px`;
      dom.medkit.style.top = `${((1 - y) / 2) * h}px`;
      const label = dom.medkit.querySelector('.mk-dist');
      if (label) label.textContent = `${Math.round(this.player.pos.distanceTo(this.world.medkitPos))}m`;
    } else dom.medkit.style.display = 'none';

    // off-screen warnings: heavies winding up, robots aiming
    const threats: { pos: THREE.Vector3; robot: boolean }[] = [
      ...this.enemies.threats().map((d) => ({ pos: d.pos, robot: false })),
      ...this.robots.threats().map((r) => ({ pos: r.pos.clone().setY(1.4), robot: true })),
    ];
    while (this.threatEls.length < threats.length) {
      const el = document.createElement('div');
      el.className = 'threat';
      dom.threats.appendChild(el);
      this.threatEls.push(el);
    }
    this.threatEls.forEach((el, i) => {
      const t = threats[i];
      if (!t) {
        el.style.display = 'none';
        return;
      }
      const p = this.tmpV.copy(t.pos).project(this.camera);
      if (p.z < 1 && Math.abs(p.x) < 0.95 && Math.abs(p.y) < 0.95) {
        el.style.display = 'none';
        return;
      }
      const ang = Math.atan2(t.pos.x - this.player.pos.x, -(t.pos.z - this.player.pos.z)) + this.player.yaw;
      el.style.display = 'block';
      el.classList.toggle('robot', t.robot);
      el.style.transform = `translate(-50%,-50%) rotate(${ang}rad) translateY(-160px)`;
    });
  }

  hudState(): HudState {
    const acc = this.shots > 0 ? this.hits / this.shots : 0;
    const def = this.vm.def;
    return {
      state: this.state,
      health: Math.ceil(this.player.health),
      ammo: this.vm.currentAmmo,
      magSize: def.magSize,
      reloading: this.vm.reloading,
      weaponId: def.id,
      weaponName: def.name,
      weaponModel: def.model,
      slots: this.vm.slots,
      slot: this.vm.slot,
      grenades: this.grenades,
      maxGrenades: MAX_GRENADES,
      arena: this.arena + 1,
      arenaName: ARENAS[this.arena].name,
      totalArenas: ARENAS.length,
      wave: this.wave + 1,
      totalWaves: this.waves.length,
      remaining: this.remaining,
      score: this.score,
      best: this.best,
      newBest: this.newBest,
      difficulty: this.diff.id,
      banner: this.bannerT > 0 ? this.banner : '',
      bannerSub: this.bannerT > 0 ? this.bannerSub : '',
      shots: this.shots,
      hits: this.hits,
      kills: this.kills,
      headshots: this.headshots,
      accuracy: Math.round(acc * 100),
      finalScore: this.finalScore,
      lockFallback: this.lockFallback,
      lockRetry: this.lockRetry,
      ctrlCrouch: this.input.ctrlCrouch,
      scoped: this.vm.scoped,
      aiming: this.vm.adsT > 0.5,
      crouched: this.player.crouched,
      popup: this.popup,
      popupId: this.popupId,
      timeSurvived: Math.floor(this.runTime),
      nextArenaName: ARENAS[this.arena + 1]?.name ?? '',
    };
  }

  private emit(force = false) {
    const s = this.hudState();
    const key = JSON.stringify(s);
    if (!force && key === this.lastHud) return;
    this.lastHud = key;
    for (const l of this.listeners) l(s);
  }

  // ---------------------------------------------------------------- test helpers
  /** Jump straight to an arena (used by the automated playtest). */
  debugGoToArena(i: number) {
    this.loadArena(i);
    this.vm.setLoadout(this.primary);
    this.enterArena();
    this.emit(true);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.input.dispose();
    document.removeEventListener('pointerlockchange', this.onLockChange);
    document.removeEventListener('pointerlockerror', this.onLockError);
    document.removeEventListener('fullscreenchange', this.onFullscreenChange);
    window.removeEventListener('resize', this.onResize);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
