// Career stats, rivalries (who you've killed most and who kills you most), weapons, and a leaderboard.
import { useEffect, useState } from 'react';
import { WEAPONS, WeaponId } from './game/weapons';
import type { ScoreRow } from './game/stats';
import { TITLES } from './game/extras';

interface Rival {
  id: string;
  name: string;
  killed: number;
  killedBy: number;
}
interface WeaponRow {
  id: string;
  k: number;
  s: number;
  h: number;
  hd: number;
  acc: number;
  hs: number;
}
export interface PlayerStats {
  id: string;
  name: string;
  wins: number;
  coinsWon: number;
  kills: number;
  deaths: number;
  kd: number;
  hsKills: number;
  battles: number;
  missions: number;
  winRate: number;
  robots: number;
  drones: number;
  animals: number;
  shots: number;
  hits: number;
  heads: number;
  acc: number;
  hsRate: number;
  dmg: number;
  streak: number;
  longest: number;
  weapons?: WeaponRow[];
  rivals?: Rival[];
}

const get = async <T,>(path: string): Promise<T> => {
  const r = await fetch(`/api/game${path}`, { credentials: 'include' });
  if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error || 'Could not load stats');
  return r.json();
};
const wname = (id: string) => WEAPONS[id as WeaponId]?.name ?? id;
const n = (v: number) => v.toLocaleString('en-ZA');

type Tab = 'me' | 'rivals' | 'weapons' | 'board';
type SortKey = 'wins' | 'kills' | 'kd' | 'acc' | 'hsRate' | 'streak' | 'longest' | 'robots';

export function StatsScreen({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('me');
  const [me, setMe] = useState<PlayerStats | null>(null);
  const [board, setBoard] = useState<PlayerStats[]>([]);
  const [vs, setVs] = useState<PlayerStats | null>(null);
  const [sort, setSort] = useState<SortKey>('wins');
  const [err, setErr] = useState('');

  useEffect(() => {
    get<PlayerStats>('/stats').then(setMe, (e) => setErr(String(e.message || e)));
    get<PlayerStats[]>('/stats/board').then(setBoard, () => {});
  }, []);
  const openVs = (id: string) => {
    setVs(null);
    get<PlayerStats>(`/stats/${id}`).then(setVs, () => {});
  };

  const sorted = [...board].sort((a, b) => (b[sort] as number) - (a[sort] as number) || b.kills - a.kills);
  const nemesis = me?.rivals?.filter((r) => r.killedBy > 0).sort((a, b) => b.killedBy - a.killedBy)[0];
  const victim = me?.rivals?.filter((r) => r.killed > 0).sort((a, b) => b.killed - a.killed)[0];

  return (
    <div className="screen store stats-screen" data-testid="stats">
      <div className="panel wide">
        <div className="stripe" />
        <div className="store-head">
          <div>
            <div className="kicker">WHO'S REALLY BETTER{me ? ` · ${me.name}` : ''}</div>
            <h2>STATS</h2>
          </div>
        </div>
        <div className="seg tabs stats-tabs">
          {(
            [
              ['me', 'CAREER'],
              ['rivals', 'RIVALS'],
              ['weapons', 'WEAPONS'],
              ['board', 'LEADERBOARD'],
            ] as [Tab, string][]
          ).map(([t, label]) => (
            <button key={t} data-testid={`stats-tab-${t}`} className={tab === t ? 'sel' : ''} onClick={() => setTab(t)}>
              {label}
            </button>
          ))}
        </div>
        {err && <div className="neterr">{err}</div>}
        {!me && !err && <p className="tag">Loading…</p>}

        {me && tab === 'me' && (
          <>
            <p className="tag">Counted in room games (battles and co-op missions). Kills, deaths and K/D are battles against other players.</p>
            <div className="stat-grid" data-testid="career">
              <Stat label="Wins" value={n(me.wins)} sub={`${me.winRate}% of ${n(me.battles)} battles`} big />
              <Stat label="Kills" value={n(me.kills)} sub={`${n(me.deaths)} deaths`} big testid="career-kills" />
              <Stat label="K/D" value={me.kd.toFixed(2)} big testid="career-kd" />
              <Stat label="Accuracy" value={`${me.acc}%`} sub={`${n(me.hits)} hits / ${n(me.shots)} shots`} big testid="career-acc" />
              <Stat label="Headshots" value={n(me.heads)} sub={`${me.hsRate}% of hits`} testid="career-heads" />
              <Stat label="Headshot kills" value={n(me.hsKills)} />
              <Stat label="Best streak" value={n(me.streak)} sub="kills in one life" />
              <Stat label="Longest kill" value={`${n(me.longest)} m`} />
              <Stat label="Damage to players" value={n(me.dmg)} />
              <Stat label="Robots" value={n(me.robots + me.drones)} sub={`${n(me.missions)} co-op missions`} testid="career-robots" />
              <Stat label="Animals" value={n(me.animals)} />
              <Stat label="Coins won" value={`◉ ${n(me.coinsWon)}`} />
            </div>
            {(nemesis || victim) && (
              <div className="rival-callouts">
                {victim && (
                  <div className="callout good" data-testid="fav-victim">
                    <span>FAVOURITE VICTIM</span>
                    <b>{victim.name}</b>
                    <em>killed {victim.killed}×</em>
                  </div>
                )}
                {nemesis && (
                  <div className="callout bad" data-testid="nemesis">
                    <span>NEMESIS</span>
                    <b>{nemesis.name}</b>
                    <em>killed you {nemesis.killedBy}×</em>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {me && tab === 'rivals' && (
          <>
            <p className="tag">Everyone you've fought in battles. Tap a name to compare head to head.</p>
            {!me.rivals?.length && <p className="tag">No battle kills yet. Go settle it.</p>}
            <table className="stat-table" data-testid="rivals">
              <thead>
                <tr>
                  <th>Player</th>
                  <th>You killed them</th>
                  <th>They killed you</th>
                  <th>Head to head</th>
                </tr>
              </thead>
              <tbody>
                {me.rivals?.map((r) => (
                  <tr key={r.id} data-testid={`rival-${r.name}`}>
                    <td>
                      <button className="link" onClick={() => openVs(r.id)}>
                        {r.name}
                      </button>
                    </td>
                    <td className="good">{r.killed}</td>
                    <td className="bad">{r.killedBy}</td>
                    <td>
                      <b className={r.killed > r.killedBy ? 'good' : r.killed < r.killedBy ? 'bad' : ''}>
                        {r.killed > r.killedBy ? `YOU +${r.killed - r.killedBy}` : r.killed < r.killedBy ? `THEM +${r.killedBy - r.killed}` : 'LEVEL'}
                      </b>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {vs && <Compare a={me} b={vs} onClose={() => setVs(null)} />}
          </>
        )}

        {me && tab === 'weapons' && (
          <>
            <p className="tag">Kills are battle kills. Accuracy and headshots count every room game.</p>
            <table className="stat-table" data-testid="weapon-stats">
              <thead>
                <tr>
                  <th>Gun</th>
                  <th>Kills</th>
                  <th>Shots</th>
                  <th>Accuracy</th>
                  <th>Headshots</th>
                </tr>
              </thead>
              <tbody>
                {me.weapons?.map((w) => (
                  <tr key={w.id}>
                    <td>{wname(w.id)}</td>
                    <td>{w.k}</td>
                    <td>{n(w.s)}</td>
                    <td>{w.acc}%</td>
                    <td>
                      {w.hd} <span className="dim">({w.hs}%)</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        {tab === 'board' && (
          <>
            <div className="sort-row">
              SORT BY
              {(
                [
                  ['wins', 'Wins'],
                  ['kills', 'Kills'],
                  ['kd', 'K/D'],
                  ['acc', 'Accuracy'],
                  ['hsRate', 'Headshot %'],
                  ['streak', 'Streak'],
                  ['longest', 'Longest kill'],
                  ['robots', 'Robots'],
                ] as [SortKey, string][]
              ).map(([k, label]) => (
                <button key={k} className={sort === k ? 'on' : ''} data-testid={`sort-${k}`} onClick={() => setSort(k)}>
                  {label}
                </button>
              ))}
            </div>
            <table className="stat-table" data-testid="leaderboard">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Player</th>
                  <th>Wins</th>
                  <th>Kills</th>
                  <th>K/D</th>
                  <th>Accuracy</th>
                  <th>HS %</th>
                  <th>Streak</th>
                  <th>Longest</th>
                  <th>Robots</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((p, i) => (
                  <tr key={p.id} className={p.id === me?.id ? 'me' : ''}>
                    <td>{i === 0 ? '👑' : i + 1}</td>
                    <td>
                      {p.id === me?.id ? (
                        <b>{p.name} (you)</b>
                      ) : (
                        <button
                          className="link"
                          onClick={() => {
                            setTab('rivals');
                            openVs(p.id);
                          }}
                        >
                          {p.name}
                        </button>
                      )}
                    </td>
                    <td>{p.wins}</td>
                    <td>{p.kills}</td>
                    <td>{p.kd.toFixed(2)}</td>
                    <td>{p.acc}%</td>
                    <td>{p.hsRate}%</td>
                    <td>{p.streak}</td>
                    <td>{p.longest} m</td>
                    <td>{p.robots + p.drones}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        <button data-testid="stats-close" onClick={onClose}>
          BACK
        </button>
      </div>
    </div>
  );
}

function Stat({ label, value, sub, big, testid }: { label: string; value: string; sub?: string; big?: boolean; testid?: string }) {
  return (
    <div className={`stat-card ${big ? 'big' : ''}`} data-testid={testid}>
      <span>{label}</span>
      <b>{value}</b>
      {sub && <em>{sub}</em>}
    </div>
  );
}

/** You vs another player, line by line, with the better number lit up. */
function Compare({ a, b, onClose }: { a: PlayerStats; b: PlayerStats; onClose: () => void }) {
  const mine = a.rivals?.find((r) => r.id === b.id);
  const rows: [string, number, number, string?][] = [
    ['Kills on each other', mine?.killed ?? 0, mine?.killedBy ?? 0],
    ['Wins', a.wins, b.wins],
    ['Kills', a.kills, b.kills],
    ['K/D', a.kd, b.kd],
    ['Accuracy', a.acc, b.acc, '%'],
    ['Headshot %', a.hsRate, b.hsRate, '%'],
    ['Headshot kills', a.hsKills, b.hsKills],
    ['Best streak', a.streak, b.streak],
    ['Longest kill', a.longest, b.longest, ' m'],
    ['Robots', a.robots + a.drones, b.robots + b.drones],
    ['Coins won', a.coinsWon, b.coinsWon],
  ];
  const score = rows.reduce((s, [, x, y]) => s + (x > y ? 1 : x < y ? -1 : 0), 0);
  return (
    <div className="compare" data-testid="compare">
      <div className="compare-head">
        <b>YOU</b>
        <span>vs</span>
        <b>{b.name.toUpperCase()}</b>
        <button className="close" onClick={onClose}>
          ✕
        </button>
      </div>
      {rows.map(([label, x, y, unit = '']) => (
        <div key={label} className="compare-row">
          <b className={x > y ? 'win' : ''}>
            {label === 'K/D' ? x.toFixed(2) : n(x)}
            {unit}
          </b>
          <span>{label}</span>
          <b className={y > x ? 'win' : ''}>
            {label === 'K/D' ? y.toFixed(2) : n(y)}
            {unit}
          </b>
        </div>
      ))}
      <div className="verdict" data-testid="verdict">
        {score > 0 ? 'YOU’RE BETTER. TELL THEM.' : score < 0 ? `${b.name.toUpperCase()} HAS THE EDGE… FOR NOW` : 'DEAD EVEN'}
      </div>
    </div>
  );
}

/** The match scoreboard: held Tab in a match, and on the end screen. */
export function Scoreboard({ rows, me, battle }: { rows: ScoreRow[]; me: string; battle: boolean }) {
  return (
    <table className="stat-table scoreboard" data-testid="scoreboard">
      <thead>
        <tr>
          <th>Player</th>
          {battle ? (
            <>
              <th>K</th>
              <th>D</th>
              <th>HS kills</th>
            </>
          ) : (
            <th>Robots</th>
          )}
          <th>Accuracy</th>
          <th>Headshots</th>
          {battle ? <th>Damage</th> : <th>Animals</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.id} className={r.id === me ? 'me' : ''} data-testid={`score-${r.name}`} data-k={r.k} data-d={r.d} data-s={r.s} data-h={r.h}>
            <td>
              {i === 0 && (battle ? r.k : r.rk) > 0 ? '👑 ' : ''}
              {r.title && TITLES[r.title] && <span className={`title-chip ${TITLES[r.title].gold ? 'gold' : ''}`}>{TITLES[r.title].name}</span>}
              {r.name}
            </td>
            {battle ? (
              <>
                <td>{r.k}</td>
                <td>{r.d}</td>
                <td>{r.hk}</td>
              </>
            ) : (
              <td>{r.rk}</td>
            )}
            <td>{r.s ? Math.round((r.h / r.s) * 100) : 0}%</td>
            <td>{r.hd}</td>
            {battle ? <td>{r.dmg}</td> : <td>{r.ak}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
