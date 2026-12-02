import { useEffect, useRef, useState } from 'react';
import { Game, HudState } from './game/Game';
import { DIFFICULTIES, DIFFICULTY_ORDER, DifficultyId } from './game/difficulty';
import { PRIMARIES, WEAPONS, WeaponId } from './game/weapons';
import { ARENAS } from './game/arenas';

const CONTROLS: [string, string][] = [
  ['WASD', 'Move'],
  ['Mouse', 'Look'],
  ['Left click', 'Fire'],
  ['Right click', 'Aim'],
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

function DifficultyPicker({ value, onChange }: { value: DifficultyId; onChange: (d: DifficultyId) => void }) {
  return (
    <div className="difficulty">
      <div className="section-label">DIFFICULTY</div>
      <div className="seg">
        {DIFFICULTY_ORDER.map((id) => (
          <button key={id} className={value === id ? 'sel' : ''} data-testid={`diff-${id}`} onClick={() => onChange(id)}>
            {DIFFICULTIES[id].label}
          </button>
        ))}
      </div>
      <div className="wblurb dim">{DIFFICULTIES[value].blurb}</div>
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
  const [hud, setHud] = useState<HudState | null>(null);
  const [error, setError] = useState('');
  const [sens, setSens] = useState(2.2);
  const [diff, setDiff] = useState<DifficultyId>('moderate');
  const [primary, setPrimary] = useState<WeaponId>('rifle');
  const [fullscreen, setFullscreen] = useState(true);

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
    });
    setSens(+(game.player.sensitivity * 1000).toFixed(1));
    setDiff(game.diff.id);
    setPrimary(game.primary);
    setFullscreen(game.fullscreenPref);
    const unsub = game.subscribe(setHud);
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

  return (
    <div className="app">
      <div ref={mountRef} className="mount" />

      {/* per-frame elements driven directly by the game */}
      <div ref={scopeRef} className="scope" style={{ display: 'none' }}>
        <div className="scope-hole" />
        <i className="sx" />
        <i className="sy" />
        <i className="sdot" />
      </div>
      <div ref={vigRef} className="vignette" />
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
          <div className="hud-top">
            <div className="arena">
              <span className="lbl">
                ARENA {hud.arena}/{hud.totalArenas}
              </span>
              <span className="aname">{hud.arenaName}</span>
            </div>
            <div className="sep" />
            <div className="wave">
              <span className="lbl">WAVE</span>
              <span className="val" data-testid="wave">
                {hud.wave}
                <small>/{hud.totalWaves}</small>
              </span>
            </div>
            <div className="sep" />
            <div className="remaining">
              <span className="lbl">HOSTILES</span>
              <span className="val" data-testid="remaining">
                {hud.remaining}
              </span>
            </div>
          </div>
          <div className="score">
            <span className="lbl">SCORE · {DIFFICULTIES[hud.difficulty].label.toUpperCase()}</span>
            <span className="val">{hud.score.toLocaleString()}</span>
          </div>
          {hud.banner || hud.bannerSub ? (
            <div className="banner" key={hud.banner}>
              {hud.banner && <div className="b-title">{hud.banner}</div>}
              {hud.bannerSub && <div className="b-sub">{hud.bannerSub}</div>}
            </div>
          ) : null}
          {hud.popupId > 0 && (
            <div className="popup" key={hud.popupId}>
              {hud.popup}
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
                {hud.ammo}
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
            <div className="kicker">3 ARENAS · DRONES · ROBOTS · RAIN</div>
            <h1>LAST SHIFT</h1>
            <p className="tag">The depot's security drones and patrol robots went rogue at the end of the night shift. Fight through three arenas.</p>
            <DifficultyPicker
              value={diff}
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
            <button className="primary" data-testid="play" onClick={() => g().start(diff, primary)}>
              PLAY
            </button>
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
                <i className="dot green" /> Medkit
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
            {hud?.lockRetry && <p className="retry">The browser needs a moment before it can capture the mouse again. Click Resume.</p>}
            <button className="primary" data-testid="resume" onClick={() => g().resume()}>
              RESUME
            </button>
            <div className="row">
              <button onClick={() => g().restart()}>RESTART</button>
              <button onClick={() => g().quitToMenu()}>MAIN MENU</button>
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
            <Controls ctrl={hud?.ctrlCrouch} />
          </div>
        </div>
      )}

      {s === 'intermission' && hud && (
        <div className="screen intermission">
          <div className="panel wide">
            <div className="stripe" />
            <div className="kicker">
              ARENA {hud.arena} OF {hud.totalArenas} CLEARED · {DIFFICULTIES[hud.difficulty].label.toUpperCase()}
            </div>
            <h1>ARMORY</h1>
            <div className="stats">
              <div>
                <span>Score</span>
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
            <p className="tag">Guns refilled, +25 health. Swap your primary before you deploy.</p>
            <Loadout
              value={primary}
              onChange={(w) => {
                setPrimary(w);
                g().setPrimary(w);
              }}
            />
            <button className="primary" data-testid="continue" onClick={() => g().continueToNextArena(primary)}>
              DEPLOY TO {hud.nextArenaName.toUpperCase()}
            </button>
            <div className="sub-stats">Next: {ARENAS[hud.arena]?.subtitle}</div>
          </div>
        </div>
      )}

      {(s === 'victory' || s === 'gameover') && hud && (
        <div className={`screen end ${s}`}>
          <div className="panel">
            <div className="stripe" />
            <div className="kicker">
              {s === 'victory' ? `ALL ${hud.totalArenas} ARENAS CLEARED` : `FELL IN ${hud.arenaName.toUpperCase()} · WAVE ${hud.wave}`} · {DIFFICULTIES[hud.difficulty].label.toUpperCase()}
            </div>
            <h1 data-testid="end-title">{s === 'victory' ? 'DEPOT SECURED' : 'TAKEN DOWN'}</h1>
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
            <button className="primary" data-testid="restart" onClick={() => g().restart()}>
              {s === 'victory' ? 'PLAY AGAIN' : 'TRY AGAIN'}
            </button>
            <div className="row">
              <button onClick={() => g().quitToMenu()}>CHANGE DIFFICULTY / LOADOUT</button>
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
