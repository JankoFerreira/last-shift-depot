import { useEffect, useRef, useState } from 'react';
import { Game, HudState } from './game/Game';
import { DIFFICULTIES, DIFFICULTY_ORDER, DifficultyId } from './game/difficulty';
import { PRIMARIES, STORE_GUNS, WEAPONS, WeaponId } from './game/weapons';
import { ARENAS } from './game/arenas';
import { Quality } from './game/settings';
import { FIELD_INFO } from './game/battle/fields';
import { BATTLE_ENTRY, BET_MAPS, BET_OPTIONS, BUILD_TIMES, TITLES, prizesFor } from './game/extras';
import { AccountMenu, LoginScreen, useAuth } from './auth';
import { StoreScreen } from './StoreScreen';
import { Scoreboard, StatsScreen } from './StatsScreen';

const CONTROLS: [string, string][] = [
  ['WASD', 'Move'],
  ['Mouse', 'Look'],
  ['Left click', 'Fire'],
  ['Right click', 'Aim'],
  ['E (hold)', 'Repair / interact'],
  ['Space', 'Jump'],
  ['Shift', 'Sprint'],
  ['C', 'Crouch / slide'],
  ['R', 'Reload'],
  ['G', 'Grenade'],
  ['1-4 / Q', 'Switch weapon'],
  ['Esc', 'Pause'],
];

function Controls({ ctrl }: { ctrl?: boolean }) {
  return (
    <div className="controls">
      {CONTROLS.map(([k, v]) => (
        <div key={k} className="ctl">
          <kbd>{k === 'C' && ctrl ? 'C / Ctrl' : k}</kbd>
          <span>{v}</span>
        </div>
      ))}
    </div>
  );
}

function StatBar({ label, value }: { label: string; value: number }) {
  return (
    <div className="stat">
      <span>{label}</span>
      <div className="statbar">
        {Array.from({ length: 10 }).map((_, i) => (
          <i key={i} className={i < value ? 'on' : ''} />
        ))}
      </div>
    </div>
  );
}

function Loadout({ value, onChange, owned }: { value: WeaponId; onChange: (w: WeaponId) => void; owned: string[] }) {
  const list = [...PRIMARIES, ...STORE_GUNS.filter((g) => owned.includes(`wpn-${g}`))];
  return (
    <div className="loadout">
      <div className="section-label">PRIMARY WEAPON</div>
      <div className="weapons">
        {list.map((id) => {
          const w = WEAPONS[id];
          return (
            <button key={id} className={`wcard ${value === id ? 'sel' : ''} ${STORE_GUNS.includes(id) ? 'premium' : ''}`} data-testid={`weapon-${id}`} onClick={() => onChange(id)}>
              <div className="wtop">
                <b>{w.name}</b>
                <small>
                  {w.model} · {w.role}
                </small>
              </div>
              <StatBar label="DMG" value={w.stats.damage} />
              <StatBar label="RATE" value={w.stats.rate} />
              <StatBar label="RANGE" value={w.stats.range} />
              <StatBar label="CTRL" value={w.stats.control} />
            </button>
          );
        })}
      </div>
      <div className="wblurb">
        {WEAPONS[value].blurb} <span className="dim">Sidearm: P-12 Nightjar (always carried).</span>
      </div>
    </div>
  );
}

function DifficultyPicker({ value, onChange, locked }: { value: DifficultyId; onChange: (d: DifficultyId) => void; locked?: boolean }) {
  return (
    <div className="difficulty">
      <div className="section-label">DIFFICULTY{locked ? ' · SET BY HOST' : ''}</div>
      <div className="seg">
        {DIFFICULTY_ORDER.map((id) => (
          <button key={id} disabled={locked} className={value === id ? 'sel' : ''} data-testid={`diff-${id}`} onClick={() => onChange(id)}>
            {DIFFICULTIES[id].label}
          </button>
        ))}
      </div>
      <div className="wblurb dim">{DIFFICULTIES[value].blurb}</div>
    </div>
  );
}

function QualityPicker({ value, onChange }: { value: Quality; onChange: (q: Quality) => void }) {
  return (
    <div className="quality">
      <span>Graphics</span>
      <div className="seg small">
        {(['low', 'medium', 'high'] as Quality[]).map((q) => (
          <button key={q} className={value === q ? 'sel' : ''} data-testid={`quality-${q}`} onClick={() => onChange(q)}>
            {q.toUpperCase()}
          </button>
        ))}
      </div>
    </div>
  );
}

function Team({ hud }: { hud: HudState }) {
  if (!hud.coop) return null;
  return (
    <div className="team" data-testid="team">
      {hud.team.map((m) => (
        <div key={m.id} className={`mate ${m.alive ? '' : 'down'} ${m.you ? 'you' : ''}`}>
          <span className="mname">
            {m.host && <i className="crown">★</i>}
            {m.name}
            {m.you ? ' (you)' : ''}
          </span>
          <span className="mhp">
            <i style={{ width: `${m.alive ? Math.max(0, m.hp) : 0}%` }} />
          </span>
          <span className="mk">{m.alive ? `${m.kills}` : 'DOWN'}</span>
        </div>
      ))}
    </div>
  );
}

function BuildPanel({ b }: { b: NonNullable<NonNullable<HudState['battle']>['build']> }) {
  return (
    <div className="buildpanel" data-testid="build">
      <div className="bp-head">
        <span>
          BUILD TIME <b data-testid="build-time">{b.timeLeft}s</b>
        </span>
        <span>
          PLACED {b.placed}/{b.max}
        </span>
        <span className="coins" data-testid="build-coins">
          ◉ {b.coins}
        </span>
      </div>
      <div className="bp-items">
        {b.items.map((it) => (
          <div key={it.id} className={`bp-item ${b.sel === it.id ? 'sel' : ''} ${it.price > b.coins ? 'poor' : ''}`} data-testid={`shop-${it.id}`}>
            <kbd>{it.key}</kbd>
            <b>{it.name}</b>
            <span className="price">{it.price}</span>
          </div>
        ))}
      </div>
      <div className="bp-foot">{b.sel ? b.items.find((i) => i.id === b.sel)?.blurb : 'Number keys pick an item · click places · R rotates · Z undoes · Q puts it away'}</div>
      {b.msg && <div className="bp-msg">{b.msg}</div>}
    </div>
  );
}

function BattlePanel({ hud }: { hud: HudState }) {
  const b = hud.battle!;
  return (
    <>
      <div className="objective battle" data-testid="battle" data-alive={b.alive} data-lives={b.lives} data-phase={b.phase}>
        <div className="o-arena">BATTLE · {b.field.toUpperCase()}</div>
        <div className="o-title">
          {b.alive} OF {b.total} LEFT
        </div>
        <div className="lives">
          {Array.from({ length: b.maxLives }).map((_, i) => (
            <i key={i} className={i < b.lives ? 'on' : ''} />
          ))}
          <span>LIVES</span>
        </div>
        <div className="o-hostiles">
          {b.practice ? <>PRACTICE</> : <>1ST PRIZE <b className="gold">{b.pot.toLocaleString('en-ZA')}</b></>}{b.bonus > 0 && <> · BONUS <b className="gold" data-testid="bonus">+{b.bonus}</b></>} · KILLS <b>{b.kills}</b> · {Math.floor(b.time / 60)}:{String(b.time % 60).padStart(2, '0')} · MAP {b.mapNo}/{b.maps}
        </div>
      </div>
      <div className="feed" data-testid="feed">
        {b.feed.map((f, i) => (
          <div key={i + f}>{f}</div>
        ))}
      </div>
      {b.build && <BuildPanel b={b.build} />}
      {b.phase === 'fight' && !hud.dead && (
        <div className="radar-in" data-testid="radar-in">
          RADAR IN {b.radarIn}s · HOLD M FOR MAP · TAB SCORES{b.treasures > 0 && ` · ${b.treasures} TREASURE ✕ ON THE MAP`}
        </div>
      )}
      {b.crack > 0 && (
        <div className="crack" data-testid="crack">
          <span>THE MAP IS BREAKING</span>
          <b>{b.crack}</b>
          <small>dropping into {b.nextMap.toUpperCase()}</small>
        </div>
      )}
      {b.mapIn > 0 && <div className="map-in" data-testid="map-in">MAP BREAKS IN {Math.floor(b.mapIn / 60)}:{String(b.mapIn % 60).padStart(2, '0')} · NEXT: {b.nextMap.toUpperCase()}</div>}
      {b.dropping && <div className="drop-hint" data-testid="dropping">DROPPING IN · STEER WITH WASD</div>}
      {b.flash > 0 && <div className="drop-flash" style={{ opacity: Math.min(1, b.flash * 1.4) }} />}
      {b.stuck > 0 && (
        <div className="stuck" data-testid="stuck">
          STUCK IN A BEAR TRAP · {b.stuck}
        </div>
      )}
      {b.phase === 'ready' && (
        <div className="ready" data-testid="ready">
          <span>GET READY</span>
          <b>{b.readyIn}</b>
          <small>Run to the centre for weapons · E picks things up</small>
        </div>
      )}
      {hud.dead && (
        <div className="downed" data-testid="downed">
          <b>{b.eliminated ? 'ELIMINATED' : 'YOU DIED'}</b>
          <span>{b.eliminated ? `You finished #${b.place}${hud.spectating ? ` · watching ${hud.spectating}` : ''}` : `Respawning in ${b.respawnIn}s · ${b.lives} ${b.lives === 1 ? 'life' : 'lives'} left`}</span>
        </div>
      )}
    </>
  );
}

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const hitRef = useRef<HTMLDivElement>(null);
  const vigRef = useRef<HTMLDivElement>(null);
  const dirRef = useRef<HTMLDivElement>(null);
  const mkRef = useRef<HTMLDivElement>(null);
  const thrRef = useRef<HTMLDivElement>(null);
  const xhRef = useRef<HTMLDivElement>(null);
  const scopeRef = useRef<HTMLDivElement>(null);
  const markRef = useRef<HTMLDivElement>(null);
  const odRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<HTMLCanvasElement>(null);
  const [hud, setHud] = useState<HudState | null>(null);
  const [error, setError] = useState('');
  const [sens, setSens] = useState(2.2);
  const [diff, setDiff] = useState<DifficultyId>('moderate');
  const [primary, setPrimary] = useState<WeaponId>('rifle');
  const [fullscreen, setFullscreen] = useState(true);
  const [mode, setMode] = useState<'solo' | 'coop'>('solo');
  const [name, setName] = useState('Operator');
  const [code, setCode] = useState('');
  const [netErr, setNetErr] = useState('');
  const [showLogin, setShowLogin] = useState(false);
  const [showStore, setShowStore] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const auth = useAuth();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let game: Game;
    try {
      game = new Game(mountRef.current!);
    } catch (e) {
      setError('WebGL could not start in this browser. ' + String(e));
      return;
    }
    gameRef.current = game;
    game.attachDom({
      hitmarker: hitRef.current!,
      vignette: vigRef.current!,
      damageDir: dirRef.current!,
      medkit: mkRef.current!,
      threats: thrRef.current!,
      crosshair: xhRef.current!,
      scope: scopeRef.current!,
      markers: markRef.current!,
      overdrive: odRef.current!,
      map: mapRef.current!,
    });
    setSens(+(game.player.sensitivity * 1000).toFixed(1));
    setDiff(game.diff.id);
    setPrimary(game.primary);
    setFullscreen(game.fullscreenPref);
    setName(game.playerName);
    const room = new URLSearchParams(location.search).get('room');
    if (room) {
      setMode('coop');
      setCode(room.toUpperCase().slice(0, 4));
    }
    const unsub = game.subscribe((h) => {
      setHud(h);
      if (h.coop && !h.isHost) setDiff(h.difficulty);
    });
    return () => {
      unsub();
      game.dispose();
    };
  }, []);

  const g = () => gameRef.current!;
  const s = hud?.state ?? 'menu';
  const playing = s === 'playing' || s === 'paused';
  const hpPct = hud ? Math.max(0, hud.health) : 100;
  const lowAmmo = hud && !hud.reloading && hud.ammo <= Math.max(2, Math.floor(hud.magSize * 0.2));
  const inRoom = !!hud?.coop;
  const waitingForHost = inRoom && !hud?.isHost;

  // signing in or out: reconnect so the game server sees the new profile
  useEffect(() => {
    if (auth.status === 'loading' || !gameRef.current) return;
    gameRef.current.refreshAccount(true);
    if (auth.status === 'signed-in') setShowLogin(false);
  }, [auth.status, auth.user?.id]);

  // battle entry: every map has a price; prizes by finishing place, never more than everyone paid in
  const entry = hud?.roomPractice ? 0 : (hud?.roomEntry ?? 0);
  const entrants = hud?.roomPlayers.length ?? 0;
  const betMap = BET_MAPS.includes(hud?.roomField ?? '');
  const prizes = entry > 0 ? prizesFor(entrants, entry, hud?.roomField) : [];
  // who pays for whom: a sponsor pays their own entry plus everyone they cover
  const sponsors = hud?.roomSponsors ?? {};
  const payerOf = (id: string) => sponsors[id] ?? id;
  const owes = (payer: string) => (hud?.roomPlayers.filter((p) => payerOf(p.id) === payer).length ?? 0) * entry;
  const canPlay = (p: { id: string; account: boolean }) => {
    if (!p.account) return false;
    const payer = hud?.roomPlayers.find((q) => q.id === payerOf(p.id));
    return !!payer && payer.coins >= owes(payer.id);
  };
  const broke = entry > 0 ? (hud?.roomPlayers.filter((p) => !canPlay(p)) ?? []) : [];
  const fmt = (n: number) => n.toLocaleString('en-ZA');
  const battleRoom = inRoom && hud?.roomMode === 'battle';

  const joinRoom = async (m: 'create' | 'join') => {
    setNetErr('');
    setBusy(true);
    g().setName(name);
    try {
      await g().connect(m, code.trim().toUpperCase());
    } catch (e) {
      setNetErr(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };

  const shareLink = hud?.roomCode ? `${location.origin}/?room=${hud.roomCode}` : '';

  const objLine = (h: HudState) => {
    if (h.objPhase === 'extract') return `EXTRACT: ${h.extractionLabel}`;
    if (h.objType === 'hold') return `${h.objNoun} ${h.objProgress}%`;
    return `${h.objNoun} ${h.objDone}/${h.objTotal}`;
  };

  return (
    <div className="app">
      <div ref={mountRef} className="mount" />

      {/* per-frame elements driven directly by the game */}
      <div ref={odRef} className="overdrive-glow" />
      <div className={`mapwrap ${hud?.battle?.map ? 'show ' + hud.battle.map : ''}`} data-testid="map" data-mode={hud?.battle?.map ?? ''}>
        <div className="map-title">
          {hud?.battle?.map === 'traps' ? 'EVERY TRAP ON THE FIELD · REMEMBER THEM' : hud?.battle?.map === 'radar' ? 'RADAR SWEEP · EVERYONE’S POSITION' : 'MAP · YOU AND YOUR TRAPS'}
        </div>
        <canvas ref={mapRef} width={512} height={512} />
      </div>
      <div ref={scopeRef} className={`scope ret-${hud?.reticle ?? 'open'}`} data-testid="scope" style={{ display: 'none' }}>
        <div className="scope-hole" />
        {/* duplex reticle: thick posts outside, fine wires inside, a clear gap in the middle */}
        <i className="post pl" />
        <i className="post pr" />
        <i className="post pt" />
        <i className="post pb" />
        <i className="wire wl" />
        <i className="wire wr" />
        <i className="wire wt" />
        <i className="wire wb" />
        <i className="ticks th" />
        <i className="ticks tv" />
        <i className="sdot" />
      </div>
      <div ref={vigRef} className="vignette" />
      <div ref={markRef} className="markers" style={{ display: s === 'playing' ? 'block' : 'none' }} />
      <div ref={thrRef} className="threats" style={{ display: s === 'playing' ? 'block' : 'none' }} />
      <div ref={mkRef} className="medkit-marker" style={{ display: 'none' }}>
        <span className="mk-cross">+</span>
        <span className="mk-dist">0m</span>
      </div>
      <div ref={dirRef} className="damage-dir" />
      <div ref={xhRef} className="crosshair" style={{ display: s === 'playing' && !hud?.scoped ? 'block' : 'none' }}>
        <i className="t" />
        <i className="b" />
        <i className="l" />
        <i className="r" />
        <i className="c" />
      </div>
      <div ref={hitRef} className="hitmarker">
        <i />
        <i />
        <i />
        <i />
      </div>

      {playing && hud?.scoresHeld && (
        <div className="tab-scores" data-testid="tab-scores">
          <div className="kicker">{hud.battle ? 'BATTLE' : 'CO-OP'} SCOREBOARD · HOLD TAB</div>
          {hud.scores ? <Scoreboard rows={hud.scores} me={hud.myId} battle={!!hud.battle} /> : <p className="tag">Loading…</p>}
        </div>
      )}
      {playing && hud && (
        <div className="hud">
          {hud.battle && <BattlePanel hud={hud} />}
          {!hud.battle && (
          <div className={`objective ${hud.objPhase}`} data-testid="objective" data-phase={hud.objPhase} data-done={hud.objDone} data-progress={hud.objProgress}>
            <div className="o-arena">
              ARENA {hud.arena}/{hud.totalArenas} · {hud.arenaName.toUpperCase()}
            </div>
            <div className="o-title">{hud.objPhase === 'extract' ? 'GET TO EXTRACTION' : hud.objTitle}</div>
            <div className="o-line">{objLine(hud)}</div>
            <div className="o-bar">
              <i style={{ width: `${hud.objPhase === 'extract' ? 100 : hud.objProgress}%` }} />
            </div>
            <div className="o-hostiles">
              HOSTILES <b data-testid="remaining">{hud.remaining}</b>
            </div>
          </div>
          )}
          {!hud.battle && (
          <div className="score">
            <span className="lbl">SCORE · {DIFFICULTIES[hud.difficulty].label.toUpperCase()}</span>
            <span className="val" data-testid="score">
              {hud.score.toLocaleString()}
            </span>
            {hud.combo > 1 && (
              <span className="combo" key={hud.combo} data-testid="combo">
                {hud.combo} STREAK{hud.comboMult > 1 ? ` · x${hud.comboMult}` : ''}
              </span>
            )}
            {hud.coop && <span className="room">ROOM {hud.roomCode}</span>}
          </div>
          )}
          {!hud.battle && <Team hud={hud} />}
          {hud.banner || hud.bannerSub ? (
            <div className="banner" key={hud.banner + hud.bannerSub}>
              {hud.banner && <div className="b-title">{hud.banner}</div>}
              {hud.bannerSub && <div className="b-sub">{hud.bannerSub}</div>}
            </div>
          ) : null}
          {hud.calloutId > 0 && (
            <div className="callout" key={`c${hud.calloutId}`}>
              {hud.callout}
            </div>
          )}
          {hud.popupId > 0 && (
            <div className="popup" key={hud.popupId}>
              {hud.popup}
            </div>
          )}
          {hud.prompt && (
            <div className="prompt" data-testid="prompt">
              <span>{hud.prompt}</span>
              <div className="p-bar">
                <i style={{ width: `${hud.promptProgress}%` }} />
              </div>
            </div>
          )}
          {hud.dead && !hud.battle && (
            <div className="downed" data-testid="downed">
              <b>YOU ARE DOWN</b>
              <span>
                Respawning in {hud.respawnIn}s{hud.spectating ? ` · watching ${hud.spectating}` : ''}
              </span>
            </div>
          )}
          <div className={`health ${hpPct <= 35 ? 'low' : ''}`} style={hud.battle?.build ? { display: 'none' } : undefined}>
            <div className="hp-row">
              <span className="hp-icon">+</span>
              <span className="val" data-testid="health">
                {hud.health}
              </span>
              {hud.crouched && <span className="tag-crouch">CROUCHED</span>}
            </div>
            <div className="bar">
              <div className="fill" style={{ width: `${hpPct}%` }} />
            </div>
            {hud.armor && (
              <div className="armor-row" data-testid="armor" data-armor={hud.armor.v} data-plates={hud.armor.plates ? 1 : 0} data-helm={hud.armor.helm} title={[hud.armor.vest, hud.armor.helmet].filter(Boolean).join(' · ')}>
                <span className="ar-icon">⛨</span>
                <div className="bar armor">
                  <div className="fill" style={{ width: `${Math.min(100, (hud.armor.v / hud.armor.max) * 100)}%` }} />
                </div>
                <span className="ar-val">{hud.armor.v}</span>
                {hud.armor.plates && <span className="ar-tag" title="Ceramic plates: stop one killing shot">PLATES</span>}
                {hud.armor.helmMax > 0 && (
                  <span className={`ar-helm ${hud.armor.helm ? '' : 'off'}`} title="Helmet">
                    ⛑{Array.from({ length: hud.armor.helmMax }).map((_, i) => (
                      <i key={i} className={i < hud.armor!.helm ? 'on' : ''} />
                    ))}
                  </span>
                )}
              </div>
            )}
            <div className="nades" data-testid="grenades" data-count={hud.grenades}>
              {Array.from({ length: hud.maxGrenades }).map((_, i) => (
                <i key={i} className={i < hud.grenades ? 'on' : ''} />
              ))}
              <span>G</span>
            </div>
            {!hud.battle && (
            <div className={`od ${hud.overdriveActive ? 'active' : ''}`} data-testid="overdrive">
              <span>{hud.overdriveActive ? 'OVERDRIVE' : 'OVERDRIVE'}</span>
              <div className="od-bar">
                <i style={{ width: `${hud.overdrive}%` }} />
              </div>
            </div>
            )}
          </div>
          <div className={`ammo ${hud.reloading ? 'reloading' : ''} ${hud.ammo === 0 ? 'empty' : ''}`} style={hud.battle?.build ? { display: 'none' } : undefined}>
            <div className="slots">
              {hud.slots.map((id, i) => (
                <span key={id} className={i === hud.slot ? 'sel' : ''}>
                  <kbd>{i + 1}</kbd> {WEAPONS[id].name}
                </span>
              ))}
            </div>
            <div className="ammo-row">
              <span className="val" data-testid="ammo">
                {hud.overdriveActive ? '∞' : hud.ammo}
              </span>
              {hud.weaponId === 'knife' ? null : <span className="reserve" data-testid="reserve">/ {hud.reserve < 0 ? (hud.weaponId === 'spear' ? WEAPONS.spear.magSize : '∞') : hud.reserve}</span>}
            </div>
            <div className="pips">
              {Array.from({ length: hud.weaponId === 'knife' ? 0 : hud.magSize }).map((_, i) => (
                <i key={i} className={`${i < hud.ammo ? 'on' : ''} ${hud.magSize > 16 ? 'thin' : ''}`} />
              ))}
            </div>
            <div className="ammo-hint" data-testid="weapon">
              {hud.weaponId === 'knife' || hud.weaponId === 'spear'
                ? `${hud.weaponModel} ${hud.weaponName.toUpperCase()}`
                : hud.reloading
                  ? 'RELOADING'
                  : hud.ammo === 0
                    ? hud.reserve === 0
                      ? 'NO AMMO · FIND SOME'
                      : 'PRESS R'
                    : lowAmmo
                      ? 'R TO RELOAD'
                      : `${hud.weaponModel} ${hud.weaponName.toUpperCase()}`}
            </div>
          </div>
          {hud.lockFallback && <div className="fallback">Mouse capture unavailable here: look by moving the mouse inside the window</div>}
        </div>
      )}

      {s === 'menu' && (
        <div className="screen menu">
          <div className="panel wide">
            <div className="stripe" />
            <div className="kicker">4 ARENAS · OBJECTIVES · EXTRACTION · CO-OP FOR 4</div>
            <div className="profilebar">
              {auth.status === 'signed-in' ? (
                <>
                  <span className="coins" data-testid="coins-top">
                    ◉ {hud?.account?.coins ?? '…'}
                  </span>
                  <DailyReward onClaim={() => g().refreshAccount()} />
                  <button data-testid="open-store" onClick={() => setShowStore(true)}>
                    STORE
                  </button>
                  <button data-testid="open-stats" onClick={() => setShowStats(true)}>
                    STATS
                  </button>
                  <AccountMenu />
                </>
              ) : (
                <button data-testid="open-login-top" onClick={() => setShowLogin(true)}>
                  SIGN IN / CREATE PROFILE
                </button>
              )}
            </div>
            <h1>LAST SHIFT</h1>
            <p className="tag">
              The depot's drones and patrol robots went rogue at the end of the night shift. Restore power, recover the data, hold the line, and get the last shift out alive.
            </p>
            <div className="seg mode">
              <button className={mode === 'solo' ? 'sel' : ''} data-testid="mode-solo" onClick={() => setMode('solo')} disabled={inRoom}>
                SOLO
              </button>
              <button className={mode === 'coop' ? 'sel' : ''} data-testid="mode-coop" onClick={() => setMode('coop')}>
                CO-OP
              </button>
            </div>

            {mode === 'coop' && !inRoom && !hud?.account && (
              <div className="lobby">
                <div className="section-label">CO-OP NEEDS A PROFILE</div>
                <p className="tag">Create a free profile to play with friends. You start with 3,000 coins for battle entries, traps, skins and better guns.</p>
                <button className="primary" data-testid="open-login" onClick={() => setShowLogin(true)}>
                  {auth.status === 'signed-in' ? 'CONNECTING…' : 'SIGN IN / CREATE PROFILE'}
                </button>
                {netErr && <div className="neterr">{netErr}</div>}
              </div>
            )}

            {mode === 'coop' && !inRoom && hud?.account && (
              <div className="lobby">
                <div className="acct">
                  <span>
                    Signed in as <b>{hud.account.name}</b>
                  </span>
                  <span className="coins" data-testid="coins">
                    ◉ {hud.account.coins} coins
                  </span>
                </div>
                <div className="lobby-row">
                  <button className="primary" data-testid="create-room" disabled={busy} onClick={() => joinRoom('create')}>
                    CREATE ROOM
                  </button>
                  <span className="or">or</span>
                  <input className="code" data-testid="room-code" placeholder="CODE" value={code} maxLength={4} onChange={(e) => setCode(e.target.value.toUpperCase())} />
                  <button data-testid="join-room" disabled={busy || code.trim().length !== 4} onClick={() => joinRoom('join')}>
                    JOIN
                  </button>
                </div>
                {netErr && <div className="neterr">{netErr}</div>}
              </div>
            )}

            {inRoom && hud && (
              <div className="lobby in">
                <div className="room-head">
                  <div>
                    <div className="section-label">ROOM CODE</div>
                    <div className="bigcode" data-testid="room">
                      {hud.roomCode}
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      navigator.clipboard?.writeText(shareLink).then(() => setCopied(true));
                      setTimeout(() => setCopied(false), 1500);
                    }}
                  >
                    {copied ? 'LINK COPIED' : 'COPY INVITE LINK'}
                  </button>
                </div>
                <div className="roster" data-testid="roster" data-count={hud.team.length}>
                  {hud.team.map((m) => (
                    <div key={m.id} className="rp">
                      {m.host && <i className="crown">★</i>}
                      {m.name}
                      {m.you ? ' (you)' : ''}
                    </div>
                  ))}
                  {Array.from({ length: Math.max(0, 4 - hud.team.length) }).map((_, i) => (
                    <div key={`e${i}`} className="rp empty">
                      open slot
                    </div>
                  ))}
                </div>
                <div className="section-label" style={{ marginTop: 14 }}>
                  GAME MODE{hud.isHost ? '' : ' · SET BY HOST'}
                </div>
                <div className="seg mode">
                  <button className={hud.roomMode === 'mission' ? 'sel' : ''} data-testid="room-mission" disabled={!hud.isHost} onClick={() => g().setRoomMode('mission')}>
                    MISSION · FIGHT THE MACHINES
                  </button>
                  <button className={hud.roomMode === 'battle' ? 'sel' : ''} data-testid="room-battle" disabled={!hud.isHost} onClick={() => g().setRoomMode('battle')}>
                    BATTLE · FIGHT EACH OTHER
                  </button>
                </div>
                {hud.roomMode === 'mission' && <div className="hint">Extract from each arena for coins: 15, 25, 35 and 45 per player, plus 30 for finishing.</div>}
                {hud.roomMode === 'battle' && (
                  <>
                    <div className="fields">
                      {FIELD_INFO.map((f) => (
                        <button key={f.id} className={`fcard ${hud.roomField === f.id ? 'sel' : ''}`} data-testid={`field-${f.id}`} disabled={!hud.isHost} onClick={() => g().setRoomMode('battle', f.id)}>
                          <b>{f.name}</b>
                          <small>
                            {f.size} · <span className="gold">{BET_MAPS.includes(f.id) ? 'FREE · BET UP TO ◉ 1,000' : `◉ ${fmt(BATTLE_ENTRY[f.id] ?? 0)}`}</span>
                          </small>
                          <span>{f.blurb}</span>
                        </button>
                      ))}
                    </div>
                    <div className="seg weather">
                      {(['day', 'night', 'storm'] as const).map((v) => {
                        const locked = v !== 'day' && !(hud.owned ?? []).includes(`var-${v}`);
                        return (
                          <button key={v} className={hud.roomVariant === v ? 'sel' : ''} data-testid={`variant-${v}`} disabled={!hud.isHost || locked} title={locked ? 'Unlock it in the store (GARAGE)' : ''} onClick={() => g().setRoomMode('battle', hud.roomField, v)}>
                            {v === 'day' ? '☀ DAY' : v === 'night' ? `☾ NIGHT${locked ? ' 🔒' : ''}` : `⛈ STORM${locked ? ' 🔒' : ''}`}
                          </button>
                        );
                      })}
                    </div>
                    <div className="hint">You start on the map you pick. Every 7 minutes the map breaks apart and everyone drops into the next one, keeping their guns, health and lives.</div>
                    <div className="section-label">BUILD TIME{hud.isHost ? '' : ' · SET BY HOST'}</div>
                    <div className="seg buildtime">
                      {BUILD_TIMES.map((t) => (
                        <button key={t} className={hud.roomBuild === t ? 'sel' : ''} data-testid={`build-${t}`} disabled={!hud.isHost} onClick={() => g().setRoomMode('battle', hud.roomField, hud.roomVariant, hud.roomPractice, t)}>
                          {t < 60 ? `${t} S` : `${t / 60} MIN`}
                        </button>
                      ))}
                    </div>
                    {betMap && !hud.roomPractice && (
                      <>
                        <div className="section-label">BET{hud.isHost ? '' : ' · SET BY HOST'} · FREE TO PLAY, THE WINNER DOUBLES THE BET</div>
                        <div className="seg bets">
                          {BET_OPTIONS.map((b) => (
                            <button key={b} className={hud.roomBet === b ? 'sel' : ''} data-testid={`bet-${b}`} disabled={!hud.isHost} onClick={() => g().setRoomMode('battle', hud.roomField, hud.roomVariant, hud.roomPractice, hud.roomBuild, b)}>
                              {b ? `◉ ${fmt(b)}` : 'FREE'}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                    <div className="section-label">ENTRY · PAID ONCE, THE MAP BREAKS ARE FREE</div>
                    <div className="seg practice">
                      <button className={!hud.roomPractice ? 'sel' : ''} data-testid="practice-off" disabled={!hud.isHost} onClick={() => g().setRoomMode('battle', hud.roomField, hud.roomVariant, false)}>
                        PLAY FOR COINS
                      </button>
                      <button className={hud.roomPractice ? 'sel' : ''} data-testid="practice-on" disabled={!hud.isHost} onClick={() => g().setRoomMode('battle', hud.roomField, hud.roomVariant, true)}>
                        PRACTICE · FREE, NO PRIZES
                      </button>
                    </div>
                    {entry > 0 ? (
                      <div className="prizes" data-testid="prizes" data-entry={entry} data-first={prizes[0]}>
                        <div className="entry">
                          ENTRY <b>◉ {fmt(entry)}</b> each
                        </div>
                        <div className="places">
                          {prizes.map((p, i) => (
                            <div key={i} className={`pl p${i + 1}`}>
                              <span>{i === 0 ? '1ST' : i === 1 ? '2ND' : i === 2 ? '3RD' : `${i + 1}TH`}</span>
                              <b>{p > 0 ? fmt(p) : '–'}</b>
                              <em className={p - entry > 0 ? 'up' : p - entry < 0 ? 'down' : ''}>{p - entry > 0 ? `+${fmt(p - entry)}` : p - entry < 0 ? fmt(p - entry) : 'money back'}</em>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="hint" data-testid="free-hint">{betMap && !hud.roomPractice ? 'Free battle: nobody pays and nobody wins coins. Pick a bet above to play for coins.' : 'Practice battle: nobody pays, nobody wins coins, and there are no bonuses.'}</div>
                    )}
                    <div className="stakes" data-testid="stakes">
                      {hud.roomPlayers.map((p) => {
                        const payer = sponsors[p.id] ? hud.roomPlayers.find((q) => q.id === sponsors[p.id]) : null;
                        const mine = sponsors[p.id] === hud.myId;
                        const me = hud.roomPlayers.find((q) => q.you);
                        return (
                          <div key={p.id} className={`stk ${p.you ? 'you' : ''} ${entry > 0 && !canPlay(p) ? 'broke' : ''}`} data-testid={`stk-${p.name}`}>
                            <span>
                              {p.host && <i className="crown">★</i>}
                              {p.title && TITLES[p.title] && <span className={`title-chip ${TITLES[p.title].gold ? 'gold' : ''}`}>{TITLES[p.title].name}</span>}
                              {p.name}
                            </span>
                            <small>{fmt(p.coins)} coins</small>
                            <b>{entry > 0 ? (canPlay(p) ? (payer ? `PAID BY ${payer.you ? 'YOU' : payer.name.toUpperCase()}` : 'IN') : 'CAN’T AFFORD') : 'FREE'}</b>
                            {entry > 0 && !p.you && p.account && me?.account && (
                              <button className={`sponsor ${mine ? 'on' : ''}`} data-testid={`sponsor-${p.name}`} onClick={() => g().sponsor(p.id, !mine)}>
                                {mine ? 'STOP PAYING' : `PAY ENTRY · ◉ ${fmt(entry)}`}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    <div className="pot" data-testid="pot">
                      3 lives each · respawn with a pistol and 7 rounds · bonuses up to {entry > 0 ? Math.min(100, Math.round(entry * 0.2)) : 0} coins
                    </div>
                  </>
                )}
              </div>
            )}

            {!battleRoom && (
            <DifficultyPicker
              value={diff}
              locked={waitingForHost}
              onChange={(d) => {
                setDiff(d);
                g().setDifficulty(d);
              }}
            />
            )}
            {!battleRoom && (
            <Loadout
              owned={hud?.owned ?? []}
              value={primary}
              onChange={(w) => {
                setPrimary(w);
                g().setPrimary(w);
              }}
            />
            )}
            {mode === 'solo' && !inRoom && (
              <button className="primary" data-testid="play" onClick={() => g().start(diff, primary)}>
                PLAY
              </button>
            )}
            {inRoom && hud?.isHost && (
              <button className="primary" data-testid="host-start" disabled={battleRoom && (hud.team.length < 2 || broke.length > 0)} onClick={() => g().hostStart()}>
                {battleRoom
                  ? hud.team.length < 2
                    ? 'BATTLE NEEDS 2+ PLAYERS'
                    : broke.length
                      ? `${broke.map((p) => p.name).join(', ')} CAN’T AFFORD THE ENTRY · TRY PRACTICE OR A CHEAPER MAP`
                      : entry > 0
                        ? `START BATTLE · ENTRY ${fmt(entry)} · 1ST WINS ${fmt(prizes[0])}`
                        : `START PRACTICE BATTLE · ${hud.team.length} PLAYERS`
                  : `START MISSION · ${hud.team.length} PLAYER${hud.team.length > 1 ? 'S' : ''}`}
              </button>
            )}
            {waitingForHost && <div className="waiting">Waiting for the host to start the {battleRoom ? 'battle' : 'mission'}…</div>}
            {inRoom && (
              <div className="row">
                <button data-testid="leave-room" onClick={() => g().leaveRoom()}>
                  LEAVE ROOM
                </button>
              </div>
            )}
            <div className="menu-foot">
              <label className="check">
                <input
                  type="checkbox"
                  checked={fullscreen}
                  onChange={(e) => {
                    setFullscreen(e.target.checked);
                    g().setFullscreenPref(e.target.checked);
                  }}
                />
                Play fullscreen (also lets Ctrl crouch safely)
              </label>
              {hud && <QualityPicker value={hud.quality} onChange={(q) => g().setQuality(q)} />}
            {hud && (
              <div className="reticle-pick">
                <span>Scope reticle</span>
                <div className="seg">
                  {(
                    [
                      ['open', 'OPEN CROSS'],
                      ['mil', 'MIL-DOTS'],
                      ['dot', 'FINE DOT'],
                    ] as const
                  ).map(([id, label]) => (
                    <button key={id} className={hud.reticle === id ? 'sel' : ''} data-testid={`reticle-${id}`} onClick={() => g().setReticle(id)}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
              {hud && hud.best > 0 && (
                <span className="best">
                  Best on {DIFFICULTIES[diff].label}: {hud.best.toLocaleString()}
                </span>
              )}
            </div>
            <Controls />
            <div className="legend">
              <span>
                <i className="dot red" /> Rusher drone
              </span>
              <span>
                <i className="dot amber" /> Heavy drone: flashes amber, then charges
              </span>
              <span>
                <i className="dot cyan" /> Robot: red laser = about to fire
              </span>
              <span>
                <i className="dot barrel" /> Red barrel: shoot it
              </span>
              <span>
                <i className="dot green" /> Medkit / extraction
              </span>
            </div>
          </div>
        </div>
      )}

      {s === 'paused' && (
        <div className="screen pause">
          <div className="panel small">
            <div className="stripe" />
            <h2>PAUSED</h2>
            {hud?.coop && <p className="retry">Co-op keeps running while you're in this menu.</p>}
            {hud?.lockRetry && <p className="retry">The browser needs a moment before it can capture the mouse again. Click Resume.</p>}
            <button className="primary" data-testid="resume" onClick={() => g().resume()}>
              RESUME
            </button>
            <div className="row">
              {(!hud?.coop || hud.isHost) && <button onClick={() => g().restart()}>RESTART</button>}
              <button onClick={() => g().quitToMenu()}>{hud?.coop ? 'LEAVE GAME' : 'MAIN MENU'}</button>
            </div>
            <label className="slider">
              <span>Mouse sensitivity</span>
              <input
                type="range"
                min={0.6}
                max={5}
                step={0.1}
                value={sens}
                onChange={(e) => {
                  const v = +e.target.value;
                  setSens(v);
                  g().setSensitivity(v / 1000);
                }}
              />
              <b>{sens.toFixed(1)}</b>
            </label>
            {hud && <QualityPicker value={hud.quality} onChange={(q) => g().setQuality(q)} />}
            <Controls ctrl={hud?.ctrlCrouch} />
          </div>
        </div>
      )}

      {s === 'intermission' && hud && (
        <div className="screen intermission">
          <div className="panel wide">
            <div className="stripe" />
            <div className="kicker">
              EXTRACTED FROM {hud.arenaName.toUpperCase()} · ARENA {hud.arena} OF {hud.totalArenas} · {DIFFICULTIES[hud.difficulty].label.toUpperCase()}
            </div>
            <h1>ARMORY</h1>
            <div className="stats">
              <div>
                <span>{hud.coop ? 'Team score' : 'Score'}</span>
                <b>{hud.score.toLocaleString()}</b>
              </div>
              <div>
                <span>Accuracy</span>
                <b>{hud.accuracy}%</b>
              </div>
              <div>
                <span>Kills</span>
                <b>{hud.kills}</b>
              </div>
              <div>
                <span>Health</span>
                <b>{hud.health}</b>
              </div>
            </div>
            <p className="tag">
              Guns refilled and patched up. Next up: <b>{hud.nextArenaName}</b>: {ARENAS[hud.arena]?.objective.brief}
            </p>
            <Loadout
              owned={hud?.owned ?? []}
              value={primary}
              onChange={(w) => {
                setPrimary(w);
                g().setPrimary(w);
              }}
            />
            {waitingForHost ? (
              <div className="waiting">Pick your gun. The host will deploy the team…</div>
            ) : (
              <button className="primary" data-testid="continue" onClick={() => g().continueToNextArena(primary)}>
                DEPLOY TO {hud.nextArenaName.toUpperCase()}
              </button>
            )}
            <div className="sub-stats">Next: {ARENAS[hud.arena]?.subtitle}</div>
          </div>
        </div>
      )}

      {(s === 'victory' || s === 'gameover') && hud && hud.battle && (
        <div className={`screen end ${s}`}>
          <div className="panel">
            <div className="stripe" />
            <div className="kicker">
              BATTLE · {hud.battle.field.toUpperCase()} · {hud.battle.total} PLAYERS
            </div>
            <h1 data-testid="end-title">{hud.battle.youWon ? 'LAST ONE STANDING' : `${hud.battle.winner.toUpperCase()} WINS`}</h1>
            <div className="stats">
              <div>
                <span>Place</span>
                <b data-testid="place">#{hud.battle.youWon ? 1 : hud.battle.place || 2}</b>
              </div>
              <div>
                <span>Kills</span>
                <b>{hud.battle.kills}</b>
              </div>
              <div>
                <span>{hud.battle.practice ? 'Practice' : 'Prize'}</span>
                <b data-testid="end-prize">{hud.battle.practice ? '–' : (hud.battle.myPrize ?? 0).toLocaleString('en-ZA')}</b>
              </div>
              <div>
                <span>Bonus</span>
                <b className="gold">+{hud.battle.bonus}</b>
              </div>
              <div>
                <span>Your coins</span>
                <b data-testid="end-coins">{hud.account?.coins ?? '–'}</b>
              </div>
            </div>
            {(hud.battle.myPrize ?? 0) + hud.battle.bonus > 0 && <div className="newbest">+{((hud.battle.myPrize ?? 0) + hud.battle.bonus).toLocaleString('en-ZA')} COINS</div>}
            {!hud.battle.practice && hud.battle.entry > 0 && hud.battle.myPrize !== null && (
              <div className="sub-stats" data-testid="end-net">
                Entry {hud.battle.entry.toLocaleString('en-ZA')} → {(hud.battle.myPrize - hud.battle.entry >= 0 ? '+' : '') + (hud.battle.myPrize - hud.battle.entry).toLocaleString('en-ZA')} coins
              </div>
            )}
            <div className="sub-stats">
              {hud.hits} hits from {hud.shots} shots · {Math.floor(hud.battle.time / 60)}:{String(hud.battle.time % 60).padStart(2, '0')}
            </div>
            {hud.scores && hud.scores.length > 1 && <Scoreboard rows={hud.scores} me={hud.myId} battle />}
            <button className="primary" data-testid="to-lobby" onClick={() => g().toLobby()}>
              BACK TO THE LOBBY
            </button>
            <div className="row">
              <button onClick={() => g().quitToMenu()}>LEAVE ROOM</button>
            </div>
          </div>
        </div>
      )}

      {(s === 'victory' || s === 'gameover') && hud && !hud.battle && (
        <div className={`screen end ${s}`}>
          <div className="panel">
            <div className="stripe" />
            <div className="kicker">
              {s === 'victory' ? `ALL ${hud.totalArenas} ARENAS · EXTRACTED BY BOAT` : `FELL IN ${hud.arenaName.toUpperCase()}`} · {DIFFICULTIES[hud.difficulty].label.toUpperCase()}
            </div>
            <h1 data-testid="end-title">{s === 'victory' ? 'THE LAST SHIFT GOT OUT' : hud.coop ? 'SQUAD WIPED' : 'TAKEN DOWN'}</h1>
            <div className="stats">
              <div>
                <span>Score</span>
                <b data-testid="final-score">{hud.finalScore.toLocaleString()}</b>
              </div>
              <div>
                <span>Accuracy</span>
                <b>{hud.accuracy}%</b>
              </div>
              <div>
                <span>Kills</span>
                <b>{hud.kills}</b>
              </div>
              <div>
                <span>Best</span>
                <b>{hud.best.toLocaleString()}</b>
              </div>
            </div>
            {hud.newBest && <div className="newbest">NEW BEST SCORE</div>}
            <div className="sub-stats">
              {hud.hits} hits from {hud.shots} shots · {hud.headshots} headshots · {Math.floor(hud.timeSurvived / 60)}:{String(hud.timeSurvived % 60).padStart(2, '0')}
            </div>
            {waitingForHost ? (
              <div className="waiting">Waiting for the host to restart…</div>
            ) : (
              <button className="primary" data-testid="restart" onClick={() => g().restart()}>
                {s === 'victory' ? 'PLAY AGAIN' : 'TRY AGAIN'}
              </button>
            )}
            <div className="row">
              {hud.coop && <button onClick={() => g().toLobby()}>BACK TO THE LOBBY</button>}
              <button onClick={() => g().quitToMenu()}>{hud.coop ? 'LEAVE ROOM' : 'CHANGE DIFFICULTY / LOADOUT'}</button>
            </div>
          </div>
        </div>
      )}

      {showLogin && auth.status !== 'signed-in' && (
        <div className="login-overlay" data-testid="login">
          <LoginScreen />
          <button className="login-close" onClick={() => setShowLogin(false)}>
            ✕ CLOSE
          </button>
        </div>
      )}
      {showStats && s === 'menu' && auth.status === 'signed-in' && <StatsScreen onClose={() => setShowStats(false)} />}
      {showStore && s === 'menu' && auth.status === 'signed-in' && <StoreScreen onClose={() => setShowStore(false)} onChanged={() => g().refreshAccount()} />}

      {hud?.battle?.calls.menu && playing && (
        <div className="upmenu callmenu" data-testid="callmenu">
          <div className="up-title">CALL-INS · ◉ {hud.account?.coins ?? 0}</div>
          {hud.battle.calls.bounty ? (
            <>
              {hud.battle.calls.targets.map((t, i) => (
                <div key={t.id} className="up-opt">
                  <kbd>{i + 1}</kbd>
                  <b>Bounty on {t.name}</b>
                  <span className="price">◉ 50</span>
                </div>
              ))}
              <div className="up-foot">Hold Shift for 100 · whoever kills them collects it · C closes</div>
            </>
          ) : (
            <>
              {hud.battle.calls.options.map((o) => (
                <div key={o.id} className={`up-opt ${o.why ? 'off' : ''}`}>
                  <kbd>{o.key}</kbd>
                  <b>{o.label}</b>
                  <span className="price">◉ {o.price}</span>
                  <small className="blurb">{o.why || o.blurb}</small>
                </div>
              ))}
              <div className="up-opt">
                <kbd>5</kbd>
                <b>Put a bounty on someone</b>
                <span className="price">◉ 50+</span>
              </div>
              <div className="up-foot">Airdrops and mortars land where you aim · C closes</div>
            </>
          )}
        </div>
      )}
      {hud?.battle && playing && hud.battle.phase === 'fight' && (
        <div className="extras-hud">
          {hud.battle.vehicle.driving && <div className="speedo" data-testid="speedo">{hud.battle.vehicle.speed} km/h · V to get out</div>}
          {hud.battle.calls.uav > 0 && <div className="pill">UAV {hud.battle.calls.uav}s</div>}
          {hud.battle.calls.drone > 0 && <div className="pill">DRONE {hud.battle.calls.drone}s</div>}
          {hud.battle.myBounty > 0 && <div className="pill warn">◉ {hud.battle.myBounty} BOUNTY ON YOU</div>}
          {hud.battle.dancing && <div className="pill">DANCING</div>}
          {hud.battle.calls.msg && <div className="pill">{hud.battle.calls.msg}</div>}
          <div className="keys">C call-ins{hud.battle.vehicle.owned.length ? ` · V ${hud.battle.vehicle.out ? 'vehicle' : 'call vehicle'}${hud.battle.vehicle.cooldown && !hud.battle.vehicle.out ? ` (${hud.battle.vehicle.cooldown}s)` : ''}` : ''} · H hide · B dance</div>
        </div>
      )}
      {hud?.upgrade && hud.upgrade.open && playing && (
        <div className="upmenu" data-testid="upmenu">
          <div className="up-title">
            UPGRADE · ◉ {hud.account?.coins ?? 0}
          </div>
          {hud.upgrade.options.map((o) => (
            <div key={o.id} className={`up-opt ${o.why ? 'off' : ''}`}>
              <kbd>{o.key}</kbd>
              <b>{o.label}</b>
              <span className="price">◉ {o.price}</span>
              {o.why && <small>{o.why}</small>}
            </div>
          ))}
          <div className="up-foot">U closes</div>
        </div>
      )}
      {hud?.upgrade && playing && !hud.upgrade.open && (hud.upgrade.msg || hud.upgrade.hint) && <div className="uphint">{hud.upgrade.msg || hud.upgrade.hint}</div>}

      {hud && hud.coinMsgId > 0 && (
        <div className="cointoast" key={`coin${hud.coinMsgId}`} data-testid="coin-toast">
          {hud.coinMsg}
        </div>
      )}

      {error && (
        <div className="screen">
          <div className="panel">{error}</div>
        </div>
      )}
    </div>
  );
}

/** 200 free coins once a day (midnight South African time). */
function DailyReward({ onClaim }: { onClaim: () => void }) {
  const [st, setSt] = useState<{ ready: boolean; amount: number; next: number; skew: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const load = () =>
    fetch('/api/game/daily', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setSt({ ready: d.ready, amount: d.amount, next: d.next, skew: d.now - Date.now() }))
      .catch(() => {});
  useEffect(() => {
    load();
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (st && !st.ready && st.next - (now + st.skew) <= 0) load();
  }, [now, st]);
  if (!st) return null;
  if (st.ready)
    return (
      <button
        className="daily ready"
        data-testid="daily"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const r = await fetch('/api/game/daily', { method: 'POST', credentials: 'include' }).catch(() => null);
          const d = r ? await r.json().catch(() => null) : null;
          setBusy(false);
          if (d) setSt({ ready: false, amount: st.amount, next: d.next, skew: d.now - Date.now() });
          onClaim();
        }}
      >
        🎁 DAILY +{st.amount}
      </button>
    );
  const left = st.next - (now + st.skew);
  const h = Math.max(0, Math.floor(left / 3600000));
  const m = Math.max(0, Math.floor((left % 3600000) / 60000));
  return (
    <span className="daily" data-testid="daily-wait" title="Your next daily reward">
      🎁 {h}h {m}m
    </span>
  );
}
