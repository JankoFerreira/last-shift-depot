import { useEffect, useState } from 'react';
import { STORE, StoreItem, Profile } from './game/store';
import { PRIMARIES, STORE_GUNS, WEAPONS, WeaponId } from './game/weapons';
import { swatchUrl } from './game/skins';
import { ATT_GUNS, ATT_GUN_NAMES, ATT_KINDS, ATT_TIERS, attId, type AttKind } from './game/attachments';

type Tab = 'skin' | 'gunskin' | 'pistol' | 'gun' | 'att' | 'fav';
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

/** The coin store: skins, gun skins, starting pistols and your favourite gun for quick swaps. */
export function StoreScreen({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [p, setP] = useState<Profile | null>(null);
  const [tab, setTab] = useState<Tab>('skin');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [gun, setGun] = useState('rifle');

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

  const items = STORE.filter((s) => s.kind === tab);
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
              ['pistol', 'PISTOLS'],
              ['att', 'GUN UPGRADES'],
              ['fav', 'FAVOURITE GUN'],
            ] as [Tab, string][]
          ).map(([id, label]) => (
            <button key={id} className={tab === id ? 'sel' : ''} data-testid={`store-tab-${id}`} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
        {tab === 'gun' && <p className="tag">Premium guns are yours for good: pick them as your primary in the menu (missions and co-op), and in battles make one your favourite and press U to swap to it (5 coins). Buying one makes it your favourite.</p>}
        {tab === 'att' ? (
          <>
            <p className="tag">Bought upgrades stay on that gun for good: every time you hold one, in missions and battles. In a match, U can still add more for 2 coins (until you drop the gun).</p>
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
                    <button className={`att-opt ${!on ? 'equipped' : ''}`} disabled={!!busy || !on} onClick={() => act('off', '/equip', { slot: 'att', gun, kind: k, tier: 0 })}>
                      <b>None</b>
                      <span>{gun === 'marksman' && k === 'scope' ? 'Built-in 4× scope' : 'Factory'}</span>
                    </button>
                    {ATT_GUNS[gun][k]!.map((t) => {
                      const def = ATT_TIERS[k].find((x) => x.tier === t)!;
                      const id = attId(gun, k, t);
                      const owned = !!p?.owned.includes(id);
                      const poor = (p?.coins ?? 0) < def.price;
                      return (
                        <div key={t} className={`att-opt ${on === t ? 'equipped' : ''}`} data-testid={`att-${gun}-${k}-${t}`}>
                          <b>{def.name}</b>
                          <span>{def.blurb}</span>
                          {owned ? (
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
        ) : tab === 'fav' ? (
          <>
            <p className="tag">In a co-op match, press U to swap the gun you're holding for your favourite (1 coin, or 5 for a premium gun). U also fits the next scope, silencer, grip or magazine up for that match (2 coins each).</p>
            <div className="store-grid">
              {[...PRIMARIES, ...STORE_GUNS.filter((g) => p?.owned.includes(`wpn-${g}`))].map((w) => (
                <button key={w} className={`sitem ${p?.equipped.fav === w ? 'equipped' : ''}`} data-testid={`fav-${w}`} disabled={!!busy} onClick={() => act(w, '/equip', { slot: 'fav', item: w })}>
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
              <button className={`sitem ${p && !p.equipped[tab] ? 'equipped' : ''}`} disabled={!!busy} onClick={() => act('none', '/equip', { slot: tab, item: '' })}>
                <div className="sw" style={{ background: tab === 'skin' ? '#4c5238' : '#2a2c30' }} />
                <b>Standard issue</b>
                <span>Free</span>
                {p && !p.equipped[tab] && <em>EQUIPPED</em>}
              </button>
            )}
            {tab === 'pistol' && (
              <button className={`sitem ${p && !p.equipped.pistol ? 'equipped' : ''}`} disabled={!!busy} onClick={() => act('none', '/equip', { slot: 'pistol', item: '' })}>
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
                <div key={it.id} className={`sitem ${on ? 'equipped' : ''}`} data-testid={`item-${it.id}`}>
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
        {err && <div className="neterr">{err}</div>}
        <div className="hint">Earn coins by extracting in co-op missions and by winning battle pots.</div>
        <button data-testid="store-close" onClick={onClose}>
          BACK
        </button>
      </div>
    </div>
  );
}
