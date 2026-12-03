export class Input {
  keys = new Set<string>();
  pressed = new Set<string>(); // edge-triggered this frame
  mouseDX = 0;
  mouseDY = 0;
  firePressed = false; // edge: one click = one shot for semi-autos
  fireHeld = false; // held: for full-auto weapons
  aimHeld = false;
  wheel = 0;
  jumpPressed = false;
  reloadPressed = false;
  private bound: { el: EventTarget; type: string; fn: EventListener; opts?: AddEventListenerOptions }[] = [];
  enabled = true;
  /** Ctrl is only safe to use (crouch) while the keyboard is locked in fullscreen, otherwise Ctrl+W closes the tab. */
  ctrlCrouch = false;
  lookActive: () => boolean = () => true;
  onEscape: () => void = () => {};

  constructor(private target: HTMLElement) {
    this.on(window, 'keydown', (e) => this.keyDown(e as KeyboardEvent));
    this.on(window, 'keyup', (e) => this.keys.delete((e as KeyboardEvent).code));
    this.on(window, 'blur', () => {
      this.keys.clear();
      this.fireHeld = false;
      this.aimHeld = false;
    });
    this.on(document, 'mousemove', (e) => {
      if (!this.enabled || !this.lookActive()) return;
      const m = e as MouseEvent;
      if (Math.abs(m.movementX) > 400 || Math.abs(m.movementY) > 400) return;
      this.mouseDX += m.movementX;
      this.mouseDY += m.movementY;
    });
    this.on(document, 'mousedown', (e) => {
      const m = e as MouseEvent;
      if (!this.enabled) return;
      if (m.button === 0) {
        this.firePressed = true;
        this.fireHeld = true;
      }
      if (m.button === 2) this.aimHeld = true;
    });
    this.on(document, 'mouseup', (e) => {
      const m = e as MouseEvent;
      if (m.button === 0) this.fireHeld = false;
      if (m.button === 2) this.aimHeld = false;
    });
    this.on(
      document,
      'wheel',
      (e) => {
        if (!this.enabled) return;
        this.wheel += Math.sign((e as WheelEvent).deltaY);
      },
      { passive: true },
    );
    this.on(document, 'contextmenu', (e) => e.preventDefault());
    void this.target;
  }

  private on(el: EventTarget, type: string, fn: EventListener, opts?: AddEventListenerOptions) {
    el.addEventListener(type, fn, opts);
    this.bound.push({ el, type, fn, opts });
  }

  private keyDown(e: KeyboardEvent) {
    // never swallow typing in text fields (room code, callsign)
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (e.code === 'Escape') {
      this.onEscape();
      return;
    }
    if (!this.enabled) return;
    const game = ['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight', 'KeyR', 'KeyC', 'KeyG', 'KeyQ', 'Digit1', 'Digit2', 'ControlLeft', 'ControlRight', 'Tab'];
    if (game.includes(e.code) || e.ctrlKey) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(e.code);
    this.pressed.add(e.code);
    if (e.code === 'Space') this.jumpPressed = true;
    if (e.code === 'KeyR') this.reloadPressed = true;
  }

  down(code: string) {
    return this.keys.has(code);
  }

  get crouchHeld() {
    return this.keys.has('KeyC') || (this.ctrlCrouch && (this.keys.has('ControlLeft') || this.keys.has('ControlRight')));
  }

  consumeFrame() {
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.firePressed = false;
    this.jumpPressed = false;
    this.reloadPressed = false;
    this.wheel = 0;
    this.pressed.clear();
  }

  reset() {
    this.keys.clear();
    this.fireHeld = false;
    this.aimHeld = false;
    this.consumeFrame();
  }

  dispose() {
    for (const b of this.bound) b.el.removeEventListener(b.type, b.fn, b.opts);
  }
}
