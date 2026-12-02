export class Input {
  keys = new Set<string>();
  mouseDX = 0;
  mouseDY = 0;
  firePressed = false; // edge-triggered: one click = one shot
  jumpPressed = false;
  reloadPressed = false;
  private bound: { el: EventTarget; type: string; fn: EventListener }[] = [];
  enabled = true;
  /** Mouse look is applied only when this returns true (pointer locked, or fallback). */
  lookActive: () => boolean = () => true;
  onEscape: () => void = () => {};

  constructor(private target: HTMLElement) {
    this.on(window, 'keydown', (e) => this.keyDown(e as KeyboardEvent));
    this.on(window, 'keyup', (e) => this.keys.delete((e as KeyboardEvent).code));
    this.on(window, 'blur', () => this.keys.clear());
    this.on(document, 'mousemove', (e) => {
      if (!this.enabled || !this.lookActive()) return;
      const m = e as MouseEvent;
      // Ignore absurd spikes some browsers emit on lock change
      if (Math.abs(m.movementX) > 400 || Math.abs(m.movementY) > 400) return;
      this.mouseDX += m.movementX;
      this.mouseDY += m.movementY;
    });
    this.on(document, 'mousedown', (e) => {
      if ((e as MouseEvent).button === 0 && this.enabled) this.firePressed = true;
    });
    this.on(this.target, 'contextmenu', (e) => e.preventDefault());
  }

  private on(el: EventTarget, type: string, fn: EventListener) {
    el.addEventListener(type, fn);
    this.bound.push({ el, type, fn });
  }

  private keyDown(e: KeyboardEvent) {
    if (e.code === 'Escape') {
      this.onEscape();
      return;
    }
    if (!this.enabled) return;
    if (['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight', 'KeyR'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(e.code);
    if (e.code === 'Space') this.jumpPressed = true;
    if (e.code === 'KeyR') this.reloadPressed = true;
  }

  down(code: string) {
    return this.keys.has(code);
  }

  consumeFrame() {
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.firePressed = false;
    this.jumpPressed = false;
    this.reloadPressed = false;
  }

  reset() {
    this.keys.clear();
    this.consumeFrame();
  }

  dispose() {
    for (const b of this.bound) b.el.removeEventListener(b.type, b.fn);
  }
}
