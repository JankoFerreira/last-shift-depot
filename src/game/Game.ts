import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { World, Gate } from './World';
import { Player, PLAYER } from './Player';
import { Pistol, MAG_SIZE } from './Pistol';
import { EnemyManager, DroneType, Drone } from './Enemies';
import { Effects } from './Effects';
import { AudioEngine } from './Audio';
import { Input } from './Input';
import { rayBox } from './physics';

export type GameState = 'menu' | 'playing' | 'paused' | 'victory' | 'gameover';

export interface HudState {
  state: GameState;
  health: number;
  ammo: number;
  magSize: number;
  reloading: boolean;
  wave: number;
  totalWaves: number;
  remaining: number;
  score: number;
  best: number;
  newBest: boolean;
  banner: string;
  bannerSub: string;
  shots: number;
  hits: number;
  kills: number;
  accuracy: number;
  finalScore: number;
  lockFallback: boolean;
  lockRetry: boolean;
  popup: string;
  popupId: number;
  timeSurvived: number;
}

export interface HudDom {
  hitmarker: HTMLElement;
  vignette: HTMLElement;
  damageDir: HTMLElement;
  medkit: HTMLElement;
  threats: HTMLElement;
}

interface WaveDef {
  rushers: number;
  heavies: number;
  interval: number;
  maxAlive: number;
  tip: string;
}

export const WAVES: WaveDef[] = [
  { rushers: 5, heavies: 0, interval: 1.3, maxAlive: 4, tip: 'Rushers incoming: red, fast, fragile' },
  { rushers: 6, heavies: 1, interval: 1.25, maxAlive: 5, tip: 'Heavy drone: when it flashes amber, sidestep, then shoot it while it sputters' },
  { rushers: 8, heavies: 2, interval: 1.1, maxAlive: 6, tip: 'Keep moving: loop the centre stack' },
  { rushers: 10, heavies: 3, interval: 0.95, maxAlive: 7, tip: 'Use the dock-to-container shortcut to break contact' },
  { rushers: 13, heavies: 4, interval: 0.8, maxAlive: 9, tip: 'Final wave. Hold the depot.' },
];

const BREATHER = 6;
const BEST_KEY = 'lastShift.bestScore';
const SENS_KEY = 'lastShift.sensitivity';

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer;
  world: World;
  player = new Player();
  pistol: Pistol;
  enemies: EnemyManager;
  effects: Effects;
  audio = new AudioEngine();
  input: Input;
  state: GameState = 'menu';
  testMode: boolean;
  debug = { freezeEnemies: false, freezeWaves: false, invulnerable: false };

  // run state
  wave = 0; // index
  phase: 'active' | 'breather' | 'done' = 'active';
  phaseT = 0;
  queue: DroneType[] = [];
  pending: { type: DroneType; gate: Gate; t: number }[] = [];
  spawnT = 0;
  lastGate = -1;
  score = 0;
  shots = 0;
  hits = 0;
  kills = 0;
  time = 0;
  runTime = 0;
  medkitActive = true;
  medkitT = 0;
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

  private listeners = new Set<(s: HudState) => void>();
  private lastHud = '';
  private raf = 0;
  private clock = new THREE.Clock();
  private muzzleLight: THREE.PointLight;
  private muzzleFresh = false;
  private dom: HudDom | null = null;
  private tmpV = new THREE.Vector3();
  private tmpN = new THREE.Vector3();
  private threatEls: HTMLElement[] = [];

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
    this.camera = new THREE.PerspectiveCamera(75, aspect, 0.05, 220);
    this.scene.add(this.camera);

    this.world = new World(this.scene, this.renderer);
    this.effects = new Effects(this.scene);
    this.enemies = new EnemyManager(this.scene, this.audio, this.effects);
    this.enemies.onKill = (d, counter) => this.onKill(d, counter);
    this.pistol = new Pistol(aspect);
    this.pistol.scene.environment = this.scene.environment;
    this.pistol.scene.environmentIntensity = 0.9;
    this.pistol.onReloadSound = (n) => this.audio.play(n, { volume: 0.7 });
    this.pistol.onReloadDone = () => this.emit(true);

    this.muzzleLight = new THREE.PointLight(0xffb060, 0, 14, 1.6);
    this.scene.add(this.muzzleLight);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    const vm = new RenderPass(this.pistol.scene, this.pistol.camera);
    vm.clear = false;
    vm.clearDepth = true;
    this.composer.addPass(vm);
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(container.clientWidth, container.clientHeight), 0.45, 0.45, 0.9));
    this.composer.addPass(new OutputPass());

    this.input = new Input(this.renderer.domElement);
    this.input.enabled = false;
    this.input.lookActive = () => this.locked || this.lockFallback || this.testMode;
    this.input.onEscape = () => {
      if (this.state === 'playing') this.pause();
      // Browsers don't allow Esc to re-capture the mouse, so Esc only resumes when no capture is needed.
      else if (this.state === 'paused' && (this.testMode || this.lockFallback) && performance.now() - this.pausedAt > 250) this.resume();
    };

    this.player.events = {
      onStep: () => this.audio.play('step', { volume: 0.22, detune: 0.15 }),
      onLand: (impact) => this.audio.play('land', { volume: Math.min(0.6, impact * 0.05) }),
      onJump: () => this.audio.play('step', { volume: 0.18, rate: 0.8 }),
    };

    try {
      this.best = Number(localStorage.getItem(BEST_KEY) || 0) || 0;
      const sens = Number(localStorage.getItem(SENS_KEY));
      if (sens > 0) this.player.sensitivity = sens;
    } catch {
      /* storage blocked */
    }

    document.addEventListener('pointerlockchange', this.onLockChange);
    document.addEventListener('pointerlockerror', this.onLockError);
    window.addEventListener('resize', this.onResize);
    this.onResize();
    this.player.reset(this.world.playerStart);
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

  // ---------------------------------------------------------------- flow
  start() {
    this.audio.init();
    this.audio.startRain();
    this.audio.resume();
    this.audio.setMuffled(false);
    this.enemies.clear();
    this.effects.clear();
    this.player.reset(this.world.playerStart, 0);
    this.pistol.reset();
    this.score = this.shots = this.hits = this.kills = 0;
    this.runTime = 0;
    this.medkitActive = true;
    this.medkitT = 0;
    this.invulnT = 0;
    this.hurtFx = 0;
    this.dying = false;
    this.endT = 0;
    this.newBest = false;
    this.finalScore = 0;
    this.pending = [];
    this.lastGate = -1;
    this.startWave(0);
    this.state = 'playing';
    this.input.reset();
    this.input.enabled = true;
    this.requestLock();
    this.emit(true);
  }

  restart() {
    this.start();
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
    this.emit(true);
  }

  quitToMenu() {
    this.enemies.clear();
    this.effects.clear();
    this.state = 'menu';
    this.input.enabled = false;
    if (document.pointerLockElement) document.exitPointerLock();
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
    // Pointer lock unavailable (e.g. sandboxed iframe or re-lock cooldown): keep playing with plain mouse movement.
    if (this.state !== 'playing') return;
    if (this.everLocked) {
      // Usually the browser's short cooldown after leaving capture with Esc: ask for another click.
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
    this.pistol.setAspect(w / h);
    const scale = (h * this.renderer.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    this.effects.setPointScale(scale);
  };

  // ---------------------------------------------------------------- waves
  private startWave(i: number) {
    this.wave = i;
    this.phase = 'active';
    const def = WAVES[i];
    const q: DroneType[] = [];
    for (let k = 0; k < def.rushers; k++) q.push('rusher');
    // heavies are spread through the wave, never first
    for (let k = 0; k < def.heavies; k++) {
      const at = Math.min(q.length, 2 + Math.floor(((k + 1) * q.length) / (def.heavies + 1)));
      q.splice(at, 0, 'heavy');
    }
    this.queue = q;
    this.spawnT = i === 0 ? 0.15 : 0.8;
    this.showBanner(`WAVE ${i + 1}`, def.tip, i === 0 ? 2.2 : 3.2);
    if (i > 0) this.audio.play('waveStart', { volume: 0.35 });
  }

  private showBanner(title: string, sub: string, t: number) {
    this.banner = title;
    this.bannerSub = sub;
    this.bannerT = t;
  }

  private pickGate(): number {
    const gates = this.world.gates;
    if (this.lastGate === -1) return 0; // first drone always comes through the gate in front of you
    let idx = Math.floor(Math.random() * gates.length);
    if (idx === this.lastGate && Math.random() < 0.7) idx = (idx + 1) % gates.length;
    return idx;
  }

  private updateWaves(dt: number) {
    const def = WAVES[this.wave];
    if (this.phase === 'active') {
      this.spawnT -= dt;
      if (this.spawnT <= 0 && this.queue.length > 0 && this.enemies.aliveCount + this.pending.length < def.maxAlive) {
        const gi = this.pickGate();
        this.lastGate = gi;
        const gate = this.world.gates[gi];
        const warn = this.wave === 0 && this.kills === 0 && this.pending.length === 0 && this.enemies.aliveCount === 0 ? 1.0 : 1.4;
        this.world.warnGate(gate, warn);
        this.audio.play('alarm', { pos: gate.entry, volume: 0.9 });
        this.pending.push({ type: this.queue.shift()!, gate, t: warn });
        this.spawnT = def.interval;
      }
      for (const p of [...this.pending]) {
        p.t -= dt;
        if (p.t <= 0) {
          this.enemies.spawn(p.type, p.gate.spawn, p.gate.entry, this.wave + 1);
          this.pending.splice(this.pending.indexOf(p), 1);
        }
      }
      if (this.queue.length === 0 && this.pending.length === 0 && this.enemies.aliveCount === 0) {
        const bonus = 250 * (this.wave + 1);
        this.score += bonus;
        if (this.wave === WAVES.length - 1) {
          this.phase = 'done';
          this.finish(true);
        } else {
          this.phase = 'breather';
          this.phaseT = BREATHER;
          this.player.health = Math.min(PLAYER.maxHealth, this.player.health + 15);
          this.audio.play('waveClear', { volume: 0.5 });
          this.showBanner(`WAVE ${this.wave + 1} CLEARED`, `+${bonus}  ·  +15 health`, 2.5);
        }
      }
    } else if (this.phase === 'breather') {
      this.phaseT -= dt;
      if (this.bannerT <= 0) this.showBanner('', `Next wave in ${Math.ceil(this.phaseT)}`, 0.2);
      if (this.phaseT <= 0) this.startWave(this.wave + 1);
    }
  }

  get remaining() {
    return this.queue.length + this.pending.length + this.enemies.aliveCount;
  }

  // ---------------------------------------------------------------- combat
  private fire() {
    const res = this.pistol.fire();
    if (res === 'empty') {
      this.audio.play('dry', { volume: 0.6 });
      this.pistol.startReload();
      this.emit(true);
      return;
    }
    if (res !== 'fired') return;
    this.shots++;
    this.audio.play('shot', { volume: 0.9, reverb: 0.55, detune: 0.03 });
    this.player.kick(1.25);

    const origin = this.camera.getWorldPosition(new THREE.Vector3());
    const dir = this.camera.getWorldDirection(new THREE.Vector3());
    const maxD = 150;
    // world hit
    let worldT = maxD;
    const normal = new THREE.Vector3(0, 1, 0);
    if (dir.y < -1e-4) worldT = Math.min(worldT, -origin.y / dir.y);
    for (const c of this.world.colliders) {
      if (c.playerOnly) continue;
      const t = rayBox(origin, dir, c, worldT, this.tmpN);
      if (t >= 0 && t < worldT) {
        worldT = t;
        normal.copy(this.tmpN);
      }
    }
    if (worldT === -origin.y / dir.y) normal.set(0, 1, 0);
    const hit = this.enemies.raycast(origin, dir, worldT);
    const muzzle = this.camera.localToWorld(this.pistol.muzzleWorld.clone());
    this.muzzleLight.position.copy(muzzle);
    this.muzzleLight.intensity = 30;
    this.muzzleFresh = true;
    if (hit) {
      const point = origin.clone().addScaledVector(dir, hit.dist);
      this.hits++;
      const killed = this.enemies.damage(hit.drone, 1, point);
      this.audio.play('hit', { volume: killed ? 0.9 : 0.7, rate: killed ? 0.8 : 1 });
      this.showHitmarker(killed);
      this.effects.tracer(muzzle, point);
    } else {
      const point = origin.clone().addScaledVector(dir, worldT);
      if (worldT < maxD) this.effects.impact(point, normal);
      this.effects.tracer(muzzle, point);
    }
    this.emit(true);
  }

  private showHitmarker(kill: boolean) {
    const el = this.dom?.hitmarker;
    if (!el) return;
    el.classList.remove('show', 'kill');
    void el.offsetWidth;
    el.classList.add('show');
    if (kill) el.classList.add('kill');
  }

  private onKill(d: Drone, counter: boolean) {
    this.kills++;
    let pts = d.type === 'heavy' ? 300 : 100;
    let text = `+${pts}`;
    if (counter) {
      pts += 150;
      text = `COUNTER +${pts}`;
    }
    this.score += pts;
    this.popup = text;
    this.popupId++;
  }

  private onPlayerHit(dmg: number, from: THREE.Vector3, knock: THREE.Vector3) {
    if (this.invulnT > 0 || this.dying || this.state !== 'playing') return;
    if (!this.debug.invulnerable) this.player.health = Math.max(0, this.player.health - dmg);
    this.invulnT = 0.4;
    this.hurtFx = Math.min(1, this.hurtFx + dmg / 30 + 0.3);
    this.player.vel.x += knock.x * 0.6;
    this.player.vel.z += knock.z * 0.6;
    if (knock.y > 0 && this.player.grounded) this.player.vel.y = Math.min(5, knock.y * 0.6);
    // direction indicator
    const dx = from.x - this.player.pos.x;
    const dz = from.z - this.player.pos.z;
    const ang = Math.atan2(dx, -dz) + this.player.yaw; // 0 = in front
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
      this.dying = true; // freeze input during the outro
      this.endT = 1.6;
      this.input.enabled = false;
      this.showBanner('DEPOT SECURED', 'All five waves cleared', 2);
    }
  }

  private finalize() {
    const victory = this.player.health > 0;
    this.finalScore = this.score + (victory ? this.player.health * 10 : 0);
    this.newBest = this.finalScore > this.best;
    if (this.newBest) {
      this.best = this.finalScore;
      try {
        localStorage.setItem(BEST_KEY, String(this.best));
      } catch {
        /* ignore */
      }
    }
    this.state = victory ? 'victory' : 'gameover';
    this.dying = false;
    this.enemies.clear();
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
      this.world.update(dt, this.time, this.camera.position, this.medkitActive);
      this.effects.update(dt);
    }
    this.composer.render();
  };

  private menuCamera() {
    const t = this.time * 0.06;
    this.camera.position.set(3 + Math.sin(t) * 4, 4.2 + Math.sin(t * 1.3) * 0.4, 13 + Math.cos(t) * 2);
    this.camera.lookAt(-18, 1.2, -6);
    this.pistol.scene.visible = false;
  }

  /** Advance the simulation (also used by automated tests). */
  update(dt: number) {
    this.pistol.scene.visible = true;
    this.runTime += dt;
    const inp = this.input;
    if (!this.dying) {
      this.player.look(inp);
      this.player.update(dt, inp, this.world.colliders);
      if (inp.reloadPressed && this.pistol.startReload()) this.emit(true);
      if (inp.firePressed) this.fire();
    }
    this.player.applyCamera(this.camera, this.time);

    if (this.dying) {
      this.endT -= dt;
      if (this.player.health <= 0) {
        // fall to the ground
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

    if (!this.debug.freezeEnemies)
      this.enemies.update(
        dt,
        {
          playerPos: this.player.pos,
          colliders: this.world.colliders,
          wave: this.wave + 1,
          onPlayerHit: (d, f, k) => this.onPlayerHit(d, f, k),
        },
        this.time,
      );

    // medkit
    if (this.medkitActive) {
      const mp = this.world.medkitPos;
      const dx = this.player.pos.x - mp.x;
      const dz = this.player.pos.z - mp.z;
      if (dx * dx + dz * dz < 1.6 && this.player.pos.y < 1.2 && this.player.health < PLAYER.maxHealth && !this.dying) {
        this.player.health = Math.min(PLAYER.maxHealth, this.player.health + 50);
        this.medkitActive = false;
        this.medkitT = 18;
        this.audio.play('pickup', { volume: 0.7 });
        this.popup = '+50 HEALTH';
        this.popupId++;
      }
    } else {
      this.medkitT -= dt;
      if (this.medkitT <= 0) this.medkitActive = true;
    }

    this.invulnT = Math.max(0, this.invulnT - dt);
    this.hurtFx = Math.max(0, this.hurtFx - dt * 1.6);
    this.bannerT -= dt;
    if (this.muzzleFresh) this.muzzleFresh = false;
    else this.muzzleLight.intensity *= Math.max(0, 1 - dt * 40);

    this.pistol.update(dt, {
      lookDX: inp.mouseDX,
      lookDY: inp.mouseDY,
      bobPhase: this.player.bobPhase,
      speed01: Math.min(1, Math.hypot(this.player.vel.x, this.player.vel.z) / PLAYER.sprint),
      sprinting: this.player.sprinting && this.player.grounded,
      grounded: this.player.grounded,
      vy: this.player.vel.y,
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

    // medkit marker when hurt
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (this.medkitActive && this.player.health <= 60) {
      const p = this.tmpV.copy(this.world.medkitPos).setY(1.2).project(this.camera);
      const behind = p.z > 1;
      let x = p.x;
      let y = p.y;
      if (behind) {
        x = -x;
        y = -y;
      }
      const m = 0.9;
      const off = behind || Math.abs(x) > m || Math.abs(y) > m;
      if (off) {
        const s = m / Math.max(Math.abs(x), Math.abs(y), 1e-3);
        x *= s;
        y *= s;
      }
      dom.medkit.style.display = 'flex';
      dom.medkit.style.left = `${((x + 1) / 2) * w}px`;
      dom.medkit.style.top = `${((1 - y) / 2) * h}px`;
      const dist = this.player.pos.distanceTo(this.world.medkitPos);
      dom.medkit.dataset.dist = `${Math.round(dist)}m`;
      const label = dom.medkit.querySelector('.mk-dist');
      if (label) label.textContent = `${Math.round(dist)}m`;
    } else dom.medkit.style.display = 'none';

    // off-screen warnings for heavy drones about to charge
    const threats = this.enemies.threats();
    while (this.threatEls.length < threats.length) {
      const el = document.createElement('div');
      el.className = 'threat';
      dom.threats.appendChild(el);
      this.threatEls.push(el);
    }
    this.threatEls.forEach((el, i) => {
      const d = threats[i];
      if (!d) {
        el.style.display = 'none';
        return;
      }
      const p = this.tmpV.copy(d.pos).project(this.camera);
      const onScreen = p.z < 1 && Math.abs(p.x) < 0.95 && Math.abs(p.y) < 0.95;
      if (onScreen) {
        el.style.display = 'none';
        return;
      }
      const dx = d.pos.x - this.player.pos.x;
      const dz = d.pos.z - this.player.pos.z;
      const ang = Math.atan2(dx, -dz) + this.player.yaw;
      el.style.display = 'block';
      el.style.transform = `translate(-50%,-50%) rotate(${ang}rad) translateY(-160px)`;
    });
  }

  hudState(): HudState {
    const acc = this.shots > 0 ? this.hits / this.shots : 0;
    return {
      state: this.state,
      health: Math.ceil(this.player.health),
      ammo: this.pistol.ammo,
      magSize: MAG_SIZE,
      reloading: this.pistol.reloading,
      wave: this.wave + 1,
      totalWaves: WAVES.length,
      remaining: this.remaining,
      score: this.score,
      best: this.best,
      newBest: this.newBest,
      banner: this.bannerT > 0 ? this.banner : '',
      bannerSub: this.bannerT > 0 ? this.bannerSub : '',
      shots: this.shots,
      hits: this.hits,
      kills: this.kills,
      accuracy: Math.round(acc * 100),
      finalScore: this.finalScore,
      lockFallback: this.lockFallback,
      lockRetry: this.lockRetry,
      popup: this.popup,
      popupId: this.popupId,
      timeSurvived: Math.floor(this.runTime),
    };
  }

  private emit(force = false) {
    const s = this.hudState();
    const key = JSON.stringify(s);
    if (!force && key === this.lastHud) return;
    this.lastHud = key;
    for (const l of this.listeners) l(s);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.input.dispose();
    document.removeEventListener('pointerlockchange', this.onLockChange);
    document.removeEventListener('pointerlockerror', this.onLockError);
    window.removeEventListener('resize', this.onResize);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
