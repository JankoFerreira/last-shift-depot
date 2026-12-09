import { useEffect, useState, type HTMLAttributes } from 'react';
import { StorePreview, type Look, type PreviewMode } from './StorePreview';
import { AMMO, AMMO_GUNS, ATT_TIER_KILLS } from './game/ammo';
import { STORE, StoreItem, Profile } from './game/store';
import { PRIMARIES, STORE_GUNS, WEAPONS, WeaponId } from './game/weapons';
import { swatchUrl } from './game/skins';
import { COSMETICS, CRATE_PRICE, MASTERY_CAMOS, MASTERY_GUNS, MASTERY_LEVELS, masteryLevel, type CosSlot } from './game/extras';
import { ATT_GUNS, ATT_GUN_NAMES, ATT_KINDS, ATT_TIERS, attId, type AttKind } from './game/attachments';

type Try = Partial<Look>;
type TryProps = Pick<HTMLAttributes<HTMLElement>, 'onMouseEnter' | 'onMouseLeave' | 'onClick'>;
const GUN_TABS = ['gunskin', 'gun', 'pistol', 'att', 'ammo', 'mastery', 'fav'];
const NO_PREVIEW = ['garage', 'looks', 'crates'];
/** What hovering a store item puts on the preview. */
function tryOf(it: StoreItem): Try {
  if (it.kind === 'skin') return { skin: it.id };
  if (it.kind === 'gunskin') return { gunskin: it.id, gcamo: 0 };
  if (it.kind === 'armor') return { armor: it.id };
  if (it.kind === 'helmet') return { helmet: it.id };
  if (it.kind === 'title') return { title: it.id };
  if (it.weapon) return { gun: it.weapon as WeaponId };
  return {};
}
type Tab = 'skin' | 'gunskin' | 'pistol' | 'gun' | 'armor' | 'title' | 'ammo' | 'att' | 'fav' | 'garage' | 'looks' | 'crates' | 'mastery';
const KIND_LABEL: Record<AttKind, string> = { scope: 'SCOPE', grip: 'GRIP', silencer: 'SILENCER', mag: 'MAGAZINE' };

async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/game${path}`, {
    method: body ? 'POST' : 'GET',
    credentials: 'same-origin',
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  return data as T;
}

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

function Swatch({ item }: { item: StoreItem }) {
  if (item.kind === 'gun') {
    const w = WEAPONS[item.weapon as WeaponId];
    return (
      <div className="sw gunstats">
        <small>{w.model} · {w.role}</small>
        {(['damage', 'rate', 'range', 'control'] as const).map((k) => (
          <div key={k} className="gs">
            <span>{({ damage: 'DMG', rate: 'RATE', range: 'RNG', control: 'CTRL' } as const)[k]}</span>
            <div>{Array.from({ length: 10 }, (_, i) => <i key={i} className={i < w.stats[k] ? 'on' : ''} />)}</div>
          </div>
        ))}
        <small>{w.damage}{w.pellets > 1 ? `×${w.pellets}` : ''} dmg · {w.magSize} rds · {w.rpm} rpm</small>
      </div>
    );
  }
  if (item.kind === 'pistol') {
    const w = WEAPONS[item.weapon as WeaponId];
    return (
      <div className="sw pistol">
        <b>{w.damage}</b>
        <small>dmg</small>
        <b>{w.rpm}</b>
        <small>rpm</small>
      </div>
    );
  }
  const c = item.colors!;
  const url = swatchUrl(c);
  const bg = url
    ? `url(${url}) center / 128px`
    :
    c.pattern === 'camo'
      ? `radial-gradient(circle at 30% 30%, ${hex(c.armor)} 22%, transparent 23%), radial-gradient(circle at 70% 65%, ${hex(c.armor)} 18%, transparent 19%), linear-gradient(135deg, ${hex(c.armor)}, #3a3a30)`
      : c.pattern === 'stripes'
        ? `repeating-linear-gradient(60deg, ${hex(c.armor)} 0 10px, ${hex(c.accent ?? 0x111111)} 10px 16px)`
        : c.pattern === 'metal'
          ? `linear-gradient(135deg, #fff6c8, ${hex(c.armor)} 45%, #7a5a10)`
          : hex(c.armor);
  return (
    <div className="sw" style={{ background: bg }}>
      <i style={{ background: hex(c.visor), boxShadow: `0 0 10px ${hex(c.visor)}` }} />
    </div>
  );
}

/** A store card: buy it, or equip/unequip it once owned. */
function BuyCard({ it, p, busy, act, on, preview, tp }: { it: StoreItem; p: Profile | null; busy: string; act: (k: string, path: string, body: unknown) => void; on?: boolean; preview?: string; tp?: TryProps }) {
  const owned = !!p?.owned.includes(it.id);
  const poor = (p?.coins ?? 0) < it.price;
  const have = it.weapon ? (p?.equipped.mastery?.[it.weapon] ?? 0) : 0;
  const locked = !owned && !!it.kills && have < it.kills;
  return (
    <div className={`sitem ${on ? 'equipped' : ''}`} data-testid={`item-${it.id}`} {...tp}>
      {preview && <div className="cos-preview" style={preview.startsWith('#') || preview === 'rainbow' ? { background: preview === 'rainbow' ? 'linear-gradient(90deg,#f33,#fd3,#3f6,#3bf,#c3f)' : preview } : undefined}>{preview.startsWith('#') || preview === 'rainbow' ? '' : preview}</div>}
      <b>{it.name}</b>
      <span>{it.blurb}</span>
      {locked ? (
        <em className="locked" data-testid={`lock-${it.id}`}>
          🔒 {it.kills} KILLS WITH THIS GUN · {have}/{it.kills}
        </em>
      ) : owned && it.kind === 'ammo' ? (
        on ? (
          <em>LOADED</em>
        ) : (
          <button data-testid={`equip-${it.id}`} disabled={!!busy} onClick={() => act(it.id, '/equip', { slot: 'ammo', gun: it.weapon, item: it.ammo })}>
            LOAD
          </button>
        )
      ) : owned ? (
        it.kind === 'cosmetic' || it.kind === 'armor' || it.kind === 'helmet' || it.kind === 'title' ? (
          on ? <em>EQUIPPED</em> : <button data-testid={`equip-${it.id}`} disabled={!!busy} onClick={() => act(it.id, '/equip', { slot: it.slot ?? it.kind, item: it.id })}>EQUIP</button>
        ) : (
          <em>OWNED</em>
        )
      ) : (
        <button className="primary" data-testid={`buy-${it.id}`} disabled={!!busy || poor} onClick={() => act(it.id, '/buy', { item: it.id })}>
          {poor ? `◉ ${it.price} · NEED MORE` : `BUY · ◉ ${it.price}`}
        </button>
      )}
    </div>
  );
}

/** The coin store: skins, gun skins, starting pistols and your favourite gun for quick swaps. */
export function StoreScreen({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [p, setP] = useState<Profile | null>(null);
  const [tab, setTab] = useState<Tab>('skin');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [gun, setGun] = useState('rifle');
  const [hover, setHover] = useState<Try | null>(null);
  const [pinned, setPinned] = useState<Try | null>(null);
  const [modeOver, setModeOver] = useState<PreviewMode | null>(null);
  useEffect(() => {
    setHover(null);
    setPinned(null);
    setModeOver(null);
  }, [tab, gun]);
  /** hover tries an item on, a click keeps it on */
  const tp = (t: Try): TryProps => ({ onMouseEnter: () => setHover(t), onMouseLeave: () => setHover(null), onClick: () => setPinned(t) });
  const th = (t: Try): TryProps => ({ onMouseEnter: () => setHover(t), onMouseLeave: () => setHover(null) });
  const eq = p?.equipped;
  const baseGun = (tab === 'att' || tab === 'ammo' ? gun : tab === 'pistol' ? (STORE.find((s) => s.id === eq?.pistol)?.weapon ?? 'pistol') : tab === 'gun' ? (STORE_GUNS.includes(eq?.fav as WeaponId) ? eq?.fav : STORE_GUNS[0]) : eq?.fav || 'rifle') as WeaponId;
  const tryOn: Try = { ...pinned, ...hover };
  const lookGun = (tryOn.gun ?? baseGun) as WeaponId;
  const look: Look = {
    skin: eq?.skin ?? '',
    armor: eq?.armor ?? '',
    helmet: eq?.helmet ?? '',
    title: eq?.title ?? '',
    gunskin: eq?.gunskin ?? '',
    gcamo: eq?.gcamo?.[lookGun] ?? 0,
    ...tryOn,
    gun: lookGun,
    att: { ...(eq?.att?.[lookGun] ?? {}), ...(tryOn.att ?? {}) },
  };
  const mode: PreviewMode = modeOver ?? (GUN_TABS.includes(tab) ? 'gun' : 'op');

  useEffect(() => {
    api<Profile>('/profile').then(setP, (e) => setErr(String(e.message || e)));
  }, []);

  const act = async (key: string, path: string, body: unknown) => {
    setErr('');
    setBusy(key);
    try {
      setP(await api<Profile>(path, body));
      onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
    setBusy('');
  };

  const items = STORE.filter((s) => s.kind === tab && !s.crate);
  const [crate, setCrate] = useState<{ spinning: boolean; prize?: { type: string; coins?: number; id?: string; rarity: string } } | null>(null);
  const openCrate = async (path: '/crate' | '/chest' = '/crate') => {
    setErr('');
    setCrate({ spinning: true });
    try {
      const r = await api<{ prize: { type: string; coins?: number; id?: string; rarity: string }; profile: Profile }>(path, {});
      await new Promise((ok) => setTimeout(ok, 1400));
      setP(r.profile);
      setCrate({ spinning: false, prize: r.prize });
      onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setCrate(null);
    }
  };
  return (
    <div className="screen store" data-testid="store">
      <div className="panel wide">
        <div className="stripe" />
        <div className="store-head">
          <div>
            <div className="kicker">YOUR PROFILE · {p?.name ?? '…'}</div>
            <h2>STORE</h2>
          </div>
          <div className="coins big" data-testid="store-coins">
            ◉ {p?.coins ?? '…'}
          </div>
        </div>
        <div className="seg tabs">
          {(
            [
              ['skin', 'SKINS'],
              ['gunskin', 'GUN SKINS'],
              ['gun', 'PREMIUM GUNS'],
              ['armor', 'ARMOUR'],
              ['ammo', 'AMMO'],
              ['title', 'TITLES'],
              ['pistol', 'PISTOLS'],
              ['att', 'GUN UPGRADES'],
              ['fav', 'FAVOURITE GUN'],
              ['garage', 'GARAGE & MAPS'],
              ['looks', 'LOOKS'],
              ['crates', 'MYSTERY CRATES'],
              ['mastery', 'MASTERY'],
            ] as [Tab, string][]
          ).map(([id, label]) => (
            <button key={id} className={tab === id ? 'sel' : ''} data-testid={`store-tab-${id}`} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
        <div className={`store-body ${NO_PREVIEW.includes(tab) ? 'nopreview' : ''}`}>
        <div className="store-main">
        {tab === 'gun' && <p className="tag">Premium guns are yours for good: pick them as your primary in the menu (missions and co-op), and in battles make one your favourite and press U to swap to it (5 coins). Buying one makes it your favourite.</p>}
        {tab === 'att' ? (
          <>
            <p className="tag">Bought upgrades stay on that gun for good: every time you hold one, in missions and battles. Better tiers unlock with kills on that gun: 10 kills for tier 2, 25 for tier 3, 50 for tier 4. In a match, U can still add an unlocked tier for that match.</p>
            <div className="seg tabs gunpick">
              {Object.keys(ATT_GUNS).map((g) => (
                <button key={g} className={gun === g ? 'sel' : ''} data-testid={`attgun-${g}`} onClick={() => setGun(g)}>
                  {ATT_GUN_NAMES[g]}
                </button>
              ))}
            </div>
            <div className="att-rows">
              {ATT_KINDS.filter((k) => ATT_GUNS[gun][k]).map((k) => {
                const on = p?.equipped.att?.[gun]?.[k] ?? 0;
                return (
                  <div key={k} className="att-row">
                    <div className="att-kind">{KIND_LABEL[k]}</div>
                    <button className={`att-opt ${!on ? 'equipped' : ''}`} {...th({ att: { [k]: 0 } })} disabled={!!busy || !on} onClick={() => act('off', '/equip', { slot: 'att', gun, kind: k, tier: 0 })}>
                      <b>None</b>
                      <span>{gun === 'marksman' && k === 'scope' ? 'Built-in 4× scope' : 'Factory'}</span>
                    </button>
                    {ATT_GUNS[gun][k]!.map((t) => {
                      const def = ATT_TIERS[k].find((x) => x.tier === t)!;
                      const id = attId(gun, k, t);
                      const owned = !!p?.owned.includes(id);
                      const poor = (p?.coins ?? 0) < def.price;
                      const need = ATT_TIER_KILLS[t] ?? 0;
                      const have = p?.equipped.mastery?.[gun] ?? 0;
                      return (
                        <div key={t} className={`att-opt ${on === t ? 'equipped' : ''}`} data-testid={`att-${gun}-${k}-${t}`} {...tp({ att: { [k]: t } })}>
                          <b>{def.name}</b>
                          <span>{def.blurb}</span>
                          {!owned && have < need ? (
                            <em className="locked" data-testid={`lock-${id}`}>
                              🔒 {need} KILLS · {have}/{need}
                            </em>
                          ) : owned ? (
                            on === t ? (
                              <em>FITTED</em>
                            ) : (
                              <button disabled={!!busy} onClick={() => act(id, '/equip', { slot: 'att', gun, kind: k, tier: t })}>
                                FIT
                              </button>
                            )
                          ) : (
                            <button className="primary" data-testid={`buy-${id}`} disabled={!!busy || poor} onClick={() => act(id, '/buy', { item: id })}>
                              {poor ? `◉ ${def.price} · NEED MORE` : `BUY · ◉ ${def.price}`}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </>
        ) : tab === 'ammo' ? (
          <>
            <p className="tag">Special rounds unlock with kills on each gun (10, 25, 50 and 100), then you buy them once and load them. Every round has a catch.</p>
            <div className="seg tabs gunpick">
              {AMMO_GUNS.map((g) => (
                <button key={g} className={gun === g ? 'sel' : ''} data-testid={`ammogun-${g}`} onClick={() => setGun(g)}>
                  {ATT_GUN_NAMES[g]} <small>· {p?.equipped.mastery?.[g] ?? 0} kills</small>
                </button>
              ))}
            </div>
            <div className="store-grid">
              <button className={`sitem ${p && !p.equipped.ammo?.[gun] ? 'equipped' : ''}`} data-testid="ammo-standard" disabled={!!busy || !p?.equipped.ammo?.[gun]} onClick={() => act('std', '/equip', { slot: 'ammo', gun, item: '' })}>
                <b>Standard</b>
                <span>Normal rounds. No bonus, no catch.</span>
              </button>
              {STORE.filter((i) => i.kind === 'ammo' && i.weapon === gun).map((it) => (
                <div key={it.id} className="ammo-card">
                  <BuyCard it={it} p={p} busy={busy} act={act} tp={tp(tryOf(it))} on={p?.equipped.ammo?.[gun] === it.ammo} />
                  <div className="proscons">
                    <span className="pro">+ {AMMO[it.ammo!].pro}</span>
                    <span className="con">− {AMMO[it.ammo!].con}</span>
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : tab === 'title' ? (
          <>
            <p className="tag">Prestige titles sit above your name on your name tag, on the scoreboard and in the lobby. Pure bragging rights.</p>
            <div className="store-grid">
              <button className={`sitem ${p && !p.equipped.title ? 'equipped' : ''}`} data-testid="unequip-title" {...th({ title: '' })} disabled={!!busy || !p?.equipped.title} onClick={() => act('none', '/equip', { slot: 'title', item: '' })}>
                <b>No title</b>
                <span>Just your name.</span>
              </button>
              {STORE.filter((i) => i.kind === 'title').map((it) => (
                <BuyCard key={it.id} it={it} p={p} busy={busy} act={act} tp={tp(tryOf(it))} on={p?.equipped.title === it.id} />
              ))}
            </div>
          </>
        ) : tab === 'armor' ? (
          <>
            <p className="tag">You wear it in battles and co-op, and everyone can see it. Armour soaks part of every body hit; ceramic plates stop one shot that would have killed you (railgun included), then shatter. Headshots skip your armour unless you wear a helmet. In a match: U then 6 refills everything for ◉ 10, and blue plates on the map give +25.</p>
            {(['armor', 'helmet'] as const).map((slot) => (
              <div key={slot} className="looks-row">
                <div className="att-kind">{slot === 'armor' ? 'BODY ARMOUR' : 'HELMETS'}</div>
                <div className="store-grid">
                  <button className={`sitem ${p && !p.equipped[slot] ? 'equipped' : ''}`} data-testid={`unequip-${slot}`} {...th({ [slot]: '' })} disabled={!!busy || !p?.equipped[slot]} onClick={() => act('none', '/equip', { slot, item: '' })}>
                    <b>None</b>
                    <span>{slot === 'armor' ? 'Fastest. Pick up plates for up to 50 armour.' : 'Headshots do full damage.'}</span>
                  </button>
                  {STORE.filter((i) => i.kind === slot).map((it) => (
                    <BuyCard key={it.id} it={it} p={p} busy={busy} act={act} tp={tp(tryOf(it))} on={p?.equipped[slot] === it.id} />
                  ))}
                </div>
              </div>
            ))}
          </>
        ) : tab === 'garage' ? (
          <>
            <p className="tag">Vehicles: in battles press V to call yours beside you (every 45 s), V to get in and out, W/S to drive, A/D to steer. Ram people for damage. Weather: unlocks night and storm versions of every battle map for rooms you host.</p>
            <div className="store-grid">
              {STORE.filter((i) => i.kind === 'vehicle' || i.kind === 'variant').map((it) => (
                <BuyCard key={it.id} it={it} p={p} busy={busy} act={act} tp={tp(tryOf(it))} />
              ))}
            </div>
          </>
        ) : tab === 'looks' ? (
          <>
            <p className="tag">Everyone in your match sees these: bullet tracers, an icon next to your kills, an effect on whoever you kill, a sound when you die, and a dance (B, and automatically when you win).</p>
            {(['tracer', 'icon', 'killfx', 'death', 'dance'] as CosSlot[]).map((slot) => (
              <div key={slot} className="looks-row">
                <div className="att-kind">{({ tracer: 'TRACERS', icon: 'KILL ICON', killfx: 'KILL EFFECT', death: 'DEATH SOUND', dance: 'DANCE' } as const)[slot]}</div>
                <div className="store-grid">
                  <button className={`sitem ${p && !p.equipped[slot] ? 'equipped' : ''}`} disabled={!!busy || !p?.equipped[slot]} onClick={() => act('none', '/equip', { slot, item: '' })}>
                    <b>None</b>
                    <span>Standard</span>
                  </button>
                  {COSMETICS.filter((c) => c.slot === slot).map((c) => {
                    const it = STORE.find((x) => x.id === c.id)!;
                    if (c.crate && !p?.owned.includes(c.id)) return null;
                    return <BuyCard key={c.id} it={it} p={p} busy={busy} act={act} tp={tp(tryOf(it))} on={p?.equipped[slot] === c.id} preview={slot === 'tracer' ? c.value : slot === 'icon' ? c.value : undefined} />;
                  })}
                </div>
              </div>
            ))}
          </>
        ) : tab === 'crates' ? (
          <div className="crate-area">
            <p className="tag">◉ {CRATE_PRICE} a crate. Coins (2% chance of a 1,000-coin jackpot), skins, gun skins, attachments, cosmetics, crate-only exclusives (Aurora, Inferno and Glitch skins, the Ghost icon, the Black Hole kill effect), and a small chance of a premium gun. You never get something you already own.</p>
            <div className={`crate-box ${crate?.spinning ? 'spin' : ''} ${crate?.prize ? `r-${crate.prize.rarity}` : ''}`} data-testid="crate-box">
              {crate?.spinning ? '?' : crate?.prize ? (crate.prize.type === 'coins' ? `◉ ${crate.prize.coins}` : STORE.find((x) => x.id === crate.prize!.id)?.name ?? 'Item') : '▣'}
              {crate?.prize && <small data-testid="crate-prize">{crate.prize.rarity.toUpperCase()}</small>}
            </div>
            <button className="primary" data-testid="open-crate" disabled={!!busy || crate?.spinning || (p?.coins ?? 0) < CRATE_PRICE} onClick={() => openCrate()}>
              OPEN A CRATE · ◉ {CRATE_PRICE}
            </button>
            <div className="chest-row">
              <span>
                🧰 TREASURE CHESTS <b data-testid="chest-count">{p?.equipped.chests ?? 0}</b>
              </span>
              <small>Dig up the treasure marked ✕ in a paid battle to find one: coins, attachments, gun skins or skins.</small>
              <button data-testid="open-chest" disabled={!!busy || crate?.spinning || (p?.equipped.chests ?? 0) < 1} onClick={() => openCrate('/chest')}>
                OPEN A CHEST
              </button>
            </div>
          </div>
        ) : tab === 'mastery' ? (
          <>
            <p className="tag">Kills with a gun level it up and unlock its mastery camos: Bronze (10), Silver (25), Gold (50), Diamond (100) and Dark Matter (200, animated). No shortcuts: every camo has to be earned.</p>
            <div className="mastery-list">
              {MASTERY_GUNS.map((gun) => {
                const kills = p?.equipped.mastery?.[gun] ?? 0;
                const lvl = masteryLevel(kills);
                const next = MASTERY_LEVELS.find((m) => kills < m.kills);
                const prev = MASTERY_LEVELS.filter((m) => m.level <= lvl).pop()?.kills ?? 0;
                const pct = next ? ((kills - prev) / (next.kills - prev)) * 100 : 100;
                const on = p?.equipped.gcamo?.[gun] ?? 0;
                return (
                  <div key={gun} className="mastery-row" data-testid={`mastery-${gun}`} {...tp({ gun: gun as WeaponId })}>
                    <div className="m-name">
                      <b>{WEAPONS[gun as WeaponId].name}</b>
                      <small>{kills} kills{next ? ` · ${next.name} at ${next.kills}` : ' · maxed'}</small>
                      <div className="m-bar"><i style={{ width: `${pct}%` }} /></div>
                    </div>
                    <div className="m-camos">
                      {MASTERY_LEVELS.map((m) => {
                        const c = MASTERY_CAMOS[m.level];
                        const got = lvl >= m.level;
                        return (
                          <span key={m.level} className="m-wrap" {...th({ gun: gun as WeaponId, gcamo: m.level })}><button title={m.name} className={`m-camo ${on === m.level ? 'sel' : ''}`} disabled={!got || !!busy} style={{ background: got ? `#${c.armor.toString(16).padStart(6, '0')}` : '#1a1d22', boxShadow: got ? `0 0 8px #${c.visor.toString(16).padStart(6, '0')}` : 'none' }} onClick={() => act(`${gun}${m.level}`, '/equip', { slot: 'gcamo', gun, tier: on === m.level ? 0 : m.level })}>
                            {got ? m.name[0] : '🔒'}
                          </button></span>
                        );
                      })}
                    </div>
                    {next && <div className="m-next">{next.kills - kills} more kills for {next.name}</div>}
                  </div>
                );
              })}
            </div>
          </>
        ) : tab === 'fav' ? (
          <>
            <p className="tag">In a co-op match, press U to swap the gun you're holding for your favourite (1 coin, or 5 for a premium gun). U also fits the next scope, silencer, grip or magazine up for that match (2 coins each).</p>
            <div className="store-grid">
              {[...PRIMARIES, ...STORE_GUNS.filter((g) => p?.owned.includes(`wpn-${g}`))].map((w) => (
                <button key={w} className={`sitem ${p?.equipped.fav === w ? 'equipped' : ''}`} data-testid={`fav-${w}`} {...th({ gun: w })} disabled={!!busy} onClick={() => act(w, '/equip', { slot: 'fav', item: w })}>
                  <b>{WEAPONS[w].name}</b>
                  <small>{WEAPONS[w].model}</small>
                  <span>{WEAPONS[w].role}</span>
                  {p?.equipped.fav === w && <em>FAVOURITE</em>}
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="store-grid">
            {tab !== 'skin' && tab !== 'gunskin' ? null : (
              <button className={`sitem ${p && !p.equipped[tab] ? 'equipped' : ''}`} {...th(tab === 'skin' ? { skin: '' } : { gunskin: '', gcamo: 0 })} disabled={!!busy} onClick={() => act('none', '/equip', { slot: tab, item: '' })}>
                <div className="sw" style={{ background: tab === 'skin' ? '#4c5238' : '#2a2c30' }} />
                <b>Standard issue</b>
                <span>Free</span>
                {p && !p.equipped[tab] && <em>EQUIPPED</em>}
              </button>
            )}
            {tab === 'pistol' && (
              <button className={`sitem ${p && !p.equipped.pistol ? 'equipped' : ''}`} {...th({ gun: 'pistol' })} disabled={!!busy} onClick={() => act('none', '/equip', { slot: 'pistol', item: '' })}>
                <div className="sw pistol">
                  <b>28</b>
                  <small>dmg</small>
                  <b>420</b>
                  <small>rpm</small>
                </div>
                <b>Nightjar P-12</b>
                <span>Free · the standard sidearm</span>
                {p && !p.equipped.pistol && <em>EQUIPPED</em>}
              </button>
            )}
            {items.map((it) => {
              const owned = !!p?.owned.includes(it.id);
              const on = it.kind === 'gun' ? p?.equipped.fav === it.weapon : p?.equipped[it.kind as 'skin' | 'gunskin' | 'pistol'] === it.id;
              const poor = (p?.coins ?? 0) < it.price;
              return (
                <div key={it.id} className={`sitem ${on ? 'equipped' : ''}`} data-testid={`item-${it.id}`} {...tp(tryOf(it))}>
                  <Swatch item={it} />
                  <b>{it.name}</b>
                  <span>{it.blurb}</span>
                  {owned ? (
                    on ? (
                      <em>{it.kind === 'gun' ? 'OWNED · FAVOURITE' : 'EQUIPPED'}</em>
                    ) : it.kind === 'gun' ? (
                      <button disabled={!!busy} onClick={() => act(it.id, '/equip', { slot: 'fav', item: it.weapon })}>
                        OWNED · MAKE FAVOURITE
                      </button>
                    ) : (
                      <button disabled={!!busy} onClick={() => act(it.id, '/equip', { slot: it.kind, item: it.id })}>
                        EQUIP
                      </button>
                    )
                  ) : (
                    <button className="primary" data-testid={`buy-${it.id}`} disabled={!!busy || poor} onClick={() => act(it.id, '/buy', { item: it.id })}>
                      {poor ? `◉ ${it.price} · NEED MORE` : `BUY · ◉ ${it.price}`}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
        </div>
        {!NO_PREVIEW.includes(tab) && <StorePreview look={look} mode={mode} name={p?.name ?? ''} onMode={setModeOver} />}
        </div>
        {err && <div className="neterr">{err}</div>}
        <div className="hint">Earn coins by extracting in co-op missions and by winning battle pots.</div>
        <button data-testid="store-close" onClick={onClose}>
          BACK
        </button>
      </div>
    </div>
  );
}
