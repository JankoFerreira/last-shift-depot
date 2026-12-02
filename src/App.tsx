import { useEffect, useRef, useState } from 'react';
import { Game, HudState } from './game/Game';

const CONTROLS: [string, string][] = [
  ['WASD', 'Move'],
  ['Mouse', 'Look'],
  ['Space', 'Jump'],
  ['Shift', 'Sprint'],
  ['Left click', 'Fire'],
  ['R', 'Reload'],
  ['Esc', 'Pause'],
];

function Controls() {
  return (
    <div className="controls">
      {CONTROLS.map(([k, v]) => (
        <div key={k} className="ctl">
          <kbd>{k}</kbd>
          <span>{v}</span>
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
  const [hud, setHud] = useState<HudState | null>(null);
  const [error, setError] = useState('');
  const [sens, setSens] = useState(2.2);

  useEffect(() => {
    let game: Game;
    try {
      game = new Game(mountRef.current!);
    } catch (e) {
      setError('WebGL could not start in this browser. ' + String(e));
      return;
    }
    gameRef.current = game;
    game.attachDom({ hitmarker: hitRef.current!, vignette: vigRef.current!, damageDir: dirRef.current!, medkit: mkRef.current!, threats: thrRef.current! });
    setSens(+(game.player.sensitivity * 1000).toFixed(1));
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
  const lowAmmo = hud && !hud.reloading && hud.ammo <= 3;

  return (
    <div className="app">
      <div ref={mountRef} className="mount" />

      {/* per-frame elements driven directly by the game */}
      <div ref={vigRef} className="vignette" />
      <div ref={thrRef} className="threats" style={{ display: s === 'playing' ? 'block' : 'none' }} />
      <div ref={mkRef} className="medkit-marker" style={{ display: 'none' }}>
        <span className="mk-cross">+</span>
        <span className="mk-dist">0m</span>
      </div>
      <div ref={dirRef} className="damage-dir" />
      <div ref={hitRef} className="hitmarker">
        <i />
        <i />
        <i />
        <i />
      </div>

      {playing && hud && (
        <div className="hud">
          <div className="crosshair">
            <i className="t" />
            <i className="b" />
            <i className="l" />
            <i className="r" />
          </div>
          <div className="hud-top">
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
            <span className="lbl">SCORE</span>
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
            </div>
            <div className="bar">
              <div className="fill" style={{ width: `${hpPct}%` }} />
            </div>
          </div>
          <div className={`ammo ${hud.reloading ? 'reloading' : ''} ${hud.ammo === 0 ? 'empty' : ''}`}>
            <div className="ammo-row">
              <span className="val" data-testid="ammo">
                {hud.ammo}
              </span>
              <span className="reserve">/ ∞</span>
            </div>
            <div className="pips">
              {Array.from({ length: hud.magSize }).map((_, i) => (
                <i key={i} className={i < hud.ammo ? 'on' : ''} />
              ))}
            </div>
            <div className="ammo-hint">{hud.reloading ? 'RELOADING' : hud.ammo === 0 ? 'PRESS R' : lowAmmo ? 'R TO RELOAD' : 'P-12 SIDEARM'}</div>
          </div>
          {hud.lockFallback && <div className="fallback">Mouse capture unavailable here: look by moving the mouse inside the window</div>}
        </div>
      )}

      {s === 'menu' && (
        <div className="screen menu">
          <div className="panel">
            <div className="stripe" />
            <div className="kicker">FREIGHT DEPOT 7 · 23:47 · RAIN</div>
            <h1>LAST SHIFT</h1>
            <p className="tag">The security drones went rogue at the end of the night shift. Hold the depot for five waves.</p>
            <button className="primary" data-testid="play" onClick={() => g().start()}>
              PLAY
            </button>
            <Controls />
            {hud && hud.best > 0 && <div className="best">Best score: {hud.best.toLocaleString()}</div>}
            <div className="legend">
              <span>
                <i className="dot red" /> Rusher: fast, rams you
              </span>
              <span>
                <i className="dot amber" /> Heavy: flashes amber, then charges
              </span>
              <span>
                <i className="dot green" /> Medkit: +50 health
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
            <Controls />
          </div>
        </div>
      )}

      {(s === 'victory' || s === 'gameover') && hud && (
        <div className={`screen end ${s}`}>
          <div className="panel">
            <div className="stripe" />
            <div className="kicker">{s === 'victory' ? 'SHIFT COMPLETE' : `FELL ON WAVE ${hud.wave} OF ${hud.totalWaves}`}</div>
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
                <span>Drones down</span>
                <b>{hud.kills}</b>
              </div>
              <div>
                <span>Best</span>
                <b>{hud.best.toLocaleString()}</b>
              </div>
            </div>
            {hud.newBest && <div className="newbest">NEW BEST SCORE</div>}
            <div className="sub-stats">
              {hud.hits} hits from {hud.shots} shots · {Math.floor(hud.timeSurvived / 60)}:{String(hud.timeSurvived % 60).padStart(2, '0')} survived
            </div>
            <button className="primary" data-testid="restart" onClick={() => g().restart()}>
              {s === 'victory' ? 'PLAY AGAIN' : 'TRY AGAIN'}
            </button>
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
