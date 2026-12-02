import { useEffect, useRef, useState } from 'react';
import { Game, HudState } from './game/Game';
import { DIFFICULTIES, DIFFICULTY_ORDER, DifficultyId } from './game/difficulty';
import { PRIMARIES, WEAPONS, WeaponId } from './game/weapons';
import { ARENAS } from './game/arenas';
import { Quality } from './game/settings';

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
  ['1 / 2 / Q', 'Switch gun'],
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

function Loadout({ value, onChange }: { value: WeaponId; onChange: (w: WeaponId) => void }) {
  return (
    <div className="loadout">
      <div className="section-label">PRIMARY WEAPON</div>
      <div className="weapons">
        {PRIMARIES.map((id) => {
          const w = WEAPONS[id];
          return (
            <button key={id} className={`wcard ${value === id ? 'sel' : ''}`} data-testid={`weapon-${id}`} onClick={() => onChange(id)}>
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
      <div ref={scopeRef} className="scope" style={{ display: 'none' }}>
        <div className="scope-hole" />
        <i className="sx" />
        <i className="sy" />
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

      {playing && hud && (
        <div className="hud">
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
          <Team hud={hud} />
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
          {hud.dead && (
            <div className="downed" data-testid="downed">
              <b>YOU ARE DOWN</b>
              <span>
                Respawning in {hud.respawnIn}s{hud.spectating ? ` · watching ${hud.spectating}` : ''}
              </span>
            </div>
          )}
          <div className={`health ${hpPct <= 35 ? 'low' : ''}`}>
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
            <div className="nades" data-testid="grenades" data-count={hud.grenades}>
              {Array.from({ length: hud.maxGrenades }).map((_, i) => (
                <i key={i} className={i < hud.grenades ? 'on' : ''} />
              ))}
              <span>G</span>
            </div>
            <div className={`od ${hud.overdriveActive ? 'active' : ''}`} data-testid="overdrive">
              <span>{hud.overdriveActive ? 'OVERDRIVE' : 'OVERDRIVE'}</span>
              <div className="od-bar">
                <i style={{ width: `${hud.overdrive}%` }} />
              </div>
            </div>
          </div>
          <div className={`ammo ${hud.reloading ? 'reloading' : ''} ${hud.ammo === 0 ? 'empty' : ''}`}>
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
              <span className="reserve">/ ∞</span>
            </div>
            <div className="pips">
              {Array.from({ length: hud.magSize }).map((_, i) => (
                <i key={i} className={`${i < hud.ammo ? 'on' : ''} ${hud.magSize > 16 ? 'thin' : ''}`} />
              ))}
            </div>
            <div className="ammo-hint" data-testid="weapon">
              {hud.reloading ? 'RELOADING' : hud.ammo === 0 ? 'PRESS R' : lowAmmo ? 'R TO RELOAD' : `${hud.weaponModel} ${hud.weaponName.toUpperCase()}`}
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

            {mode === 'coop' && !inRoom && (
              <div className="lobby">
                <label className="field">
                  <span>Callsign</span>
                  <input data-testid="name" value={name} maxLength={16} onChange={(e) => setName(e.target.value)} />
                </label>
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
              </div>
            )}

            <DifficultyPicker
              value={diff}
              locked={waitingForHost}
              onChange={(d) => {
                setDiff(d);
                g().setDifficulty(d);
              }}
            />
            <Loadout
              value={primary}
              onChange={(w) => {
                setPrimary(w);
                g().setPrimary(w);
              }}
            />
            {mode === 'solo' && !inRoom && (
              <button className="primary" data-testid="play" onClick={() => g().start(diff, primary)}>
                PLAY
              </button>
            )}
            {inRoom && hud?.isHost && (
              <button className="primary" data-testid="host-start" onClick={() => g().hostStart()}>
                START MISSION · {hud.team.length} PLAYER{hud.team.length > 1 ? 'S' : ''}
              </button>
            )}
            {waitingForHost && <div className="waiting">Waiting for the host to start the mission…</div>}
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

      {(s === 'victory' || s === 'gameover') && hud && (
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
              <button onClick={() => g().quitToMenu()}>{hud.coop ? 'LEAVE ROOM' : 'CHANGE DIFFICULTY / LOADOUT'}</button>
            </div>
          </div>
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
