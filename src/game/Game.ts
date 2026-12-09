import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { World, Gate } from './World';
import { Player, PLAYER } from './Player';
import { Viewmodel } from './Viewmodel';
import { EnemyManager, Drone, Target } from './Enemies';
import { RobotManager, Robot } from './Robots';
import { Grenades, GRENADE_DAMAGE, GRENADE_RADIUS } from './Grenades';
import { Effects } from './Effects';
import { AudioEngine } from './Audio';
import { Input } from './Input';
import { rayBox, Collider } from './physics';
import { ARENAS } from './arenas';
import { DIFFICULTIES, Difficulty, DifficultyId } from './difficulty';
import { WeaponId, PRIMARIES, STORE_GUNS, WEAPONS } from './weapons';
import { Objectives, ObjPlayer, ObjState } from './Objectives';
import { Net, NetMsg } from './Net';
import { RemotePlayer, PState } from './RemotePlayers';
import { QUALITY, Quality, settings } from './settings';
import type { ArenaDef } from './arenas';
import { Battle, BattleHud } from './battle/Battle';
import { field as getField } from './battle/fields';
import { Rockets, ROCKET_SPEC } from './Rockets';
import { attTier, ATT_GUNS } from './attachments';
import { COS_BY_ID, MASTERY_CAMOS, MASTERY_GUNS, MASTERY_LEVELS } from './extras';
import { PREMIUM_SWAP_PRICE, STORE_BY_ID, UPGRADES, UpgradeId } from './store';
import { StatBatch, type ScoreRow } from './stats';
import { AMMO, SPLASH_R, SPLASH_SHARE, type AmmoId } from './ammo';
import { gfxTime } from './battle/gfx';
import { ARMOR_REFILL_PRICE, BARE_ARMOR, HELMETS, VESTS, armorHit, type ArmorState, type HelmetId, type VestId } from './armor';

export type GameState = 'menu' | 'playing' | 'paused' | 'intermission' | 'victory' | 'gameover';
type SpawnType = 'rusher' | 'heavy' | 'robot';
type V3 = [number, number, number];

export interface TeamMember {
  id: string;
  name: string;
  hp: number;
  alive: boolean;
  kills: number;
  you: boolean;
  host: boolean;
}

export interface HudState {
  state: GameState;
  health: number;
  /** body armour: points, max, plates intact, helmet hits left */
  armor: { v: number; max: number; plates: boolean; helm: number; helmMax: number; vest: string; helmet: string } | null;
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
  objTitle: string;
  objBrief: string;
  objNoun: string;
  objType: string;
  objDone: number;
  objTotal: number;
  objProgress: number;
  objPhase: string;
  extractionLabel: string;
  prompt: string;
  promptProgress: number;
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
  reticle: 'open' | 'mil' | 'dot';
  aiming: boolean;
  crouched: boolean;
  popup: string;
  popupId: number;
  callout: string;
  calloutId: number;
  combo: number;
  comboMult: number;
  overdrive: number;
  overdriveActive: boolean;
  timeSurvived: number;
  nextArenaName: string;
  coop: boolean;
  /** match scoreboard from the server; shown while Tab is held and at the end */
  scores: ScoreRow[] | null;
  scoresHeld: boolean;
  myId: string;
  isHost: boolean;
  roomCode: string;
  team: TeamMember[];
  dead: boolean;
  respawnIn: number;
  spectating: string;
  quality: Quality;
  battle: BattleHud | null;
  account: { name: string; coins: number; wins: number } | null;
  /** store items this profile owns */
  owned: string[];
  roomMode: 'mission' | 'battle';
  roomField: string;
  roomVariant: string;
  /** practice battle (no entry, no prizes) and the entry price */
  roomPractice: boolean;
  roomEntry: number;
  /** build phase seconds; who pays whose entry (player id → payer id) */
  roomBuild: number;
  roomBet: number;
  roomSponsors: Record<string, string>;
  roomPlayers: { id: string; name: string; title: string; coins: number; stake: number; account: boolean; host: boolean; you: boolean }[];
  reserve: number;
  slotKeys: string[];
  coinMsg: string;
  coinMsgId: number;
  upgrade: { open: boolean; options: { id: string; key: string; label: string; price: number; why: string }[]; msg: string; hint: string } | null;
}

export interface HudDom {
  hitmarker: HTMLElement;
  vignette: HTMLElement;
  damageDir: HTMLElement;
  medkit: HTMLElement;
  threats: HTMLElement;
  crosshair: HTMLElement;
  scope: HTMLElement;
  markers: HTMLElement;
  overdrive: HTMLElement;
  map?: HTMLCanvasElement;
}

const MAX_GRENADES = 4;
/** Player-vs-player damage tuning so no gun is a guaranteed one-shot at range. */
const PVP_SCALE: Partial<Record<WeaponId, number>> = { shotgun: 0.5, smg: 0.85, marksman: 0.9, warden: 0.9, phantom: 0.85, reaper: 0.75, hydra: 0.85, tempest: 0.45, arc: 0.8 };
const RESPAWN_TIME = 10;
const SENS_KEY = 'lastShift.sensitivity';
const PREFS_KEY = 'lastShift.prefs';
const bestKey = (d: DifficultyId) => `lastShift.best.${d}`;
const v3 = (v: THREE.Vector3): V3 => [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)];
const fromV3 = (a: V3) => new THREE.Vector3(a[0], a[1], a[2]);

// subtle film look: vignette, grain and a touch of chromatic aberration
const FilmShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uOverdrive: { value: 0 }, uVivid: { value: 0.35 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; uniform float uOverdrive; uniform float uVivid; varying vec2 vUv;
    float rand(vec2 c){ return fract(sin(dot(c, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 d = vUv - 0.5;
      float r2 = dot(d,d);
      float ca = 0.0016 + uOverdrive*0.004;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + d*ca).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - d*ca).b;
      // colour grade: livelier colour, a little more contrast, warm highlights and cool shadows
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(lum), col, 1.0 + 0.24 * uVivid);
      col = (col - 0.5) * (1.0 + 0.1 * uVivid) + 0.5;
      col += uVivid * (vec3(0.025, 0.012, -0.012) * lum + vec3(-0.008, 0.0, 0.018) * (1.0 - lum));
      col *= 1.0 - r2*0.9;
      col += (rand(vUv*vec2(1280.0,720.0) + uTime) - 0.5) * 0.035;
      col = mix(col, col*vec3(1.15,0.95,0.6), uOverdrive*0.35);
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer;
  private mainPass: RenderPass;
  private bloomPass: UnrealBloomPass;
  private filmPass: ShaderPass;
  world!: World;
  player = new Player();
  vm: Viewmodel;
  enemies!: EnemyManager;
  robots!: RobotManager;
  grenadeSys!: Grenades;
  effects!: Effects;
  objectives!: Objectives;
  rockets!: Rockets;
  audio = new AudioEngine();
  input: Input;
  state: GameState = 'menu';
  testMode: boolean;
  debug = { freezeEnemies: false, freezeWaves: false, invulnerable: false };
  diff: Difficulty = DIFFICULTIES.moderate;
  primary: WeaponId = 'rifle';
  fullscreenPref = true;
  playerName = 'Operator';

  // co-op
  net: Net | null = null;
  remotes = new Map<string, RemotePlayer>();
  private netT = 0;
  private snapT = 0;
  teamKills = new Map<string, number>();
  private comboBy = new Map<string, { n: number; t: number }>();
  private creditTo = '';
  private pendingRemote = 0;
  battle: Battle | null = null;
  private battleEndT = 0;
  private battleWon = false;
  arenaDef: ArenaDef = ARENAS[0];
  coinMsg = '';
  coinMsgId = 0;

  // run state
  arena = 0;
  pending: { type: SpawnType; gate: Gate; t: number }[] = [];
  finaleQueue: SpawnType[] = [];
  spawnT = 0;
  arenaT = 0;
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
  dead = false;
  respawnT = 0;
  endT = 0;
  banner = '';
  bannerSub = '';
  bannerT = 0;
  popup = '';
  popupId = 0;
  callout = '';
  calloutId = 0;
  combo = 0;
  comboT = 0;
  comboMult = 1;
  private multiT = 0;
  private multiN = 0;
  overdrive = 0;
  overdriveT = 0;
  private slowT = 0;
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
  private markerEls: HTMLElement[] = [];
  private shake = 0;
  private baseFov = 75;
  private idleInput: Input;

  constructor(private container: HTMLElement) {
    this.testMode = new URLSearchParams(location.search).has('test');
    try {
      const prefs = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
      if (prefs.diff && DIFFICULTIES[prefs.diff as DifficultyId]) this.diff = DIFFICULTIES[prefs.diff as DifficultyId];
      if (prefs.primary && (PRIMARIES.includes(prefs.primary) || STORE_GUNS.includes(prefs.primary))) this.primary = prefs.primary;
      if (typeof prefs.fullscreen === 'boolean') this.fullscreenPref = prefs.fullscreen;
      if (prefs.quality && QUALITY[prefs.quality as Quality]) settings.quality = prefs.quality;
      if (typeof prefs.name === 'string' && prefs.name) this.playerName = prefs.name.slice(0, 16);
      if (prefs.reticle === 'open' || prefs.reticle === 'mil' || prefs.reticle === 'dot') this.reticle = prefs.reticle;
      const sens = Number(localStorage.getItem(SENS_KEY));
      if (sens > 0) this.player.sensitivity = sens;
    } catch {
      /* storage blocked */
    }
    if (this.testMode) settings.quality = 'medium';
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.info.autoReset = false;
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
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
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(container.clientWidth / 2, container.clientHeight / 2), 0.45, 0.45, 0.9);
    // bloom is a soft glow: half resolution looks the same and costs a quarter of the work
    const bloomSize = this.bloomPass.setSize.bind(this.bloomPass);
    this.bloomPass.setSize = (w: number, h: number) => bloomSize(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2)));
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
    this.filmPass = new ShaderPass(FilmShader);
    this.composer.addPass(this.filmPass);

    this.input = new Input(this.renderer.domElement);
    this.input.enabled = false;
    this.input.lookActive = () => this.locked || this.lockFallback || this.testMode;
    this.input.onEscape = () => {
      if (this.state === 'playing') this.pause();
      else if (this.state === 'paused' && (this.testMode || this.lockFallback || this.input.ctrlCrouch) && performance.now() - this.pausedAt > 250) this.resume();
    };
    this.idleInput = new Input(document.createElement('div'));
    this.idleInput.enabled = false;

    this.player.events = {
      onStep: () => this.audio.play('step', { volume: this.player.crouched ? 0.1 : 0.22, detune: 0.15 }),
      onLand: (impact) => this.audio.play('land', { volume: Math.min(0.6, impact * 0.05) }),
      onJump: () => this.audio.play('step', { volume: 0.18, rate: 0.8 }),
      onSlide: () => this.audio.play('land', { volume: 0.4, rate: 0.6 }),
    };
    this.best = this.readBest(this.diff.id);

    document.addEventListener('pointerlockchange', this.onLockChange);
    document.addEventListener('pointerlockerror', this.onLockError);
    document.addEventListener('fullscreenchange', this.onFullscreenChange);
    window.addEventListener('resize', this.onResize);
    this.loadArena(0);
    this.applyQuality();
    this.player.reset(this.world.playerStart, this.world.playerYaw);
    this.loop();
    (window as unknown as { __lastShift: Game }).__lastShift = this;
  }

  get isHost() {
    return !this.net || !this.net.inRoom || this.net.isHost;
  }
  get coop() {
    return !!this.net && this.net.inRoom;
  }
  get localId() {
    return this.net?.id || 'local';
  }

  attachDom(dom: HudDom) {
    this.dom = dom;
  }
  get mapCanvas() {
    return this.dom?.map ?? null;
  }

  subscribe(fn: (s: HudState) => void) {
    this.listeners.add(fn);
    fn(this.hudState());
    return () => this.listeners.delete(fn);
  }

  // ---------------------------------------------------------------- settings
  /** scope crosshair style: open centre (default), mil-dots, or a fine dot */
  reticle: 'open' | 'mil' | 'dot' = 'open';
  setReticle(r: 'open' | 'mil' | 'dot') {
    this.reticle = r;
    this.savePrefs();
    this.emit(true);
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
  /** The menu pick, unless it's a store gun this profile doesn't own. */
  usablePrimary(): WeaponId {
    const p = this.primary;
    if (STORE_GUNS.includes(p) && !this.profile?.owned.includes(`wpn-${p}`)) return 'rifle';
    return p;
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
  setName(n: string) {
    this.playerName = n.replace(/[^\w \-.]/g, '').slice(0, 16) || 'Operator';
    this.savePrefs();
    this.emit(true);
  }
  setQuality(q: Quality) {
    settings.quality = q;
    this.applyQuality();
    this.savePrefs();
    // rebuild the arena so grass density / shadows follow the setting
    if (this.state === 'menu') this.loadArena(this.arena);
    this.emit(true);
  }
  private applyQuality() {
    const q = QUALITY[settings.quality];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, q.pixelRatio));
    this.renderer.shadowMap.enabled = q.shadows;
    this.bloomPass.enabled = q.bloom;
    this.filmPass.enabled = q.post;
    this.onResize();
  }
  private savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ diff: this.diff.id, primary: this.primary, fullscreen: this.fullscreenPref, quality: settings.quality, name: this.playerName, reticle: this.reticle }));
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

  // ---------------------------------------------------------------- co-op
  /** Create or join a co-op room. */
  private ensureNet() {
    if (this.net) return;
    this.net = new Net();
    this.net.onMessage = (from, d) => this.onNet(from, d);
    this.net.onRoster = () => {
      this.syncRemotes();
      if (this.isHost && this.state === 'playing' && !this.battle) this.checkTeamWipe();
      this.emit(true);
    };
    this.net.onAccount = () => {
      if (this.net?.account) this.playerName = this.net.account.name.slice(0, 16);
      this.applyProfileLooks();
      this.emit(true);
    };
    this.net.onClose = () => {
      this.clearRemotes();
      this.emit(true);
    };
  }

  async connect(mode: 'create' | 'join', code = '') {
    this.ensureNet();
    if (!this.net) {
      this.net = new Net();
      this.net.onMessage = (from, d) => this.onNet(from, d);
      this.net.onRoster = () => {
        this.syncRemotes();
        if (this.isHost && this.state === 'playing') this.checkTeamWipe();
        this.emit(true);
      };
      this.net.onClose = () => {
        this.clearRemotes();
        this.emit(true);
      };
    }
    if (mode === 'create') await this.net.create(this.playerName);
    else await this.net.join(code, this.playerName);
    this.syncRemotes();
    this.emit(true);
  }

  leaveRoom() {
    this.net?.leave();
    this.clearRemotes();
    this.emit(true);
  }

  /** Host: start the co-op run for everyone. */
  hostStart() {
    if (!this.coop || !this.isHost) return;
    if (this.net!.mode === 'battle') return this.hostStartBattle();
    this.net!.all({ t: 'start', diff: this.diff.id, arena: 0 });
    this.net!.setStarted(true);
    this.start(this.diff.id, this.primary);
  }

  private syncRemotes() {
    const net = this.net;
    if (!net) return;
    const ids = new Set(net.players.map((p) => p.id));
    for (const [id, r] of this.remotes)
      if (!ids.has(id)) {
        this.scene.remove(r.group);
        this.remotes.delete(id);
      }
    net.players.forEach((p, i) => {
      if (p.id === net.id || this.remotes.has(p.id)) return;
      const r = new RemotePlayer(p.id, p.name, i);
      this.remotes.set(p.id, r);
      this.scene.add(r.group);
    });
  }

  private clearRemotes() {
    for (const r of this.remotes.values()) this.scene.remove(r.group);
    this.remotes.clear();
  }

  private onNet(from: string, d: NetMsg) {
    if (from === 'server') {
      // a player joined a mission already in progress: bring them in
      if (d.t === 'peer' && this.isHost && this.state !== 'menu' && !this.battle && typeof d.id === 'string') this.net!.to(d.id, { t: 'start', diff: this.diff.id, arena: this.arena });
      if (d.t === 'room' && this.battle && (d.prizes as number[])?.length) this.battle.pot = (d.prizes as number[])[0];
      if (d.t === 'aborted' && this.battle) {
        this.toLobby();
        this.coinNote(String(d.reason));
      }
      if (d.t === 'reward') {
        this.coinNote(`+${d.amount} COINS`);
        this.audio.play('coin', { volume: 0.8 });
      }
      if (d.t === 'bonus' && this.battle) this.battle.onBonus(String(d.kind), d.add as number, d.total as number);
      if (d.t === 'bounty' && this.battle) {
        const net = this.net!;
        if (d.total) net.bounties[String(d.id)] = d.total as number;
        else delete net.bounties[String(d.id)];
        const target = d.id === this.localId ? 'you' : this.battle.nameOf(String(d.id));
        if (d.paid) this.battle.log(`${d.paid === this.localId ? 'You' : this.battle.nameOf(String(d.paid))} claimed the ${d.amount}-coin bounty on ${target}`);
        else if (d.by) this.battle.log(`${d.by === this.localId ? 'You' : this.battle.nameOf(String(d.by))} put ${d.amount} coins on ${target}`);
        if (d.paid === this.localId) this.coinNote(`+${d.amount} COINS · BOUNTY CLAIMED`);
        if (d.id === this.localId && d.by) this.upNote(`There's a ${d.total}-coin bounty on your head`);
      }
      if (d.t === 'mastery') {
        if (d.up) {
          const lvl = MASTERY_LEVELS.find((m) => m.level === d.level);
          this.coinNote(`MASTERY · ${WEAPONS[d.w as WeaponId]?.name ?? d.w} ${lvl?.name ?? ''} CAMO UNLOCKED`);
          this.refreshAccount();
        }
      }
      if (d.t === 'chest') {
        if (d.practice) this.upNote('Treasure! (No chests in practice battles)');
        else {
          this.coinNote(`TREASURE CHEST FOUND · ${d.total} TO OPEN IN THE STORE`);
          this.audio.play('coin', { volume: 0.9 });
          this.refreshAccount();
        }
      }
      if (d.t === 'scores') {
        this.scores = d.scores as ScoreRow[];
        this.emit(true);
      }
      if (d.t === 'paid') {
        if (d.scores) this.scores = d.scores as ScoreRow[];
        // the last few shots may not have reached the server yet
        this.flushStats();
        setTimeout(() => this.net?.serverMsg({ t: 'scores' }), 900);
        // the match was cut short on the server (someone left): end it here too
        if (this.battle && this.battle.phase !== 'over') this.battle.forfeitEnd(String(d.id), String(d.name), String(d.why || ''));
        const bonus = ((d.bonus as Record<string, number>) || {})[this.localId] || 0;
        const mine = ((d.placings as { id: string; place: number; prize: number; paid: number }[]) || []).find((p) => p.id === this.localId);
        if (this.battle) {
          this.battle.bonusPaid = bonus;
          this.battle.myPrize = mine?.prize ?? 0;
          if (mine) this.battle.place = mine.place;
        }
        const ord = (n: number) => `${n}${n === 1 ? 'ST' : n === 2 ? 'ND' : n === 3 ? 'RD' : 'TH'}`;
        const fmt = (n: number) => n.toLocaleString('en-ZA');
        if (mine && mine.paid > 0) this.coinNote(`${ord(mine.place)} PLACE · ${mine.prize > 0 ? `+${fmt(mine.prize)} COINS` : 'NO PRIZE'}${mine.prize - mine.paid > 0 ? ` (${fmt(mine.prize - mine.paid)} profit)` : ''}${bonus ? ` · +${bonus} bonus` : ''}`);
        else this.coinNote(`${d.name} wins${(d.prize as number) > 0 ? ` ${fmt(d.prize as number)} coins` : ''}${bonus ? ` · +${bonus} bonus for you` : ''}`);
      }
      return;
    }
    if (this.battle && ['bhit', 'bdead', 'take', 'taken', 'drop', 'loot+', 'loot', 'spear', 'bend', 'placed', 'trap', 'ani', 'ahit', 'abite', 'adead', 'trs', 'dig', 'trdug', 'hole', 'tfire', 'bcrack', 'bmap', 'adreq', 'adrop', 'mortar', 'dshot'].includes(d.t)) {
      this.battle.onNet(from, d);
      return;
    }
    switch (d.t) {
      case 'bstart':
        if (!this.isHost) this.startBattle(d.field as string, (d.sp as Record<string, number>)[this.localId] ?? 0, d.diff as DifficultyId);
        break;
      case 'start':
        if (!this.isHost) this.start(d.diff as DifficultyId, this.primary, d.arena as number);
        break;
      case 'shatter':
      case 'helmoff': {
        const at = fromV3(d.p as V3).setY((d.p as V3)[1] + (d.t === 'shatter' ? 1.2 : 1.7));
        this.effects.sparksAt(at, 0x9fc8ff, d.t === 'shatter' ? 24 : 12);
        this.audio.play('clang', { pos: at, volume: 0.9, rate: d.t === 'shatter' ? 0.7 : 1.2 });
        if (performance.now() - (this.pvpHitAt.get(from) ?? -1e9) < 1500) this.popupText(d.t === 'shatter' ? 'PLATES BROKEN!' : 'HELMET OFF!');
        break;
      }
      case 'p': {
        const r = this.remotes.get(from);
        if (r) {
          r.apply(d.s as PState);
          this.battle?.calls.remoteDrone(from, (d.s as PState).dr);
        }
        break;
      }
      case 'rocket':
        if (this.state !== 'menu') this.rockets.fire(fromV3(d.o as V3), fromV3(d.d as V3), from, d.w as WeaponId, true);
        break;
      case 'rboom': {
        const at = fromV3(d.p as V3);
        this.rockets.removeNear(from, at);
        this.explodeRocket(at, from, d.w as WeaponId);
        break;
      }
      case 'shot': {
        const r = this.remotes.get(from);
        if (!r || this.state === 'menu') break;
        const m = r.muzzle();
        if (d.w === 'arc') this.effects.beam(m, fromV3(d.e as V3));
        else this.effects.tracer(m, fromV3(d.e as V3), this.remotes.get(from)?.ammo === 'inc' ? 0xff7a1a : this.tracerColor(this.net?.looksOf(from).tracer));
        this.effects.sparksAt(m, 0xffc070, 2);
        const w = WEAPONS[(d.w as WeaponId) || 'rifle'];
        this.audio.play(w.sound, { pos: m, volume: 0.6, reverb: 0.4, detune: 0.04 });
        break;
      }
      case 'hit':
        if (this.isHost) this.applyRemoteHit(from, d);
        break;
      case 'nade': {
        const owner = (d.owner as string) || from;
        if (owner === this.localId) break;
        // in battle every client runs every grenade and takes its own damage
        this.grenadeSys.throw(fromV3(d.o as V3), fromV3(d.v as V3), !this.isHost && !this.battle, owner);
        if (this.isHost && !d.owner) this.net!.all({ t: 'nade', o: d.o, v: d.v, owner: from });
        break;
      }
      case 'snap':
        if (!this.isHost) this.applySnap(d);
        break;
      case 'kill':
        this.onKillEvent(d);
        break;
      case 'bolt':
        if (!this.isHost) this.robots.spawnVisualBolt(fromV3(d.o as V3), fromV3(d.v as V3));
        break;
      case 'dmg':
        this.onLocalHit(d.a as number, fromV3(d.f as V3), fromV3(d.k as V3));
        break;
      case 'gate':
        if (!this.isHost && this.world.gates[d.i as number]) this.world.warnGate(this.world.gates[d.i as number], d.w as number);
        break;
      case 'banner':
        this.showBanner(d.a as string, d.b as string, d.c as number);
        break;
      case 'boom':
        if (!this.isHost) {
          const b = this.world.removeBarrel(d.i as number);
          if (b) {
            this.grenadeSys.explode(b.pos, true);
            if (this.battle) this.onBlast(b.pos, (d.by as string) || '', 220, 5.5);
          }
        }
        break;
      case 'pickup':
        if (this.isHost) this.grantPickup(from, d.k as string);
        break;
      case 'grant':
        if (d.k === 'med') this.healLocal();
        else this.refillGrenadesLocal();
        break;
      case 'cleared':
        if (!this.isHost) this.toIntermission();
        break;
      case 'deploy':
        if (!this.isHost) this.deployTo(d.arena as number);
        break;
      case 'victory':
        if (!this.isHost) this.finish();
        break;
      case 'gameover':
        if (!this.isHost) {
          this.player.health = 0;
          this.die(true);
        }
        break;
    }
  }

  // ---------------------------------------------------------------- battle mode
  /** Host: everyone to the chosen field, each at their own starting point. */
  hostStartBattle() {
    const net = this.net!;
    if (net.players.length < 2) {
      this.coinNote('Battle needs at least 2 players');
      return;
    }
    const f = getField(net.field);
    const order = net.players.map((p) => p.id).sort(() => Math.random() - 0.5);
    const step = Math.max(1, Math.floor(f.spawns.length / order.length));
    const sp: Record<string, number> = {};
    order.forEach((id, i) => (sp[id] = (i * step) % f.spawns.length));
    net.setStarted(true);
    net.all({ t: 'bstart', field: f.id, sp, diff: this.diff.id });
    this.startBattle(f.id, sp[this.localId], this.diff.id);
  }

  startBattle(fieldId: string, spawn: number, diff?: DifficultyId) {
    if (diff) this.diff = DIFFICULTIES[diff];
    this.audio.init();
    this.audio.resume();
    this.audio.setMuffled(false);
    this.battle?.dispose();
    const f = getField(fieldId);
    this.loadDef(f.arena, 0);
    this.battle = new Battle(this, f, this.net?.prizes[0] ?? 0);
    this.vm.setBattleLoadout();
    this.score = this.shots = this.hits = this.kills = this.headshots = 0;
    this.grenades = 0;
    this.runTime = 0;
    this.combo = 0;
    this.overdrive = 0;
    this.overdriveT = 0;
    this.vm.overdrive = false;
    this.finalScore = 0;
    this.newBest = false;
    this.battleEndT = 0;
    this.effects.clear();
    const at = f.spawns[spawn % f.spawns.length];
    this.player.reset(at.clone(), Math.atan2(at.x - f.centre.x, at.z - f.centre.z));
    this.battle.spawnPos.copy(at);
    this.player.health = PLAYER.maxHealth;
    this.resetArmor();
    this.vm.reset();
    this.vm.scene.visible = true;
    this.dying = false;
    this.dead = false;
    this.invulnT = 0;
    this.hurtFx = 0;
    this.throwPending = -1;
    this.showBanner('BUILD TIME · 30 SECONDS', 'Buy traps and cover with your coins. Nobody else can see what you place.', 4);
    this.state = 'playing';
    this.input.reset();
    this.input.enabled = true;
    this.requestLock();
    this.requestFullscreen();
    this.emit(true);
  }

  /** Battle over: show the result in a few seconds. */
  endBattleSoon(won: boolean) {
    this.battleWon = won;
    this.battleEndT = 4;
  }

  private finalizeBattle() {
    this.finalScore = this.kills;
    this.state = this.battleWon ? 'victory' : 'gameover';
    this.input.enabled = false;
    this.dead = false;
    this.dying = false;
    if (this.isHost) this.net?.setStarted(false);
    if (document.pointerLockElement) document.exitPointerLock();
    this.emit(true);
  }

  /** Co-op: leave the match but stay in the room. */
  toLobby() {
    this.battle?.dispose();
    this.battle = null;
    this.battleEndT = 0;
    this.enemies.clear();
    this.robots.clear();
    this.grenadeSys.clear();
    this.effects.clear();
    if (this.isHost) this.net?.setStarted(false);
    this.loadArena(0);
    this.state = 'menu';
    this.dead = false;
    this.dying = false;
    this.input.enabled = false;
    if (document.pointerLockElement) document.exitPointerLock();
    this.exitFullscreen();
    this.emit(true);
  }

  // --- small helpers the battle code uses
  popupText(s: string) {
    this.popup = s;
    this.popupId++;
  }
  coinNote(s: string) {
    this.coinMsg = s;
    this.coinMsgId++;
    this.emit(true);
  }
  emitNow() {
    this.emit(true);
  }
  hitFeedback(kill: boolean, head: boolean) {
    this.showHitmarker(kill, head);
    this.audio.play('hit', { volume: 0.7 });
  }
  /** Damage the local player. `silent` is for damage over time (lava): no invulnerability window. */
  hurt(dmg: number, from: THREE.Vector3, knock: THREE.Vector3, by = '', silent = false, kind: '' | 'head' | 'blast' = '', ammo?: AmmoId) {
    if (this.battle && by) this.battle.lastAttacker = by;
    if (silent) {
      if (this.dead || this.dying || this.debug.invulnerable) return;
      this.player.health = Math.max(0, this.player.health - dmg);
      this.hurtFx = Math.min(1, this.hurtFx + dmg / 20);
      if (this.player.health <= 0) this.die();
      return;
    }
    this.onLocalHit(dmg, from, knock, kind, ammo);
  }

  // ---------------------------------------------------------------- stats
  /** shots, hits and kills since the last batch sent to the server */
  statB = new StatBatch();
  private statT = 10;
  /** the match scoreboard (from the server), and whether Tab is held */
  scores: ScoreRow[] | null = null;
  scoresHeld = false;
  private scoresT = 0;
  /** Send what's been counted (every 10 s, and on kills, deaths and the end of a match). */
  flushStats() {
    this.statT = 10;
    if (!this.coop || !this.net?.account) return;
    const m = this.statB.take();
    if (m) this.net.serverMsg({ t: 'stat', ...m });
  }
  showScores(on: boolean) {
    if (on === this.scoresHeld) return;
    this.scoresHeld = on && this.coop;
    this.scoresT = 0;
    this.emit(true);
  }

  // ---------------------------------------------------------------- body armour
  armorS: ArmorState = { armor: 0, plates: false, helm: 0 };
  /** when I last shot each player (for the 'plates broken' callout) */
  private pvpHitAt = new Map<string, number>();
  private armorCd = 0;
  /** The vest you're wearing (bought in the store), if any. */
  get vest() {
    const id = this.profile?.equipped.armor as VestId | undefined;
    return id && VESTS[id] && this.profile!.owned.includes(id) ? VESTS[id] : null;
  }
  get helmet() {
    const id = this.profile?.equipped.helmet as HelmetId | undefined;
    return id && HELMETS[id] && this.profile!.owned.includes(id) ? HELMETS[id] : null;
  }
  get armorMax() {
    return this.vest?.armor ?? BARE_ARMOR;
  }
  /** A fresh life: your vest, plates and helmet are back. */
  resetArmor() {
    const v = this.vest;
    this.armorS = { armor: v?.armor ?? 0, plates: !!v?.plates, helm: this.helmet?.hits ?? 0 };
    this.player.weight = v?.weight ?? 1;
  }
  refillArmor() {
    const v = this.vest;
    this.armorS = { armor: this.armorMax, plates: !!v?.plates, helm: this.helmet?.hits ?? 0 };
  }
  /** Armour plate pickup. Returns false if you're already full. */
  addArmor(n: number) {
    if (this.armorS.armor >= this.armorMax - 0.5) return false;
    this.armorS.armor = Math.min(this.armorMax, this.armorS.armor + n);
    this.emit(true);
    return true;
  }

  // ---------------------------------------------------------------- arenas
  private loadArena(index: number) {
    this.loadDef(ARENAS[index], index);
  }

  private loadDef(def: ArenaDef, index: number) {
    this.arenaDef = def;
    this.renderer.toneMappingExposure = def.exposure ?? 1.05;
    this.bloomPass.strength = def.bloom ?? 0.45;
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
    this.world = new World(this.scene, this.renderer, def);
    this.player.ground = this.world.heightAt;
    this.camera.far = def.far ?? 240;
    this.camera.updateProjectionMatrix();
    this.vm.scene.environment = this.scene.environment;
    this.vm.scene.environmentIntensity = 0.9;
    this.effects = new Effects(this.scene);
    this.enemies = new EnemyManager(this.scene, this.audio, this.effects, this.diff, this.world.half);
    this.enemies.onKill = (d, counter) => this.onDroneKill(d, counter);
    this.robots = new RobotManager(this.scene, this.world, this.audio, this.effects, this.diff);
    this.robots.onKill = (r, head) => this.onRobotKill(r, head);
    this.robots.onBolt = (o, v) => this.net?.all({ t: 'bolt', o: v3(o), v: v3(v) });
    this.grenadeSys = new Grenades(this.scene, this.audio, this.effects);
    this.grenadeSys.onExplode = (p, owner) => this.onBlast(p, owner, GRENADE_DAMAGE, GRENADE_RADIUS);
    this.grenadeSys.ground = this.world.heightAt;
    this.rockets = new Rockets(this.scene, this.world, this.effects);
    this.rockets.hitTest = (o, d, maxT, owner) => this.rocketHitTest(o, d, maxT, owner);
    this.rockets.onImpact = (r, at) => {
      this.net?.all({ t: 'rboom', p: v3(at), w: r.weapon });
      this.explodeRocket(at, r.owner, r.weapon);
    };
    this.objectives = new Objectives(this.scene, this.world, def);
    this.muzzleLight = new THREE.PointLight(0xffb060, 0, 14, 1.6);
    this.scene.add(this.muzzleLight);
    for (const r of this.remotes.values()) this.scene.add(r.group);
    this.medkitActive = true;
    this.ammoActive = true;
    this.onResize();
  }

  // ---------------------------------------------------------------- flow
  start(diff?: DifficultyId, primary?: WeaponId, arena = 0) {
    if (diff) this.diff = DIFFICULTIES[diff];
    if (primary) this.primary = primary;
    this.savePrefs();
    this.best = this.readBest(this.diff.id);
    this.audio.init();
    this.audio.startRain();
    this.audio.resume();
    this.audio.setMuffled(false);
    this.loadArena(arena);
    this.vm.clearMods();
    this.vm.setLoadout(this.usablePrimary());
    this.score = this.shots = this.hits = this.kills = this.headshots = 0;
    this.teamKills.clear();
    this.comboBy.clear();
    this.runTime = 0;
    this.grenades = 3;
    this.newBest = false;
    this.finalScore = 0;
    this.combo = 0;
    this.overdrive = 0;
    this.overdriveT = 0;
    this.player.health = PLAYER.maxHealth;
    this.resetArmor();
    this.enterArena();
    this.requestLock();
    this.requestFullscreen();
    this.emit(true);
  }

  private enterArena() {
    this.effects.clear();
    this.player.reset(this.world.playerStart.clone().add(this.spawnOffset()), this.world.playerYaw);
    this.vm.reset();
    this.vm.overdrive = this.overdriveT > 0;
    this.vm.scene.visible = true;
    this.medkitT = this.ammoT = 0;
    this.invulnT = 0;
    this.hurtFx = 0;
    this.dying = false;
    this.dead = false;
    this.endT = 0;
    this.pending = [];
    this.finaleQueue = [];
    this.lastGate = -1;
    this.throwPending = -1;
    this.arenaT = 0;
    this.spawnT = this.arena === 0 ? 0.15 : 1.2;
    const a = ARENAS[this.arena];
    this.showBanner(a.name.toUpperCase(), a.objective.brief, 3.5);
    this.state = 'playing';
    this.input.reset();
    this.input.enabled = true;
  }

  /** Spread co-op players out a little at spawn. */
  private spawnOffset() {
    if (!this.net || !this.net.inRoom) return new THREE.Vector3();
    const idx = Math.max(0, this.net.players.findIndex((p) => p.id === this.net!.id));
    return new THREE.Vector3((idx % 2 ? 1 : -1) * Math.ceil(idx / 2) * 1.6, 0, 0);
  }

  restart() {
    if (this.battle) {
      this.toLobby();
      return;
    }
    if (this.coop) {
      if (this.isHost) this.hostStart();
      return;
    }
    this.start();
  }

  /** Called from the armory screen between arenas (host only in co-op). */
  continueToNextArena(primary?: WeaponId) {
    if (this.state !== 'intermission') return;
    if (primary) this.primary = primary;
    if (this.coop && !this.isHost) return;
    const next = this.arena + 1;
    this.net?.all({ t: 'deploy', arena: next });
    this.deployTo(next);
  }

  private deployTo(next: number) {
    this.savePrefs();
    this.loadArena(next);
    this.vm.clearMods();
    this.vm.setLoadout(this.usablePrimary());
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
    if (!this.coop) {
      // solo: freeze the world; co-op keeps running underneath the menu
      this.audio.setMuffled(true);
      this.audio.suspend();
    }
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
    this.battle?.dispose();
    this.battle = null;
    this.battleEndT = 0;
    this.enemies.clear();
    this.robots.clear();
    this.grenadeSys.clear();
    this.effects.clear();
    if (this.coop) {
      this.net!.setStarted(false);
      this.leaveRoom();
    }
    this.loadArena(0);
    this.state = 'menu';
    this.dead = false;
    this.dying = false;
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
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.vm.setAspect(w / h);
    const scale = (h * this.renderer.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(this.baseFov / 2)));
    this.effects?.setPointScale(scale);
  };

  // ---------------------------------------------------------------- pressure (host)
  private teamSize() {
    return 1 + (this.coop ? this.remotes.size : 0);
  }

  private pickType(): SpawnType {
    const w = ARENAS[this.arena].pressure.weights;
    // ease in: no heavies / robots in the opening seconds of the first arena
    const early = this.arena === 0 && this.arenaT < 20;
    const rw = w.rushers;
    const hw = early ? 0 : w.heavies;
    const bw = early ? 0 : w.robots;
    const r = Math.random() * (rw + hw + bw);
    return r < rw ? 'rusher' : r < rw + hw ? 'heavy' : 'robot';
  }

  private queueSpawn(type: SpawnType) {
    const gi = this.pickGate();
    this.lastGate = gi;
    const gate = this.world.gates[gi];
    const first = this.arena === 0 && this.kills === 0 && this.pending.length === 0 && this.enemies.aliveCount === 0 && this.arenaT < 3;
    const warn = first ? 1.0 : 1.4;
    const w = warn + (type === 'robot' ? 0.6 : 0);
    this.world.warnGate(gate, w);
    this.net?.all({ t: 'gate', i: gi, w });
    this.audio.play('alarm', { pos: gate.entry, volume: 0.9 });
    this.pending.push({ type, gate, t: warn });
  }

  private pickGate(): number {
    const gates = this.world.gates;
    if (this.lastGate === -1) return 0;
    let idx = Math.floor(Math.random() * gates.length);
    if (idx === this.lastGate && Math.random() < 0.7) idx = (idx + 1) % gates.length;
    return idx;
  }

  private updatePressure(dt: number) {
    const pr = ARENAS[this.arena].pressure;
    const n = this.teamSize();
    const o = this.objectives;
    const prog = Math.min(1, o.done / o.total + (o.def.type === 'hold' ? o.progress[0] : 0));
    const maxAlive = Math.round((pr.maxAlive + Math.floor(prog * 3)) * Math.min(1.4, this.diff.count) * (1 + 0.4 * (n - 1)));
    const interval = pr.interval / (1 + 0.25 * (n - 1)) / Math.max(0.6, this.diff.count);
    const alive = this.enemies.aliveCount + this.robots.aliveCount + this.pending.length;
    this.spawnT -= dt;
    if (o.phase === 'extract' && this.finaleQueue.length) {
      if (this.spawnT <= 0) {
        this.queueSpawn(this.finaleQueue.shift()!);
        this.spawnT = 0.6;
      }
    } else if (o.phase !== 'done' && this.spawnT <= 0 && alive < maxAlive) {
      this.queueSpawn(this.pickType());
      this.spawnT = interval * (0.7 + Math.random() * 0.6) * (o.phase === 'extract' ? 1.5 : 1);
    }
    for (const p of [...this.pending]) {
      p.t -= dt;
      if (p.t <= 0) {
        if (p.type === 'robot') this.robots.spawn(p.gate.groundSpawn, p.gate.groundEntry);
        else this.enemies.spawn(p.type, p.gate.spawn, p.gate.entry, 1 + this.arena + Math.floor(prog * 2));
        this.pending.splice(this.pending.indexOf(p), 1);
      }
    }
  }

  private updateObjective(dt: number) {
    const players: ObjPlayer[] = [{ id: this.localId, pos: this.player.pos, alive: !this.dead && !this.dying, interact: this.state === 'playing' && this.input.down('KeyE') && !this.dead }];
    for (const r of this.remotes.values()) players.push({ id: r.id, pos: r.pos, alive: r.alive, interact: r.interact });
    const o = this.objectives;
    const ev = o.update(dt, players);
    if (ev.pointDone !== undefined) {
      const pts = Math.round(400 * this.diff.scoreMul);
      this.score += pts;
      const left = o.total - o.done;
      const msg = o.def.type === 'collect' ? `DRIVE RECOVERED · ${o.done}/${o.total}` : o.def.type === 'repair' ? `GENERATOR ONLINE · ${o.done}/${o.total}` : 'ZONE SECURED';
      if (left > 0) this.broadcastBanner(msg, `+${pts}`, 2);
      this.audio.play('pickup', { volume: 0.8 });
    }
    if (ev.objectiveDone) {
      const p = ARENAS[this.arena].pressure.finale;
      const n = (v: number) => (v > 0 ? Math.max(1, Math.round(v * this.diff.count * (1 + 0.3 * (this.teamSize() - 1)))) : 0);
      const q: SpawnType[] = [];
      for (let i = 0; i < n(p.rushers); i++) q.push('rusher');
      for (let i = 0; i < n(p.heavies); i++) q.splice(Math.floor(Math.random() * (q.length + 1)), 0, 'heavy');
      for (let i = 0; i < n(p.robots); i++) q.splice(Math.floor(Math.random() * (q.length + 1)), 0, 'robot');
      this.finaleQueue = q;
      this.spawnT = 1.5;
      this.score += Math.round(1500 * (this.arena + 1) * this.diff.scoreMul);
      this.broadcastBanner('OBJECTIVE COMPLETE', `GET TO EXTRACTION: ${ARENAS[this.arena].extractionLabel.toUpperCase()}`, 4);
      this.audio.play('waveStart', { volume: 0.4 });
      if (!this.coop) this.slowT = 0.9;
    }
    if (ev.extracted) {
      if (this.coop) this.net!.reward(this.arena, this.arena === ARENAS.length - 1);
      this.score += Math.round(1000 * (this.arena + 1) * this.diff.scoreMul);
      this.audio.play('waveClear', { volume: 0.6 });
      if (this.arena === ARENAS.length - 1) {
        this.net?.all({ t: 'victory' });
        this.finish();
      } else {
        this.net?.all({ t: 'cleared' });
        this.toIntermission();
      }
    }
  }

  private broadcastBanner(a: string, b: string, c: number) {
    this.showBanner(a, b, c);
    this.net?.all({ t: 'banner', a, b, c });
  }

  /** Battle: rebuild the world for the next map (keeps guns, health and lives). */
  loadBattleWorld(def: ArenaDef) {
    this.loadDef(def, 0);
  }
  addShake(n: number) {
    this.shake = Math.max(this.shake, n);
  }

  showBanner(title: string, sub: string, t: number) {
    this.banner = title;
    this.bannerSub = sub;
    this.bannerT = t;
  }

  showCallout(s: string) {
    this.callout = s;
    this.calloutId++;
  }

  private toIntermission() {
    this.state = 'intermission';
    this.input.enabled = false;
    this.input.reset();
    this.vm.refill();
    this.enemies.clear();
    this.robots.clear();
    this.grenadeSys.clear();
    this.pending = [];
    this.finaleQueue = [];
    if (this.dead) this.player.health = 75;
    else this.player.health = Math.min(PLAYER.maxHealth, Math.max(this.player.health, 0) + this.diff.waveHeal);
    this.dead = false;
    if (document.pointerLockElement) document.exitPointerLock();
    this.emit(true);
  }

  get remaining() {
    return this.pending.length + this.enemies.aliveCount + this.robots.aliveCount;
  }

  // ---------------------------------------------------------------- combat
  private targets(): Target[] {
    const t: Target[] = [{ id: this.localId, pos: this.player.pos, eyeY: this.player.eyeY, alive: !this.dead && !this.dying }];
    for (const r of this.remotes.values()) t.push(r.target());
    return t;
  }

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
    const quiet = this.vm.silenced;
    this.audio.play(def.sound, { volume: quiet ? 0.3 : def.id === 'smg' ? 0.7 : 0.9, reverb: quiet ? 0.15 : def.id === 'marksman' ? 0.9 : 0.55, detune: 0.03, rate: quiet ? 1.6 : 1 });
    const adsK = 1 - this.vm.adsT * 0.45;
    this.player.kick(def.recoilPitch * adsK * this.vm.recoilMul, (Math.random() - 0.5) * def.recoilYaw * 2 * this.vm.recoilMul);

    const origin = this.camera.getWorldPosition(new THREE.Vector3());
    const fwd = this.camera.getWorldDirection(new THREE.Vector3());
    if (def.mode === 'melee') return this.stab(origin, fwd);
    if (def.mode === 'throw') {
      this.battle?.throwSpear(origin.clone().addScaledVector(fwd, 0.6), fwd);
      this.emit(true);
      return;
    }
    if (def.mode === 'rocket') {
      const spread = this.vm.spread(Math.min(1, Math.hypot(this.player.vel.x, this.player.vel.z) / PLAYER.sprint), this.player.grounded, this.player.crouched);
      const dir = fwd.clone().add(new THREE.Vector3((Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread)).normalize();
      const start = origin.clone().addScaledVector(dir, 0.9).add(new THREE.Vector3(0, -0.08, 0));
      this.rockets.fire(start, dir, this.localId, def.id, false);
      this.net?.all({ t: 'rocket', o: v3(start), d: v3(dir), w: def.id });
      this.audio.play('rocket', { volume: 0.9 });
      this.player.kick(def.recoilPitch * this.vm.recoilMul, (Math.random() - 0.5) * def.recoilYaw);
      this.shake = Math.max(this.shake, 0.25);
      this.shots++;
      this.emit(true);
      return;
    }
    if (this.coop) this.statB.fired(def.id);
    const right = new THREE.Vector3().crossVectors(fwd, this.camera.up).normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
    const speed01 = Math.min(1, Math.hypot(this.player.vel.x, this.player.vel.z) / PLAYER.sprint);
    const spread = this.vm.spread(speed01, this.player.grounded, this.player.crouched);
    const muzzle = this.camera.localToWorld(this.vm.muzzleWorld.clone());
    this.muzzleLight.position.copy(muzzle);
    this.muzzleLight.intensity = 30 * Math.min(1.6, def.flashScale);
    this.muzzleFresh = true;
    const ammo = this.vm.ammoOf(def.id);
    const AD = ammo ? AMMO[ammo] : null;
    // special rounds: overall damage, plus the hollow-point bonus on things with no armour (robots, drones, animals)
    const dmgMul = (this.overdriveT > 0 ? 1.5 : 1) * this.vm.damageMul * (AD?.dmg ?? 1) * (AD?.bare ?? 1);
    const pvpAmmo = AD?.dmg ?? 1;
    const tracerCol = AD?.tracer ?? this.tracerColor(this.profile?.equipped.tracer);

    let anyHit = false;
    let anyKill = false;
    let anyHead = false;
    let firstEnd: THREE.Vector3 | null = null;
    const pvp = new Map<string, number>();
    for (let pI = 0; pI < def.pellets; pI++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * spread;
      const dir = fwd.clone().addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
      let worldT = def.range;
      let worldC: Collider | null = null;
      const normal = new THREE.Vector3(0, 1, 0);
      let groundHit = false;
      const tg = this.world.rayGround(origin, dir, worldT);
      if (tg >= 0 && tg < worldT) {
        worldT = tg;
        groundHit = true;
      }
      for (const c of this.world.colliders) {
        if (c.playerOnly) continue;
        const t = rayBox(origin, dir, c, worldT, this.tmpN);
        if (t >= 0 && t < worldT) {
          worldT = t;
          worldC = c;
          normal.copy(this.tmpN);
          groundHit = false;
        }
      }
      if (groundHit) {
        if (this.arenaDef.terrain) {
          const gp = origin.clone().addScaledVector(dir, worldT);
          this.arenaDef.terrain.normal(gp.x, gp.z, normal);
        } else normal.set(0, 1, 0);
      }
      const dHit = this.enemies.raycast(origin, dir, worldT);
      const rHit = this.robots.raycast(origin, dir, dHit ? dHit.dist : worldT);
      if (this.battle) {
        // other players: the closest body in front of anything else
        let pHit: { id: string; dist: number; head: boolean } | null = null;
        const lim = Math.min(worldT, dHit ? dHit.dist : Infinity, rHit ? rHit.dist : Infinity);
        for (const rp of this.remotes.values()) {
          const h = rp.raycast(origin, dir, lim);
          if (h && (!pHit || h.dist < pHit.dist)) pHit = { id: rp.id, ...h };
        }
        const aHit = this.battle.animals.raycast(origin, dir, pHit ? pHit.dist : lim);
        if (aHit) {
          this.battle.hitAnimal(aHit.animal.id, def.damage * dmgMul);
          anyHit = true;
          const hp = origin.clone().addScaledVector(dir, aHit.dist);
          this.effects.sparksAt(hp, 0xb02020, 4);
          if (pI < 3) this.effects.tracer(muzzle, hp, tracerCol);
          if (!firstEnd) firstEnd = hp;
          continue;
        }
        if (pHit) {
          const fall = pHit.dist > def.range * 0.4 ? Math.max(0.35, 1 - (pHit.dist - def.range * 0.4) / (def.range * 0.6)) : 1;
          pvp.set(pHit.id, (pvp.get(pHit.id) ?? 0) + def.damage * pvpAmmo * (PVP_SCALE[def.id] ?? 1) * fall * (pHit.head ? (def.id === 'needle' ? 2.4 : 1.8) : 1));
          anyHit = true;
          anyHead ||= pHit.head;
          const hp = origin.clone().addScaledVector(dir, pHit.dist);
          this.effects.sparksAt(hp, 0xff4040, 4);
          if (pI < 3) this.effects.tracer(muzzle, hp, tracerCol);
          if (!firstEnd) firstEnd = hp;
          continue;
        }
      }
      const falloff = (dist: number) => (dist > def.range * 0.4 ? Math.max(0.35, 1 - (dist - def.range * 0.4) / (def.range * 0.6)) : 1);
      let endDist = worldT;
      if (rHit) {
        endDist = rHit.dist;
        const point = origin.clone().addScaledVector(dir, rHit.dist);
        const dmg = def.damage * falloff(rHit.dist) * dmgMul;
        if (this.isHost) {
          this.creditTo = this.localId;
          anyKill = this.robots.damage(rHit.robot, dmg, point, rHit.head) || anyKill;
        } else {
          this.robots.flash(rHit.robot, point, rHit.head);
          this.net!.host({ t: 'hit', k: 'r', id: rHit.robot.id, dmg, head: rHit.head, p: v3(point) });
        }
        anyHit = true;
        anyHead ||= rHit.head;
      } else if (dHit) {
        endDist = dHit.dist;
        const point = origin.clone().addScaledVector(dir, dHit.dist);
        const dmg = def.damage * falloff(dHit.dist) * dmgMul;
        if (this.isHost) {
          this.creditTo = this.localId;
          anyKill = this.enemies.damage(dHit.drone, dmg, point) || anyKill;
        } else {
          this.enemies.flash(dHit.drone, point);
          this.net!.host({ t: 'hit', k: 'd', id: dHit.drone.id, dmg, p: v3(point) });
        }
        anyHit = true;
      } else if (worldT < def.range) {
        const point = origin.clone().addScaledVector(dir, worldT);
        if (pI < 4) this.effects.impact(point, normal);
        const bi = worldC ? this.world.barrelIndexFor(worldC) : -1;
        if (bi >= 0) {
          if (this.isHost) this.damageBarrel(bi, def.damage * dmgMul, this.localId);
          else this.net!.host({ t: 'hit', k: 'b', id: bi, dmg: def.damage * dmgMul });
        }
      }
      const end = origin.clone().addScaledVector(dir, Math.min(endDist, def.range));
      if (!firstEnd) firstEnd = end;
      if (def.id === 'arc') this.effects.beam(muzzle, end);
      else if (pI < 3) this.effects.tracer(muzzle, end, tracerCol);
    }
    if (firstEnd && this.coop) this.net!.all({ t: 'shot', e: v3(firstEnd), w: def.id, q: quiet ? 1 : 0 });
    for (const [id, dmg] of pvp) {
      this.net!.to(id, { t: 'bhit', dmg: +dmg.toFixed(1), head: anyHead, w: def.id, f: v3(origin), am: ammo });
      this.pvpHitAt.set(id, performance.now());
    }
    // explosive tips: the round bursts where it hits and splashes anyone close by
    if (ammo === 'exp' && firstEnd && this.battle) {
      this.effects.explosion(firstEnd, false, 0xffa040);
      this.audio.play('grenadeBoom', { pos: firstEnd, volume: 0.3, rate: 1.7 });
      for (const rp of this.remotes.values()) {
        if (!rp.alive || pvp.has(rp.id)) continue;
        const d = rp.pos.clone().setY(rp.pos.y + 1).distanceTo(firstEnd);
        if (d > SPLASH_R) continue;
        const splash = def.damage * (PVP_SCALE[def.id] ?? 1) * SPLASH_SHARE * (1 - d / (SPLASH_R * 1.5));
        this.net!.to(rp.id, { t: 'bhit', dmg: +splash.toFixed(1), head: false, w: def.id, f: v3(firstEnd), am: 'exp', splash: 1 });
        this.pvpHitAt.set(rp.id, performance.now());
      }
    }
    if (anyHit) {
      this.hits++;
      if (this.coop) this.statB.hit(def.id, anyHead, [...pvp.values()].reduce((a, b) => a + b, 0));
      if (anyHead) {
        this.headshots++;
        this.audio.play('headshot', { volume: 0.8 });
      }
      this.audio.play('hit', { volume: anyKill ? 0.9 : 0.7, rate: anyKill ? 0.8 : 1 });
      this.showHitmarker(anyKill, anyHead, [...pvp.keys()].some((id) => (this.remotes.get(id)?.armorFrac ?? 0) > 0));
    }
    this.emit(true);
  }

  // ---------------------------------------------------------------- rockets
  private rocketHitTest(o: THREE.Vector3, d: THREE.Vector3, maxT: number, owner: string) {
    let best = -1;
    const dh = this.enemies.raycast(o, d, maxT);
    if (dh) best = dh.dist;
    const rh = this.robots.raycast(o, d, best >= 0 ? best : maxT);
    if (rh) best = rh.dist;
    if (this.battle) {
      for (const rp of this.remotes.values()) {
        if (rp.id === owner) continue;
        const h = rp.raycast(o, d, best >= 0 ? best : maxT);
        if (h) best = h.dist;
      }
      const ah = this.battle.animals.raycast(o, d, best >= 0 ? best : maxT);
      if (ah) best = ah.dist;
    }
    // proximity fuse: a near miss still goes off next to the target
    const fuse = (c: THREE.Vector3, r: number) => {
      const t = THREE.MathUtils.clamp((c.x - o.x) * d.x + (c.y - o.y) * d.y + (c.z - o.z) * d.z, 0, maxT);
      const dx = o.x + d.x * t - c.x, dy = o.y + d.y * t - c.y, dz = o.z + d.z * t - c.z;
      if (dx * dx + dy * dy + dz * dz < r * r && (best < 0 || t < best)) best = t;
    };
    const tmp = new THREE.Vector3();
    for (const dr of this.enemies.drones) fuse(dr.pos, dr.hitRadius + 1.1);
    for (const rb of this.robots.robots) if (rb.hp > 0) fuse(tmp.set(rb.pos.x, rb.pos.y + 1.2, rb.pos.z), 1.6);
    if (this.battle) {
      for (const rp of this.remotes.values()) if (rp.id !== owner && rp.alive) fuse(tmp.set(rp.pos.x, rp.pos.y + 0.9, rp.pos.z), 1.3);
      for (const a of this.battle.animals.list) if (a.state !== 'dead') fuse(tmp.set(a.pos.x, a.pos.y + 0.6, a.pos.z), 1.6);
    }
    return best;
  }

  /** A rocket went off: same blast for everyone; damage follows the usual rules (host in missions). */
  private explodeRocket(at: THREE.Vector3, owner: string, w: WeaponId) {
    const spec = ROCKET_SPEC[w] ?? { radius: 5, playerDmg: 100 };
    this.grenadeSys.explode(at, true);
    this.effects.explosion(at, true, 0xff7a30);
    const dmg = WEAPONS[w]?.damage ?? 200;
    if (this.battle) {
      this.onBlast(at, owner, dmg, spec.radius, spec.playerDmg);
    } else if (this.isHost) this.onBlast(at, owner, dmg, spec.radius);
  }

  /** Bought tracer colours (rainbow picks a new hue every shot). */
  tracerColor(id?: string) {
    const v = COS_BY_ID[id ?? '']?.value;
    if (!v) return 0xffe2a0;
    if (v === 'rainbow') return new THREE.Color().setHSL(Math.random(), 1, 0.6).getHex();
    return parseInt(v.slice(1), 16);
  }

  /** A mortar shell landing (battle call-in): the same blast as a bazooka rocket. */
  mortarShell(at: THREE.Vector3, by: string) {
    this.explodeRocket(at, by, 'bazooka');
  }

  // ---------------------------------------------------------------- profile looks and gun upgrades
  /** Starting pistol, gun skin and character skin from the signed-in profile. */
  applyProfileLooks() {
    const p = this.profile;
    const pistol = p?.equipped.pistol ? (STORE_BY_ID[p.equipped.pistol]?.weapon as WeaponId | undefined) : undefined;
    const side = pistol && WEAPONS[pistol] ? pistol : 'pistol';
    if (this.vm.sidearm !== side) {
      const i = this.vm.slots.indexOf(this.vm.sidearm);
      this.vm.sidearm = side;
      if (i >= 0 && this.state === 'menu') this.vm.slots[i] = side;
    }
    const gs = p?.equipped.gunskin ? STORE_BY_ID[p.equipped.gunskin]?.colors : undefined;
    this.vm.setSkin(gs ?? null);
    this.vm.setCamos(Object.fromEntries(Object.entries(p?.equipped.gcamo ?? {}).filter(([, l]) => l > 0).map(([gun, l]) => [gun, MASTERY_CAMOS[l]])));
    this.vm.setOwned(p?.equipped.att);
    this.vm.setAmmo(p?.equipped.ammo, p?.owned ?? []);
    this.vm.kills = p?.equipped.mastery ?? {};
  }

  upMenu = false;
  upMsg = '';
  private upMsgT = 0;
  upHintT = 0;

  /** Can coins be spent right now? (signed in, in a co-op match) */
  get canUpgrade() {
    return !!this.net?.account && this.coop && (this.state === 'playing' || this.state === 'paused') && !!this.net.roomStarted;
  }

  upgradeOptions() {
    const vm = this.vm;
    const fav = (this.profile?.equipped.fav || 'rifle') as WeaponId;
    const gun = vm.isGun && !vm.def.id.startsWith('knife');
    const rocket = vm.def.mode === 'rocket';
    const primary = vm.slots.find((s) => !['pistol', 'viper', 'needle', 'magnum', 'knife', 'spear'].includes(s));
    const coins = this.net?.account?.coins ?? 0;
    const priceOf = (id: UpgradeId) => (id === 'swap' && STORE_GUNS.includes(fav) ? PREMIUM_SWAP_PRICE : id === 'armor' ? ARMOR_REFILL_PRICE : UPGRADES[id].price);
    const opt = (id: UpgradeId, key: string, label: string, why: string) => ({ id, key, label, price: priceOf(id), why: why || (coins < priceOf(id) ? 'Not enough coins' : '') });
    return [
      opt('swap', '1', `Swap to ${WEAPONS[fav].name}`, !primary ? 'Pick up a gun first' : primary === fav ? 'Already your favourite' : ''),
      ...(['scope', 'silencer', 'grip', 'mag'] as const).map((k, i) => {
        const t = gun && !rocket ? vm.nextTier(k) : 0;
        const name = t ? attTier(k, t)!.name : UPGRADES[k].name;
        return opt(k, String(i + 2), name, !gun || rocket ? 'Needs a gun' : !t ? (ATT_GUNS[vm.id]?.[k] ? 'Already the best' : 'Doesn’t fit this gun') : '');
      }),
      opt(
        'armor',
        '6',
        `Armour plates (to ${this.armorMax}${this.vest?.plates ? ' + plates' : ''})`,
        this.armorCd > 0 ? `Ready in ${Math.ceil(this.armorCd)}s` : this.armorS.armor >= this.armorMax - 0.5 && this.armorS.plates === !!this.vest?.plates && this.armorS.helm === (this.helmet?.hits ?? 0) ? 'Armour full' : '',
      ),
    ];
  }

  private async buyUpgrade(id: UpgradeId) {
    const o = this.upgradeOptions().find((x) => x.id === id)!;
    if (o.why) {
      this.upNote(o.why);
      return;
    }
    const err = await this.net!.buy(`up:${id}`);
    if (err) return this.upNote(err);
    if (id === 'armor') {
      this.refillArmor();
      this.armorCd = 15;
      this.upNote('Armour refilled');
    } else if (id === 'swap') {
      const fav = (this.profile?.equipped.fav || 'rifle') as WeaponId;
      this.vm.give(fav);
      this.vm.switchTo(this.vm.slots.indexOf(fav));
      this.upNote(`${WEAPONS[fav].name} ready`);
    } else {
      const t = this.vm.nextTier(id);
      this.vm.attach(id);
      this.upNote(`${attTier(id, t)?.name ?? UPGRADES[id].name} fitted`);
    }
    this.audio.play('pickupAmmo', { volume: 0.6 });
    this.upMenu = false;
    this.emit(true);
  }

  private upNote(m: string) {
    this.upMsg = m;
    this.upMsgT = 2.5;
    this.emit(true);
  }

  /** Called from the input loop: U opens the upgrade menu, 1–4 buy. Returns true if it used the keys. */
  private handleUpgradeKeys() {
    const inp = this.input;
    this.showScores(inp.keys.has('Tab'));
    if (inp.pressed.has('KeyU')) {
      if (!this.canUpgrade) this.upNote(this.net?.account ? 'Coins work in co-op matches' : 'Sign in to use coins');
      else this.upMenu = !this.upMenu;
    }
    if (!this.upMenu) return false;
    const map: Record<string, UpgradeId> = { Digit1: 'swap', Digit2: 'scope', Digit3: 'silencer', Digit4: 'grip', Digit5: 'mag', Digit6: 'armor' };
    for (const [k, id] of Object.entries(map)) if (inp.pressed.has(k)) this.buyUpgrade(id);
    return true;
  }

  /** Knife: a short reach in front of you; from behind it does double. */
  private stab(origin: THREE.Vector3, fwd: THREE.Vector3) {
    const def = this.vm.def;
    let best: { id: string; dist: number; head: boolean } | null = null;
    for (const rp of this.remotes.values()) {
      const h = rp.raycast(origin, fwd, def.range) ?? rp.raycast(origin, fwd.clone().setY(fwd.y - 0.25).normalize(), def.range);
      if (h && (!best || h.dist < best.dist)) best = { id: rp.id, ...h };
    }
    if (best) {
      const rp = this.remotes.get(best.id)!;
      const facing = new THREE.Vector3(-Math.sin(rp.yaw), 0, -Math.cos(rp.yaw));
      const toVictim = rp.pos.clone().sub(this.player.pos).setY(0).normalize();
      const backstab = facing.dot(toVictim) > 0.5;
      const dmg = def.damage * (backstab ? 2 : 1) * (best.head ? 1.3 : 1);
      this.net?.to(best.id, { t: 'bhit', dmg, head: best.head, w: 'knife', f: v3(this.player.pos) });
      this.audio.play('stab', { volume: 0.9 });
      this.showHitmarker(false, backstab);
      if (backstab) this.popupText('BACKSTAB');
      this.hits++;
    } else if (this.battle && this.battle.animals.raycast(origin, fwd, def.range)) {
      const a = this.battle.animals.raycast(origin, fwd, def.range)!;
      this.battle.hitAnimal(a.animal.id, def.damage * 1.5);
      this.audio.play('stab', { volume: 0.9 });
      this.showHitmarker(false, false);
    } else {
      // drones and robots can be knifed too
      const dHit = this.enemies.raycast(origin, fwd, def.range);
      const rHit = this.robots.raycast(origin, fwd, def.range);
      if (dHit && this.isHost) this.enemies.damage(dHit.drone, def.damage, origin.clone().addScaledVector(fwd, dHit.dist));
      else if (rHit && this.isHost) this.robots.damage(rHit.robot, def.damage, origin.clone().addScaledVector(fwd, rHit.dist), rHit.head);
      if (dHit || rHit) {
        this.audio.play('stab', { volume: 0.8 });
        this.showHitmarker(false, false);
      }
    }
    this.emit(true);
  }

  private applyRemoteHit(from: string, d: NetMsg) {
    const point = d.p ? fromV3(d.p as V3) : new THREE.Vector3();
    this.creditTo = from;
    if (d.k === 'd') {
      const dr = this.enemies.drones.find((x) => x.id === d.id);
      if (dr) this.enemies.damage(dr, d.dmg as number, point);
    } else if (d.k === 'r') {
      const r = this.robots.robots.find((x) => x.id === d.id);
      if (r) this.robots.damage(r, d.dmg as number, point, !!d.head);
    } else if (d.k === 'b') this.damageBarrel(d.id as number, d.dmg as number, from);
  }

  private damageBarrel(i: number, dmg: number, by: string) {
    const b = this.world.barrels[i];
    if (!b || !b.alive) return;
    b.hp -= dmg;
    if (b.hp > 0) return;
    this.world.removeBarrel(i);
    this.net?.all({ t: 'boom', i });
    this.grenadeSys.explode(b.pos, true);
    this.onBlast(b.pos, by, 220, 5.5);
  }

  private showHitmarker(kill: boolean, head: boolean, armor = false) {
    const el = this.dom?.hitmarker;
    if (!el) return;
    el.classList.remove('show', 'kill', 'head', 'armor');
    void el.offsetWidth;
    el.classList.add('show');
    if (armor && !kill) {
      el.classList.add('armor');
      this.audio.play('ding', { volume: 0.25, rate: 1.6 });
    }
    if (kill) el.classList.add('kill');
    if (head) el.classList.add('head');
  }

  /** Host: score a kill for whoever got it, with their combo multiplier. */
  private creditKill(kind: 'd' | 'r', id: number, base: number, label: string, pos: THREE.Vector3, head: boolean) {
    const by = this.creditTo || this.localId;
    const c = this.comboBy.get(by) ?? { n: 0, t: -99 };
    c.n = this.runTime - c.t < 3 ? c.n + 1 : 1;
    c.t = this.runTime;
    this.comboBy.set(by, c);
    const mult = Math.min(5, 1 + Math.floor((c.n - 1) / 3));
    const pts = Math.round(base * this.diff.scoreMul * mult);
    this.score += pts;
    this.teamKills.set(by, (this.teamKills.get(by) ?? 0) + 1);
    const ev: NetMsg = { t: 'kill', k: kind, id, by, pts, label, mult, head, x: v3(pos) };
    this.net?.all(ev);
    this.onKillEvent(ev, true);
    // solo: slow-mo on the last enemy of the extraction finale
    if (!this.coop && this.objectives.phase === 'extract' && this.finaleQueue.length === 0 && this.pending.length === 0 && this.remaining === 0) this.slowT = 0.8;
  }

  private onDroneKill(d: Drone, counter: boolean) {
    if (!this.isHost) return;
    this.creditKill('d', d.id, d.type === 'heavy' ? (counter ? 450 : 300) : 100, counter ? 'COUNTER' : '', d.pos, false);
  }

  private onRobotKill(r: Robot, head: boolean) {
    if (!this.isHost) return;
    this.creditKill('r', r.id, head ? 350 : 250, head ? 'HEADSHOT' : '', r.pos, head);
  }

  /** Everyone: kill effects + personal combo / overdrive for your own kills. */
  private onKillEvent(d: NetMsg, local = false) {
    if (!local && !this.isHost) {
      if (d.k === 'd') {
        if (this.enemies.drones.some((x) => x.id === d.id)) this.enemies.killById(d.id as number);
        else this.effects.explosion(fromV3(d.x as V3), false, 0xff6040);
      } else if (this.robots.robots.some((x) => x.id === d.id)) this.robots.killById(d.id as number);
      else this.effects.explosion(fromV3(d.x as V3), false, 0x38f0ff);
    }
    if (d.by !== this.localId) return;
    this.kills++;
    if (this.coop) {
      if (d.k === 'd') this.statB.drone();
      else this.statB.robot();
    }
    if (this.coop && MASTERY_GUNS.includes(this.vm.def.id)) this.net?.serverMsg({ t: 'mkill', w: this.vm.def.id });
    const label = d.label ? `${d.label} +${d.pts}` : `+${d.pts}`;
    this.popup = (d.mult as number) > 1 ? `${label}  x${d.mult}` : label;
    this.popupId++;
    if (!this.isHost) this.showHitmarker(true, !!d.head);
    this.combo = this.runTime - this.comboT < 3 ? this.combo + 1 : 1;
    this.comboT = this.runTime;
    this.comboMult = d.mult as number;
    this.multiN = this.runTime - this.multiT < 1.3 ? this.multiN + 1 : 1;
    this.multiT = this.runTime;
    if (this.multiN === 2) this.showCallout('DOUBLE KILL');
    else if (this.multiN === 3) this.showCallout('TRIPLE KILL');
    else if (this.multiN >= 4) this.showCallout('MULTI KILL');
    else if (this.combo === 10) this.showCallout('ON A ROLL');
    if (this.overdriveT <= 0) {
      this.overdrive = Math.min(1, this.overdrive + (d.k === 'r' ? 0.14 : (d.pts as number) >= 300 ? 0.18 : 0.08));
      if (this.overdrive >= 1) {
        this.overdrive = 0;
        this.overdriveT = 8;
        this.vm.overdrive = true;
        this.showCallout('OVERDRIVE');
        this.audio.play('waveStart', { volume: 0.5, rate: 1.4 });
      }
    }
  }

  private throwGrenade() {
    if (this.grenades <= 0 || this.vm.busy || this.dead) return;
    if (!this.vm.throwGrenade()) return;
    this.grenades--;
    this.throwPending = 0.18;
    this.emit(true);
  }

  /** Host: grenade / barrel blast. Damages enemies and any players in range. */
  private onBlast(p: THREE.Vector3, owner: string, dmg: number, radius: number, playerDmg = 75) {
    const self = new THREE.Vector3(this.player.pos.x, this.player.pos.y + 0.9, this.player.pos.z);
    this.shake = Math.max(this.shake, Math.max(0, 1 - self.distanceTo(p) / 22) * 0.6);
    if (this.battle) {
      // battle: every client applies its own blast damage
      const d = self.distanceTo(p);
      if (d < radius && !this.dead) {
        const amount = playerDmg * (1 - d / radius);
        const knock = self.clone().sub(p).normalize().multiplyScalar(6 * (1 - d / radius)).setY(3);
        this.battle.lastWeapon = 'blast';
        this.invulnT = 0;
        this.hurt(amount, p, knock, owner && owner !== this.localId ? owner : '', false, 'blast');
      }
      if (this.isHost) {
        this.enemies.blast(p, radius, dmg * 0.75);
        this.robots.blast(p, radius, dmg);
        this.battle.animals.blast(p, radius, dmg, owner);
      }
      return;
    }
    if (!this.isHost) return;
    this.creditTo = owner || this.localId;
    this.enemies.blast(p, radius, dmg * 0.75);
    this.robots.blast(p, radius, dmg);
    for (const t of this.targets()) {
      if (!t.alive) continue;
      const c = new THREE.Vector3(t.pos.x, t.pos.y + 0.9, t.pos.z);
      const d = c.distanceTo(p);
      if (d >= radius) continue;
      const amount = 55 * (1 - d / radius) * Math.max(0.5, this.diff.enemyDamage * 0.75);
      const knock = c.clone().sub(p).normalize().multiplyScalar(6 * (1 - d / radius)).setY(3);
      if (t.id === this.localId) this.invulnT = 0;
      this.damagePlayer(t.id, amount, p, knock);
    }
  }

  /** Host: route damage to the right player. */
  private damagePlayer(id: string, dmg: number, from: THREE.Vector3, knock: THREE.Vector3) {
    if (id === this.localId) this.onLocalHit(dmg, from, knock);
    else this.net?.to(id, { t: 'dmg', a: +dmg.toFixed(1), f: v3(from), k: v3(knock) });
  }

  private onLocalHit(dmg: number, from: THREE.Vector3, knock: THREE.Vector3, kind: '' | 'head' | 'blast' = '', ammo?: AmmoId) {
    if (this.invulnT > 0 || this.dying || this.dead || this.state === 'menu' || this.state === 'intermission') return;
    if (!this.debug.invulnerable) {
      const r = armorHit(this.armorS, this.vest, this.helmet, dmg, this.player.health, kind, ammo ? AMMO[ammo] : null);
      if (r.absorbed > 0) this.audio.play('clang', { volume: 0.35, rate: 1.4 });
      if (r.saved) {
        this.popupText('PLATES SHATTERED!');
        this.audio.play('clang', { volume: 1, rate: 0.7 });
        this.effects.sparksAt(this.player.pos.clone().setY(this.player.pos.y + 1.2), 0x9fc8ff, 24);
        this.net?.all({ t: 'shatter', p: v3(this.player.pos) });
      }
      if (r.helmOff) {
        this.popupText('HELMET KNOCKED OFF');
        this.net?.all({ t: 'helmoff', p: v3(this.player.pos) });
      }
      dmg = r.health;
      this.player.health = Math.max(0, this.player.health - dmg);
    }
    this.invulnT = 0.25;
    this.hurtFx = Math.min(1, this.hurtFx + dmg / 30 + 0.3);
    this.player.vel.x += knock.x * 0.6;
    this.player.vel.z += knock.z * 0.6;
    if (knock.y > 0 && this.player.grounded) this.player.vel.y = Math.min(5, knock.y * 0.6);
    const dx = from.x - this.player.pos.x;
    const dz = from.z - this.player.pos.z;
    const ang = Math.atan2(dx, -dz) + this.player.yaw;
    this.player.hurtShake(-(Math.sin(ang) >= 0 ? 1 : -1));
    if (this.dom) {
      this.dom.damageDir.style.transform = `translate(-50%,-50%) rotate(${ang}rad)`;
      this.dom.damageDir.style.opacity = '1';
    }
    this.audio.play('hurt', { volume: 0.8 });
    if (this.player.health <= 0) this.die();
    this.emit(true);
  }

  private die(force = false) {
    if (this.battle) {
      if (this.dead || this.battle.phase === 'over') return;
      this.vm.scene.visible = false;
      this.combo = 0;
      this.battle.onLocalDeath();
      this.sendState();
      this.emit(true);
      return;
    }
    if (this.coop && !force) {
      // co-op: go down, spectate, respawn if the team survives
      this.dead = true;
      this.respawnT = RESPAWN_TIME;
      this.vm.scene.visible = false;
      this.combo = 0;
      this.showBanner('YOU ARE DOWN', `Back in ${RESPAWN_TIME}s if your team holds on`, 2.5);
      this.sendState();
      if (this.isHost) this.checkTeamWipe();
      this.emit(true);
      return;
    }
    this.dead = false;
    this.dying = true;
    this.endT = 1.4;
    this.input.enabled = false;
    this.input.reset();
  }

  private checkTeamWipe() {
    if (!this.isHost || !this.coop || this.dying) return;
    const anyAlive = (!this.dead && !this.dying) || [...this.remotes.values()].some((r) => r.alive);
    if (!anyAlive) {
      this.net!.all({ t: 'gameover' });
      this.player.health = 0;
      this.die(true);
    }
  }

  private finish() {
    this.dying = true;
    this.dead = false;
    this.endT = 2.2;
    this.input.enabled = false;
    if (this.player.health <= 0) this.player.health = 1;
    this.showBanner('THE LAST SHIFT GOT OUT', 'All four arenas cleared', 2.5);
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
    this.dead = false;
    this.enemies.clear();
    this.robots.clear();
    this.grenadeSys.clear();
    this.input.enabled = false;
    if (this.coop && this.isHost) this.net!.setStarted(false);
    if (document.pointerLockElement) document.exitPointerLock();
    this.emit(true);
  }

  // ---------------------------------------------------------------- pickups
  private healLocal() {
    this.player.health = Math.min(PLAYER.maxHealth, this.player.health + 50);
    this.audio.play('pickup', { volume: 0.7 });
    this.popup = '+50 HEALTH';
    this.popupId++;
  }
  private refillGrenadesLocal() {
    this.grenades = MAX_GRENADES;
    this.audio.play('pickupAmmo', { volume: 0.8 });
    this.popup = 'GRENADES REFILLED';
    this.popupId++;
  }
  private grantPickup(to: string, k: string) {
    if (k === 'med' && this.medkitActive) {
      this.medkitActive = false;
      this.medkitT = this.diff.medkitRespawn;
      this.net?.to(to, { t: 'grant', k });
    } else if (k === 'ammo' && this.ammoActive) {
      this.ammoActive = false;
      this.ammoT = 25;
      this.net?.to(to, { t: 'grant', k });
    }
  }
  private updatePickups(dt: number) {
    const pp = this.player.pos;
    const ok = !this.dead && !this.dying;
    if (this.medkitActive && ok) {
      const mp = this.world.medkitPos;
      if ((pp.x - mp.x) ** 2 + (pp.z - mp.z) ** 2 < 1.6 && Math.abs(pp.y - mp.y) < 1.2 && this.player.health < PLAYER.maxHealth) {
        if (this.isHost) {
          this.medkitActive = false;
          this.medkitT = this.diff.medkitRespawn;
          this.healLocal();
        } else if (this.medkitT <= 0) {
          this.net!.host({ t: 'pickup', k: 'med' });
          this.medkitT = 1; // don't spam requests
        }
      }
    }
    if (this.ammoActive && ok) {
      const ap = this.world.ammoPos;
      if ((pp.x - ap.x) ** 2 + (pp.z - ap.z) ** 2 < 2.2 && Math.abs(pp.y - ap.y) < 1.4 && this.grenades < MAX_GRENADES) {
        if (this.isHost) {
          this.ammoActive = false;
          this.ammoT = 25;
          this.refillGrenadesLocal();
        } else if (this.ammoT <= 0) {
          this.net!.host({ t: 'pickup', k: 'ammo' });
          this.ammoT = 1;
        }
      }
    }
    if (this.isHost) {
      if (!this.medkitActive && (this.medkitT -= dt) <= 0) this.medkitActive = true;
      if (!this.ammoActive && (this.ammoT -= dt) <= 0) this.ammoActive = true;
    } else {
      this.medkitT = Math.max(0, this.medkitT - dt);
      this.ammoT = Math.max(0, this.ammoT - dt);
    }
  }

  // ---------------------------------------------------------------- network sync
  private sendState() {
    if (!this.coop) return;
    const p = this.player;
    const s: PState = {
      x: +p.pos.x.toFixed(2),
      y: +p.pos.y.toFixed(2),
      z: +p.pos.z.toFixed(2),
      yaw: +p.yaw.toFixed(3),
      pitch: +p.pitch.toFixed(3),
      cr: p.crouched ? 1 : 0,
      w: this.vm.def.id,
      hp: Math.ceil(p.health),
      al: this.dead || this.dying || this.state === 'menu' ? 0 : 1,
      it: this.state === 'playing' && this.input.down('KeyE') ? 1 : 0,
      n: this.playerName,
      lv: this.battle ? this.battle.lives : undefined,
      sk: this.profile?.equipped.skin || undefined,
      gs: this.profile?.equipped.gunskin || undefined,
      gc: this.profile?.equipped.gcamo?.[this.vm.def.id] || undefined,
      vh: this.battle?.vehicles.net(),
      dr: this.battle?.calls.dronePos(),
      em: this.battle?.emote ? this.battle.emote.kind : undefined,
      hd: this.battle?.hiding.code,
      gh: this.battle && this.battle.calls.ghostT > 0 ? 1 : undefined,
      fi: this.battle && this.battle.burnT > 0 ? 1 : undefined,
      am: this.vm.ammoOf(this.vm.id),
      ti: this.profile?.equipped.title || undefined,
      av: this.vest?.code,
      ar: this.armorS.armor > 0 ? +(this.armorS.armor / this.armorMax).toFixed(2) : undefined,
      hm: this.armorS.helm > 0 ? this.helmet?.code : undefined,
    };
    this.net!.all({ t: 'p', s });
  }

  private sendSnap() {
    const kills: Record<string, number> = {};
    for (const [k, v] of this.teamKills) kills[k] = v;
    this.net!.all({
      t: 'snap',
      d: this.enemies.snapshot(),
      r: this.robots.snapshot(),
      o: this.objectives.state(),
      s: this.score,
      m: this.medkitActive ? 1 : 0,
      a: this.ammoActive ? 1 : 0,
      n: this.pending.length,
      k: kills,
    });
  }

  private applySnap(d: NetMsg) {
    this.enemies.applySnapshot(d.d as (number | string)[][]);
    this.robots.applySnapshot(d.r as number[][]);
    this.objectives.applyState(d.o as ObjState);
    this.score = d.s as number;
    this.medkitActive = !!d.m;
    this.ammoActive = !!d.a;
    this.pendingRemote = d.n as number;
    this.teamKills = new Map(Object.entries(d.k as Record<string, number>));
  }

  // ---------------------------------------------------------------- loop
  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    let dt = Math.min(0.05, this.clock.getDelta());
    if (this.slowT > 0) {
      this.slowT -= dt;
      dt *= 0.35;
    }
    this.time += dt;
    gfxTime.value = this.time;
    const live = this.state === 'playing' || (this.coop && this.state === 'paused');
    const t0 = performance.now();
    if (live) this.update(dt);
    else if (this.state === 'menu') this.menuCamera();
    const t1 = performance.now();
    if (this.state !== 'paused' || this.coop) {
      this.world.update(dt, this.time, this.camera.position, this.medkitActive, this.ammoActive);
      this.effects.update(dt);
      this.objectives.updateVisuals(this.time, this.camera);
    }
    const t2 = performance.now();
    this.renderer.info.reset();
    this.renderFrame();
    const t3 = performance.now();
    // frame timings (smoothed), for the FPS counter and performance checks
    const P = this.perf;
    const k = 0.1;
    P.update += (t1 - t0 - P.update) * k;
    P.world += (t2 - t1 - P.world) * k;
    P.render += (t3 - t2 - P.render) * k;
    P.frame += (Math.min(250, t3 - this.lastFrameAt) - P.frame) * k;
    this.lastFrameAt = t3;
    P.calls = this.renderer.info.render.calls;
    P.tris = this.renderer.info.render.triangles;
  };

  /** smoothed per-frame costs in ms, draw calls and triangles */
  perf = { update: 0, world: 0, render: 0, frame: 16, calls: 0, tris: 0 };
  private lastFrameAt = performance.now();

  /** Draw the frame: straight to the screen on Low (no effects), through the effects chain otherwise. */
  private renderFrame() {
    if (!QUALITY[settings.quality].post && !QUALITY[settings.quality].bloom) {
      const r = this.renderer;
      r.autoClear = true;
      r.render(this.scene, this.camera);
      if (this.vm.scene.visible) {
        r.autoClear = false;
        r.clearDepth();
        r.render(this.vm.scene, this.vm.camera);
        r.autoClear = true;
      }
      return;
    }
    (this.filmPass.uniforms.uTime as { value: number }).value = this.time % 100;
    (this.filmPass.uniforms.uOverdrive as { value: number }).value = this.overdriveT > 0 ? Math.min(1, this.overdriveT) : 0;
    // bright daytime battle maps get the full colour grade; the night missions stay moody
    (this.filmPass.uniforms.uVivid as { value: number }).value = this.battle && this.battle.field.id !== 'farm' ? 1 : 0.35;
    this.composer.render();
  }

  private menuCamera() {
    const t = this.time * 0.06;
    this.camera.position.set(3 + Math.sin(t) * 4, 4.2 + Math.sin(t * 1.3) * 0.4, 13 + Math.cos(t) * 2);
    this.camera.lookAt(-18, 1.2, -6);
    if (this.camera.fov !== this.baseFov) {
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
    }
    this.vm.scene.visible = false;
  }

  /** Advance the simulation (also used by automated tests). */
  update(dt: number) {
    this.runTime += dt;
    this.arenaT += dt;
    const inp = this.input;
    const vm = this.vm;
    const b = this.battle;
    if (b) b.update(dt);
    if (b && this.battleEndT > 0) {
      this.battleEndT -= dt;
      if (this.battleEndT <= 0) {
        this.finalizeBattle();
        return;
      }
    }
    const frozen = !!b && (b.phase === 'ready' || b.phase === 'reveal');
    const building = !!b && b.phase === 'build';
    const canAct = !this.dying && !this.dead && this.state === 'playing' && !frozen && !building;
    if (building && !this.dead && this.state === 'playing') {
      // walk around and place things; no weapons yet
      vm.wantAds = false;
      this.player.speedMul = 1;
      this.player.look(inp);
      this.player.update(dt, inp, this.world.near(this.player.pos.x, this.player.pos.z, 20), inp.crouchHeld);
    }
    this.vm.scene.visible = !this.dead;
    if (frozen && !this.dead && this.state === 'playing') {
      this.player.look(inp);
      this.player.update(dt, this.idleInput, this.world.near(this.player.pos.x, this.player.pos.z, 20), false);
    }
    if (this.upMsgT > 0 && (this.upMsgT -= dt) <= 0) this.upMsg = '';
    if (this.armorCd > 0) this.armorCd -= dt;
    if ((this.statT -= dt) <= 0) this.flushStats();
    if (this.scoresHeld && (this.scoresT -= dt) <= 0) {
      this.scoresT = 1;
      this.net?.serverMsg({ t: 'scores' });
    }
    this.upHintT = Math.max(0, this.upHintT - dt);
    const bt = this.battle;
    const menuKeys = canAct && (this.handleUpgradeKeys() || (!!bt && !this.upMenu && bt.calls.handleKeys(inp)));
    // foxholes and trees: while hiding (or digging / climbing) you don't walk
    const hiding = !!bt && bt.phase === 'fight' && bt.hiding.update(dt, canAct && !menuKeys);
    if (canAct && bt && bt.phase === 'fight' && !hiding) {
      if (inp.pressed.has('KeyV')) {
        const m = bt.vehicles.toggle();
        if (m) this.upNote(m);
      } else if (inp.pressed.has('KeyE') && bt.vehicles.driving) bt.vehicles.exit();
      if (inp.pressed.has('KeyB')) {
        const d = COS_BY_ID[this.profile?.equipped.dance ?? '']?.value;
        if (d) bt.emote = { kind: d, t: 3.2 };
        else this.upNote('Buy a dance in the store (LOOKS)');
      }
    }
    if (canAct) {
      if (!menuKeys) {
        if (inp.pressed.has('Digit1')) vm.switchTo(0);
        if (inp.pressed.has('Digit2')) vm.switchTo(1);
        if (inp.pressed.has('Digit3')) vm.switchTo(2);
        if (inp.pressed.has('Digit4')) vm.switchTo(3);
      }
      if (inp.pressed.has('KeyQ') || inp.wheel !== 0) vm.toggle();
      if (inp.pressed.has('KeyG')) this.throwGrenade();
      vm.wantAds = inp.aimHeld;
      this.player.speedMul = THREE.MathUtils.lerp(1, vm.def.adsMoveMul, vm.adsT);
      if (b?.isWading) this.player.speedMul *= 0.55;
      if (b) this.player.speedMul *= b.moveMul;
      const fovRatio = this.camera.fov / this.baseFov;
      const sens = this.player.sensitivity;
      this.player.sensitivity = sens * fovRatio;
      this.player.look(inp);
      this.player.sensitivity = sens;
      if (bt?.vehicles.driving) bt.vehicles.drive(dt, inp);
      else if (hiding) {
        /* the hiding code holds you in place */
      } else this.player.update(dt, inp, this.world.near(this.player.pos.x, this.player.pos.z, 20), inp.crouchHeld);
      if (inp.reloadPressed && vm.startReload()) this.emit(true);
      this.fire(inp.firePressed, inp.fireHeld);
    } else if (!this.dead && !frozen && !building && !hiding) {
      vm.wantAds = false;
      this.player.update(dt, this.idleInput, this.world.near(this.player.pos.x, this.player.pos.z, 20), false);
    }
    if (this.throwPending > 0) {
      this.throwPending -= dt;
      if (this.throwPending <= 0) {
        const dir = this.camera.getWorldDirection(new THREE.Vector3());
        const origin = this.camera.getWorldPosition(new THREE.Vector3()).addScaledVector(dir, 0.5).add(new THREE.Vector3(0, -0.1, 0));
        const vel = Grenades.throwVelocity(dir, this.player.vel);
        if (this.isHost || this.battle) {
          this.grenadeSys.throw(origin, vel, false, this.localId);
          this.net?.all({ t: 'nade', o: v3(origin), v: v3(vel), owner: this.localId });
        } else {
          this.grenadeSys.throw(origin, vel, true, this.localId);
          this.net!.host({ t: 'nade', o: v3(origin), v: v3(vel) });
        }
      }
    }

    if (this.dead) this.spectateCamera(dt);
    else this.player.applyCamera(this.camera, this.time);
    if (this.shake > 0) {
      this.camera.rotation.x += (Math.random() - 0.5) * this.shake * 0.03;
      this.camera.rotation.y += (Math.random() - 0.5) * this.shake * 0.03;
      this.shake = Math.max(0, this.shake - dt * 2.5);
    }
    const targetFov = this.dead ? this.baseFov : THREE.MathUtils.lerp(this.baseFov, vm.adsFov, vm.adsT);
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
    }

    // co-op respawn
    if (this.dead) {
      this.respawnT -= dt;
      if (b) {
        if (this.respawnT <= 0 && b.lives > 0 && b.phase === 'fight') b.respawn();
      } else if (this.respawnT <= 0) {
        this.dead = false;
        this.player.reset(this.world.playerStart.clone().add(this.spawnOffset()), this.world.playerYaw);
        this.player.health = PLAYER.maxHealth;
        this.invulnT = 2;
        this.resetArmor();
        this.vm.reset();
        this.showBanner('BACK IN THE FIGHT', '', 1.5);
      }
    }

    for (const r of this.remotes.values()) {
      r.update(dt, this.time, this.camera.position);
      // players on fire (incendiary rounds)
      if (r.burning && r.alive && Math.random() < dt * 14) this.effects.trail(r.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.4 + Math.random() * 1.3, (Math.random() - 0.5) * 0.5)), Math.random() < 0.5 ? 0xff7a1a : 0xffc04a, 0.25);
    }

    if (b) {
      // battle: no enemy waves in the daytime (night raiders arrive in a later update)
    } else if (this.isHost) {
      if (!this.dying && !this.debug.freezeEnemies && !this.debug.freezeWaves) this.updatePressure(dt);
      if (!this.dying && !this.debug.freezeWaves) this.updateObjective(dt);
      if (this.state !== 'playing' && this.state !== 'paused') return;
      if (!this.debug.freezeEnemies) {
        const targets = this.targets();
        const hit = (id: string, d: number, f: THREE.Vector3, k: THREE.Vector3) => this.damagePlayer(id, d, f, k);
        this.enemies.update(dt, { targets, colliders: this.world.colliders, wave: 1 + this.arena, onPlayerHit: hit }, this.time);
        this.robots.update(dt, { targets, colliders: this.world.colliders, onPlayerHit: hit }, this.time);
      }
      if (this.coop) {
        this.snapT -= dt;
        if (this.snapT <= 0) {
          this.snapT = 1 / 12;
          this.sendSnap();
        }
      }
    } else {
      this.enemies.updatePuppets(dt, this.time);
      this.robots.updatePuppets(dt, this.time, this.world.colliders);
    }
    this.grenadeSys.update(dt, this.world.colliders, this.time);
    this.rockets.update(dt);
    if (!b) this.updatePickups(dt);

    if (this.coop) {
      this.netT -= dt;
      if (this.netT <= 0) {
        this.netT = 1 / 15;
        this.sendState();
      }
    }

    // timers
    this.invulnT = Math.max(0, this.invulnT - dt);
    this.hurtFx = Math.max(0, this.hurtFx - dt * 1.6);
    this.bannerT -= dt;
    if (this.runTime - this.comboT > 3) {
      this.combo = 0;
      this.comboMult = 1;
    }
    if (this.overdriveT > 0) {
      this.overdriveT -= dt;
      if (this.overdriveT <= 0) {
        this.vm.overdrive = false;
        this.overdriveT = 0;
      }
    }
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

  private spectateCamera(dt: number) {
    const mate = [...this.remotes.values()].find((r) => r.alive);
    const focus = mate ? mate.pos : this.player.pos;
    const yaw = mate ? mate.yaw : this.player.yaw;
    const want = new THREE.Vector3(focus.x + Math.sin(yaw) * 4.5, focus.y + 3, focus.z + Math.cos(yaw) * 4.5);
    this.camera.position.lerp(want, Math.min(1, dt * 4));
    this.camera.lookAt(focus.x, focus.y + 1.4, focus.z);
  }

  private marker(i: number, dom: HTMLElement) {
    while (this.markerEls.length <= i) {
      const el = document.createElement('div');
      el.className = 'objmarker';
      el.innerHTML = '<span class="om-icon"></span><span class="om-label"></span>';
      dom.appendChild(el);
      this.markerEls.push(el);
    }
    return this.markerEls[i];
  }

  private project(pos: THREE.Vector3, w: number, h: number, margin = 0.9) {
    const p = this.tmpV.copy(pos).project(this.camera);
    const behind = p.z > 1;
    let x = p.x;
    let y = p.y;
    if (behind) {
      x = -x;
      y = -y;
    }
    let off = false;
    if (behind || Math.abs(x) > margin || Math.abs(y) > margin) {
      const s = margin / Math.max(Math.abs(x), Math.abs(y), 1e-3);
      x *= s;
      y *= s;
      off = true;
    }
    return { x: ((x + 1) / 2) * w, y: ((1 - y) / 2) * h, off };
  }

  private updateDom() {
    const dom = this.dom;
    if (!dom) return;
    const lowHp = this.player.health <= 35 && !this.dead ? (Math.sin(this.time * 5) * 0.5 + 0.5) * 0.35 : 0;
    dom.vignette.style.opacity = String(Math.min(1, this.hurtFx * 0.9 + lowHp));
    const cur = parseFloat(dom.damageDir.style.opacity || '0');
    if (cur > 0) dom.damageDir.style.opacity = String(Math.max(0, cur - 0.025));
    dom.overdrive.style.opacity = this.overdriveT > 0 ? String(0.55 + Math.sin(this.time * 8) * 0.15) : '0';

    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const speed01 = Math.min(1, Math.hypot(this.player.vel.x, this.player.vel.z) / PLAYER.sprint);
    const spread = this.vm.spread(speed01, this.player.grounded, this.player.crouched);
    const px = (Math.tan(spread) / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) * (h / 2);
    dom.crosshair.style.setProperty('--gap', `${Math.min(80, 4 + px)}px`);
    dom.crosshair.style.opacity = this.dead ? '0' : String(Math.max(0, 1 - this.vm.adsT * 1.6));
    dom.scope.style.display = this.vm.scoped && !this.dead ? 'block' : 'none';

    if (this.medkitActive && this.player.health <= 60 && !this.dead) {
      const p = this.project(this.world.medkitPos.clone().setY(this.world.medkitPos.y + 1.2), w, h);
      dom.medkit.style.display = 'flex';
      dom.medkit.style.left = `${p.x}px`;
      dom.medkit.style.top = `${p.y}px`;
      const label = dom.medkit.querySelector('.mk-dist');
      if (label) label.textContent = `${Math.round(this.player.pos.distanceTo(this.world.medkitPos))}m`;
    } else dom.medkit.style.display = 'none';

    // objective / extraction markers
    const marks = this.objectives.markers();
    this.markerEls.forEach((el, i) => {
      if (i >= marks.length) el.style.display = 'none';
    });
    marks.forEach((m, i) => {
      const el = this.marker(i, dom.markers);
      const p = this.project(m.pos, w, h, 0.88);
      el.style.display = 'flex';
      el.style.left = `${p.x}px`;
      el.style.top = `${p.y}px`;
      el.classList.toggle('extract', m.kind === 'extract');
      el.classList.toggle('off', p.off);
      const d = Math.round(this.player.pos.distanceTo(m.pos));
      (el.querySelector('.om-label') as HTMLElement).textContent = `${m.label} · ${d}m`;
    });

    // off-screen threat warnings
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
      if (!t || this.dead) {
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
    const a = this.arenaDef;
    const o = this.objectives;
    const bp = this.battle && this.state === 'playing' ? this.battle.prompt() : '';
    const prompt = this.battle ? (bp ? { text: bp, progress: 0 } : null) : this.dead || this.state !== 'playing' ? null : o.prompt(this.player.pos);
    const net = this.net;
    const team: TeamMember[] = [];
    if (this.coop) {
      team.push({ id: this.localId, name: this.playerName, hp: Math.ceil(this.player.health), alive: !this.dead, kills: this.teamKills.get(this.localId) ?? this.kills, you: true, host: this.isHost });
      for (const r of this.remotes.values()) team.push({ id: r.id, name: r.name, hp: r.hp, alive: r.alive, kills: this.teamKills.get(r.id) ?? 0, you: false, host: r.id === this.net!.hostId });
    }
    return {
      state: this.state,
      health: Math.ceil(this.player.health),
      armor: this.armorS.armor > 0 || this.vest || this.helmet ? { v: Math.ceil(this.armorS.armor), max: this.armorMax, plates: this.armorS.plates, helm: this.armorS.helm, helmMax: this.helmet?.hits ?? 0, vest: this.vest?.name ?? '', helmet: this.helmet?.name ?? '' } : null,
      ammo: this.vm.currentAmmo,
      magSize: this.vm.magSize,
      reloading: this.vm.reloading,
      weaponId: def.id,
      weaponName: def.name,
      weaponModel: def.model,
      slots: this.vm.slots,
      slot: this.vm.slot,
      grenades: this.grenades,
      maxGrenades: MAX_GRENADES,
      arena: this.arena + 1,
      arenaName: a.name,
      totalArenas: ARENAS.length,
      objTitle: a.objective.title,
      objBrief: a.objective.brief,
      objNoun: a.objective.noun,
      objType: a.objective.type,
      objDone: o.done,
      objTotal: o.total,
      objProgress: a.objective.type === 'hold' ? Math.round(o.progress[0] * 100) : Math.round((o.done / o.total) * 100),
      objPhase: o.phase,
      extractionLabel: a.extractionLabel,
      prompt: prompt?.text ?? '',
      promptProgress: prompt ? Math.round(prompt.progress * 100) : 0,
      remaining: this.isHost ? this.remaining : this.enemies.aliveCount + this.robots.aliveCount + this.pendingRemote,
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
      reticle: this.reticle,
      aiming: this.vm.adsT > 0.5,
      crouched: this.player.crouched,
      popup: this.popup,
      popupId: this.popupId,
      callout: this.callout,
      calloutId: this.calloutId,
      combo: this.combo,
      comboMult: this.comboMult,
      overdrive: Math.round((this.overdriveT > 0 ? this.overdriveT / 8 : this.overdrive) * 100),
      overdriveActive: this.overdriveT > 0,
      timeSurvived: Math.floor(this.runTime),
      nextArenaName: ARENAS[this.arena + 1]?.name ?? '',
      coop: this.coop,
      scores: this.scores,
      scoresHeld: this.scoresHeld,
      myId: this.localId,
      isHost: this.isHost,
      roomCode: this.net?.code ?? '',
      team,
      dead: this.dead,
      respawnIn: Math.max(0, Math.ceil(this.respawnT)),
      spectating: this.dead ? ([...this.remotes.values()].find((r) => r.alive)?.name ?? '') : '',
      quality: settings.quality,
      battle: this.battle ? this.battle.hud() : null,
      account: net?.account ?? null,
      owned: this.profile?.owned ?? [],
      roomMode: net?.mode ?? 'mission',
      roomField: net?.field ?? 'ember',
      roomVariant: net?.variant ?? 'day',
      roomPractice: net?.practice ?? false,
      roomEntry: net?.entry ?? 0,
      roomBuild: net?.build ?? 30,
      roomBet: net?.bet ?? 0,
      roomSponsors: net?.sponsors ?? {},
      roomPlayers: net?.inRoom ? net.players.map((p) => ({ id: p.id, name: p.name, title: p.looks?.title ?? '', coins: p.coins ?? 0, stake: p.stake ?? 0, account: !!p.account, host: p.id === net.hostId, you: p.id === net.id })) : [],
      reserve: this.vm.infinite || !this.vm.isGun ? -1 : this.vm.reserve[this.vm.id],
      slotKeys: this.vm.slots.map((_, i) => String(i + 1)),
      coinMsg: this.coinMsg,
      coinMsgId: this.coinMsgId,
      upgrade: this.canUpgrade || this.upMsg ? { open: this.upMenu && this.canUpgrade, options: this.upMenu && this.canUpgrade ? this.upgradeOptions() : [], msg: this.upMsg, hint: this.upHintT > 0 && this.canUpgrade ? 'U · upgrade with coins' : '' } : null,
    };
  }

  // ---------------------------------------------------------------- accounts & room settings (co-op lobby)
  /** Connect to the server to learn who's signed in (and their coins and store items). */
  async refreshAccount(reconnect = false) {
    this.ensureNet();
    try {
      if (reconnect) await this.net!.reconnect();
      else if (this.net!.connected) this.net!.whoami();
      else await this.net!.connect();
    } catch {
      /* offline: solo still works */
    }
    this.emit(true);
  }
  get profile() {
    return this.net?.profile ?? null;
  }
  setRoomMode(mode: 'mission' | 'battle', fieldId?: string, variant?: string, practice?: boolean, build?: number, bet?: number) {
    if (!this.net?.inRoom || !this.isHost) return;
    this.net.setMode(mode, fieldId ?? this.net.field, variant ?? this.net.variant, practice ?? this.net.practice, build ?? this.net.build, bet ?? this.net.bet);
  }
  setStake(n: number) {
    this.net?.stake(n);
  }
  /** Pay (or stop paying) another player's battle entry. */
  sponsor(target: string, on: boolean) {
    this.net?.sponsor(target, on);
  }

  emit(force = false) {
    const s = this.hudState();
    const key = JSON.stringify(s);
    if (!force && key === this.lastHud) return;
    this.lastHud = key;
    for (const l of this.listeners) l(s);
  }

  // ---------------------------------------------------------------- test helpers
  debugGoToArena(i: number) {
    this.loadArena(i);
    this.vm.clearMods();
    this.vm.setLoadout(this.usablePrimary());
    this.enterArena();
    this.emit(true);
  }

  /** Complete the current objective instantly (playtest only). */
  debugCompleteObjective() {
    this.objectives.progress = this.objectives.progress.map(() => 1);
  }

  /** Teleport into the extraction zone (playtest only). */
  debugToExtraction() {
    const e = this.objectives.extraction;
    this.player.pos.set(e.x, e.y + 0.01, e.z);
    this.player.vel.set(0, 0, 0);
  }

  /** Teleport next to objective point i (playtest only). */
  debugToPoint(i: number) {
    const p = this.objectives.def.points[i];
    this.player.pos.set(p.x + 1.2, 0.01, p.z + 1.2);
    this.player.vel.set(0, 0, 0);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.input.dispose();
    this.idleInput.dispose();
    this.net?.close();
    document.removeEventListener('pointerlockchange', this.onLockChange);
    document.removeEventListener('pointerlockerror', this.onLockError);
    document.removeEventListener('fullscreenchange', this.onFullscreenChange);
    window.removeEventListener('resize', this.onResize);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
