import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildOperatorModel, paintOperator } from './game/OperatorModel';
import { addHelmet, addVest } from './game/armorModels';
import { buildAttachments } from './game/attachmentModels';
import type { AttSet } from './game/attachments';
import { MASTERY_CAMOS, TITLES } from './game/extras';
import { paintWeapon } from './game/skins';
import { STORE } from './game/store';
import { MODEL_BUILDERS, WEAPONS, type WeaponId } from './game/weapons';

/** Everything the store preview shows: what you wear and the gun you're looking at. */
export interface Look {
  skin: string;
  armor: string;
  helmet: string;
  title: string;
  gun: WeaponId;
  gunskin: string;
  /** mastery camo level on that gun (beats the gun skin) */
  gcamo: number;
  att: AttSet;
}
export type PreviewMode = 'op' | 'gun';

const BY_ID = Object.fromEntries(STORE.map((s) => [s.id, s]));
const PISTOLS = ['pistol', 'viper', 'needle', 'magnum', 'knife'];
const TEAM = 0xffb21a;

function gunColors(l: Look) {
  return l.gcamo ? (MASTERY_CAMOS[l.gcamo] ?? null) : l.gunskin ? (BY_ID[l.gunskin]?.colors ?? null) : null;
}

/** A gun model with its skin and attachments, centred on the origin and scaled to `len` long. */
function gunModel(l: Look, len: number) {
  const build = MODEL_BUILDERS[l.gun];
  if (!build) return null;
  const m = build();
  buildAttachments(m, l.gun, l.att);
  if (m.reticle) m.reticle.visible = false;
  m.group.traverse((o) => {
    const role = ((o as THREE.Mesh).material as THREE.Material | undefined)?.userData?.role;
    if (role === 'glove' || role === 'sleeve') o.visible = false;
  });
  paintWeapon(m.group, gunColors(l));
  const holder = new THREE.Group();
  holder.add(m.group);
  m.group.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(m.group);
  const size = box.getSize(new THREE.Vector3());
  const c = box.getCenter(new THREE.Vector3());
  const k = len / Math.max(size.z, size.x, 0.001);
  m.group.position.sub(c).multiplyScalar(k);
  m.group.scale.multiplyScalar(k);
  return holder;
}

/**
 * The store's spinning 3D preview. It has its own small renderer that only exists while the store is open,
 * draws at most 30 frames a second, stops drawing while nothing moves (and while the tab is hidden), and frees
 * its GPU memory when the store closes. The store only opens from the menu, so a match never pays for it.
 */
export function StorePreview({ look, mode, name, onMode }: { look: Look; mode: PreviewMode; name: string; onMode: (m: PreviewMode) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<{ setModel: (o: THREE.Object3D, mode: PreviewMode) => void } | null>(null);
  const [failed, setFailed] = useState(false);

  // one renderer for the life of the store
  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    el.appendChild(renderer.domElement);
    renderer.domElement.dataset.testid = 'store-preview-canvas';

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04);
    pmrem.dispose();
    scene.environment = env.texture;
    scene.environmentIntensity = 0.55;
    scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x2a2418, 0.9));
    const key = new THREE.DirectionalLight(0xfff1dc, 2.4);
    key.position.set(2.5, 4, 3);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x6fb8ff, 1.6);
    rim.position.set(-3, 2.5, -3);
    scene.add(rim);
    // a soft floor disc so the operator stands on something
    const floor = new THREE.Mesh(new THREE.CircleGeometry(0.9, 40), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.002;
    scene.add(floor);

    const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
    const turn = new THREE.Group();
    scene.add(turn);
    let curMode: PreviewMode = 'op';

    let yaw = 0.5;
    let pitch = 0;
    let auto = true;
    let dirty = true;
    let idleAt = 0;
    let last = 0;
    let raf = 0;
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      if (document.hidden) return;
      const now = t / 1000;
      if (now - last < 1 / 30) return;
      const dt = Math.min(0.1, now - last);
      last = now;
      if (!auto && idleAt && now - idleAt > 3) auto = true;
      if (auto) {
        yaw += dt * 0.6;
        dirty = true;
      }
      if (!dirty) return;
      dirty = false;
      turn.rotation.set(pitch, yaw, 0);
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(frame);

    const resize = () => {
      const w = el.clientWidth || 300;
      const h = el.clientHeight || 340;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      dirty = true;
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    // drag to turn it around (and tilt a gun to see the top)
    let drag: { x: number; y: number } | null = null;
    const down = (e: PointerEvent) => {
      drag = { x: e.clientX, y: e.clientY };
      auto = false;
      idleAt = 0;
      renderer.domElement.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      yaw += (e.clientX - drag.x) * 0.012;
      if (curMode === 'gun') pitch = Math.max(-0.7, Math.min(0.7, pitch + (e.clientY - drag.y) * 0.008));
      drag = { x: e.clientX, y: e.clientY };
      dirty = true;
    };
    const up = () => {
      drag = null;
      idleAt = performance.now() / 1000;
    };
    const c = renderer.domElement;
    c.style.touchAction = 'none';
    c.style.cursor = 'grab';
    c.addEventListener('pointerdown', down);
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);

    api.current = {
      setModel(o, m) {
        turn.clear();
        turn.add(o);
        if (m !== curMode) {
          pitch = 0;
          yaw = m === 'gun' ? 1.1 : 0.5;
        }
        curMode = m;
        floor.visible = m === 'op';
        if (m === 'op') {
          camera.position.set(0, 1.05, 4.6);
          camera.lookAt(0, 0.92, 0);
        } else {
          camera.position.set(0, 0.25, 2.6);
          camera.lookAt(0, 0, 0);
        }
        dirty = true;
      },
    };

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      api.current = null;
      env.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      c.remove();
    };
  }, []);

  // rebuild the model only when what it shows changes
  const sig = JSON.stringify([mode, look.skin, look.armor, look.helmet, look.gun, look.gunskin, look.gcamo, look.att]);
  useEffect(() => {
    if (!api.current) return;
    if (mode === 'op') {
      const root = new THREE.Group();
      const P = buildOperatorModel(root, 0x5d6743, TEAM);
      paintOperator(P, look.skin ? BY_ID[look.skin]?.colors : null, TEAM);
      if (look.armor) addVest(P, look.armor);
      if (look.helmet) addHelmet(P, look.helmet);
      // they hold the gun you're looking at, exactly as other players see it in a match
      const m = MODEL_BUILDERS[look.gun]?.();
      if (m) {
        buildAttachments(m, look.gun, look.att);
        m.group.traverse((o) => {
          const role = ((o as THREE.Mesh).material as THREE.Material | undefined)?.userData?.role;
          if (role === 'glove' || role === 'sleeve') o.visible = false;
        });
        paintWeapon(m.group, gunColors(look));
        m.group.rotation.y = Math.PI;
        m.group.scale.setScalar(1.2);
        const pistol = PISTOLS.includes(look.gun);
        m.group.position.set(0, pistol ? 0.02 : 0, pistol ? 0.12 : 0.05);
        P.gun.add(m.group);
      }
      api.current.setModel(root, 'op');
    } else {
      const g = gunModel(look, 1.25);
      if (g) {
        g.rotation.y = Math.PI / 2;
        const w = new THREE.Group();
        w.add(g);
        api.current.setModel(w, 'gun');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  const t = look.title ? TITLES[look.title] : undefined;
  const gc = look.gcamo ? MASTERY_CAMOS[look.gcamo] : null;
  return (
    <div className="store-preview" data-testid="store-preview">
      <div className="sp-stage" ref={host}>
        {failed && <div className="sp-fail">3D preview needs WebGL</div>}
      </div>
      <div className="sp-caption">
        {mode === 'op' ? (
          <>
            <div className="sp-name">
              {t && <span className={`sp-title ${t.gold ? 'gold' : ''}`} data-testid="preview-title">{t.name}</span>}
              {name}
            </div>
            <small>
              {look.skin ? BY_ID[look.skin]?.name : 'Standard issue'}
              {look.armor ? ` · ${BY_ID[look.armor]?.name}` : ''}
              {look.helmet ? ` · ${BY_ID[look.helmet]?.name}` : ''}
            </small>
          </>
        ) : (
          <>
            <div className="sp-name" data-testid="preview-gun">{WEAPONS[look.gun]?.name}</div>
            <small>{gc ? `Mastery camo` : look.gunskin ? BY_ID[look.gunskin]?.name : 'Factory finish'}</small>
          </>
        )}
      </div>
      <div className="seg sp-mode">
        <button className={mode === 'op' ? 'sel' : ''} data-testid="preview-op" onClick={() => onMode('op')}>
          OPERATOR
        </button>
        <button className={mode === 'gun' ? 'sel' : ''} data-testid="preview-gunmode" onClick={() => onMode('gun')}>
          GUN
        </button>
      </div>
      <div className="sp-hint">Drag to turn · hover an item to try it on</div>
    </div>
  );
}
