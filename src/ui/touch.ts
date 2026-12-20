/**
 * Touch-Steuerung für iPad und Handy:
 * - Joystick links: kippen (links/rechts) und Nase hoch/runter
 * - Schieberegler rechts: Gas
 * - Knöpfe oben rechts: Kamera, Flughilfe, Neustart
 */
export class TouchControls {
  readonly enabled: boolean;
  roll = 0;
  pitch = 0; // +1 = Nase hoch (Joystick nach unten ziehen, wie ein Steuerknüppel)

  private newThrottle: number | null = null;
  private pressed = new Set<string>();
  private throttleFill?: HTMLDivElement;
  private actionBtn?: HTMLButtonElement;
  /** Aktionsknopf wird gerade gehalten (Abfangen am Schirm) */
  actionHeld = false;
  /** Joystick wird berührt; stickTouch zählt jede neue Berührung */
  stickActive = false;
  stickTouch = 0;
  /** Zu Fuß: Renn-Knopf gehalten, Ducken eingeschaltet */
  runHeld = false;
  duck = false;
  private personBtns?: HTMLDivElement;
  private slider?: HTMLDivElement;

  constructor() {
    TouchControls.preventZoom();
    this.enabled =
      window.matchMedia('(pointer: coarse)').matches ||
      'ontouchstart' in window ||
      new URLSearchParams(location.search).has('touch'); // ?touch=1 zum Testen am Computer
    if (!this.enabled) return;
    document.body.classList.add('touch');

    const root = document.createElement('div');
    root.id = 'touch';
    root.innerHTML = `
      <div class="stick"><div class="knob"></div></div>
      <div class="throttle-slider"><div class="fill"></div><div class="mid"></div><span>Gas</span></div>
      <button class="action-btn" data-action="action" hidden>⬇</button>
      <div class="person-btns" hidden>
        <button class="run-btn">🏃<small>Rennen</small></button>
        <button class="duck-btn">🧎<small>Ducken</small></button>
      </div>
      <div class="buttons">
        <button data-action="release" class="extra" hidden>✂</button>
        <button data-action="drop" class="extra" hidden>💧</button>
        <button data-action="camera">📷</button>
        <button data-action="assist" class="assist on"><small>Flughilfe</small><b>AN</b></button>
        <button data-action="speed" class="speed">1×</button>
        <button data-action="pause">⏸</button>
        <button data-action="restart">↻</button>
        <button data-action="menu">✈</button>
      </div>`;
    document.body.appendChild(root);

    this.setupStick(root.querySelector('.stick')!, root.querySelector('.knob')!);
    this.setupThrottle(root.querySelector('.throttle-slider')!);
    this.throttleFill = root.querySelector('.fill')!;
    this.actionBtn = root.querySelector<HTMLButtonElement>('.action-btn')!;
    this.slider = root.querySelector<HTMLDivElement>('.throttle-slider')!;
    this.personBtns = root.querySelector<HTMLDivElement>('.person-btns')!;
    const runBtn = root.querySelector<HTMLButtonElement>('.run-btn')!;
    const duckBtn = root.querySelector<HTMLButtonElement>('.duck-btn')!;
    runBtn.addEventListener('pointerdown', () => {
      this.runHeld = true;
      runBtn.classList.add('on');
      // wer rennt, steht auf
      this.duck = false;
      duckBtn.classList.remove('on');
    });
    for (const t of ['pointerup', 'pointercancel', 'pointerleave'])
      runBtn.addEventListener(t, () => {
        this.runHeld = false;
        runBtn.classList.remove('on');
      });
    duckBtn.addEventListener('pointerdown', () => {
      this.duck = !this.duck;
      duckBtn.classList.toggle('on', this.duck);
    });
    const release = () => (this.actionHeld = false);
    this.actionBtn.addEventListener('pointerdown', () => (this.actionHeld = true));
    for (const t of ['pointerup', 'pointercancel', 'pointerleave']) this.actionBtn.addEventListener(t, release);
    root.querySelectorAll<HTMLButtonElement>('button').forEach((b) =>
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.pressed.add(b.dataset.action!);
      }),
    );
    // Verhindert Zoomen und Scrollen der Seite durch Gesten
    // (im Menü darf aber gescrollt werden)
    document.addEventListener(
      'touchmove',
      (e) => {
        if (!(e.target instanceof Element && e.target.closest('#menu'))) e.preventDefault();
      },
      { passive: false },
    );
  }

  /**
   * Safari am iPhone ignoriert "user-scalable=no": Doppeltippen und Zwei-Finger-Zoom
   * würden die Seite vergrößern. Das wird hier abgefangen.
   */
  private static preventZoom() {
    let lastTouchEnd = 0;
    document.addEventListener(
      'touchend',
      (e) => {
        const now = performance.now();
        // zweites Tippen kurz nach dem ersten = Doppeltippen -> nicht zoomen
        if (now - lastTouchEnd < 350 && e.cancelable) e.preventDefault();
        lastTouchEnd = now;
      },
      { passive: false },
    );
    document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
      document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
    }
    // Zwei Finger gleichzeitig (Pinch) außerhalb der Steuerung
    document.addEventListener(
      'touchmove',
      (e) => {
        if (e.touches.length > 1 && e.cancelable && !(e.target instanceof Element && e.target.closest('#touch'))) e.preventDefault();
      },
      { passive: false },
    );
  }

  private setupStick(stick: HTMLElement, knob: HTMLElement) {
    let active: number | null = null;
    const move = (e: PointerEvent) => {
      const r = stick.getBoundingClientRect();
      const radius = r.width / 2;
      let dx = (e.clientX - (r.left + radius)) / radius;
      let dy = (e.clientY - (r.top + radius)) / radius;
      const len = Math.hypot(dx, dy);
      if (len > 1) {
        dx /= len;
        dy /= len;
      }
      knob.style.transform = `translate(${dx * radius * 0.6}px, ${dy * radius * 0.6}px)`;
      // kleine tote Zone in der Mitte, damit kleine Wackler nichts bewirken
      const dead = (v: number) => (Math.abs(v) < 0.12 ? 0 : (v - Math.sign(v) * 0.12) / 0.88);
      this.roll = dead(dx);
      this.pitch = dead(dy);
    };
    stick.addEventListener('pointerdown', (e) => {
      active = e.pointerId;
      this.stickActive = true;
      this.stickTouch++;
      try { stick.setPointerCapture(e.pointerId); } catch { /* egal */ }
      move(e);
    });
    stick.addEventListener('pointermove', (e) => e.pointerId === active && move(e));
    const end = (e: PointerEvent) => {
      if (e.pointerId !== active) return;
      active = null;
      this.stickActive = false;
      this.roll = this.pitch = 0;
      knob.style.transform = '';
    };
    stick.addEventListener('pointerup', end);
    stick.addEventListener('pointercancel', end);
  }

  private setupThrottle(slider: HTMLElement) {
    let active: number | null = null;
    const set = (e: PointerEvent) => {
      const r = slider.getBoundingClientRect();
      this.newThrottle = Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height));
    };
    slider.addEventListener('pointerdown', (e) => {
      active = e.pointerId;
      try { slider.setPointerCapture(e.pointerId); } catch { /* egal */ }
      set(e);
    });
    slider.addEventListener('pointermove', (e) => e.pointerId === active && set(e));
    slider.addEventListener('pointerup', () => (active = null));
    slider.addEventListener('pointercancel', () => (active = null));
  }

  /** Neuer Gaswert, falls der Regler bewegt wurde (sonst null). */
  takeThrottle(): number | null {
    const t = this.newThrottle;
    this.newThrottle = null;
    return t;
  }

  /** Hubschrauber: Regler heißt "Rotor", die Mitte (schweben) ist markiert. */
  setVehicleKind(kind: 'plane' | 'heli' | 'glider' | 'person') {
    const slider = document.querySelector('.throttle-slider');
    if (!slider) return;
    slider.classList.toggle('heli', kind === 'heli');
    slider.classList.toggle('person', kind === 'person');
    slider.querySelector('span')!.textContent = kind === 'heli' ? 'Rotor' : kind === 'glider' ? 'Klappen' : kind === 'person' ? 'Tempo' : 'Gas';
  }

  /** Großer Aktionsknopf (springen, Schirm öffnen, abfangen, einsteigen); null = ausblenden */
  setAction(a: { icon: string; text: string } | null) {
    const b = this.actionBtn;
    if (!b) return;
    if (b.hidden !== (a === null)) b.hidden = a === null;
    if (a === null) {
      this.actionHeld = false;
      return;
    }
    const html = `${a.icon}<small>${a.text}</small>`;
    if (b.dataset.html !== html) {
      b.dataset.html = html;
      b.innerHTML = html;
    }
  }

  /**
   * Springer: zu Fuß Renn- und Duckknopf statt Tempo-Regler, in der Luft gar kein Regler.
   * null = normales Fluggerät (Regler wie gewohnt).
   */
  setPersonMode(mode: 'foot' | 'air' | null) {
    if (!this.slider || !this.personBtns) return;
    const showSlider = mode === null;
    if (this.slider.hidden === showSlider) this.slider.hidden = !showSlider;
    const root = this.slider.parentElement!;
    root.classList.toggle('person-air', mode === 'air');
    root.classList.toggle('person-foot', mode === 'foot');
    const showBtns = mode === 'foot';
    if (this.personBtns.hidden === showBtns) this.personBtns.hidden = !showBtns;
    if (mode === null && this.duck) {
      this.duck = false;
      this.personBtns.querySelector('.duck-btn')!.classList.remove('on');
    }
  }

  /** Zusatzknöpfe nur zeigen, wenn sie gebraucht werden */
  showExtra(action: 'release' | 'drop', on: boolean) {
    const b = document.querySelector<HTMLButtonElement>(`#touch [data-action="${action}"]`);
    if (b && b.hidden === on) b.hidden = !on;
  }

  /** Beschriftung des Zeitraffer-Knopfs */
  setSpeedLabel(text: string) {
    const b = document.querySelector<HTMLButtonElement>('#touch .speed');
    if (b) b.textContent = text;
  }

  showThrottle(value: number) {
    if (this.throttleFill) this.throttleFill.style.height = `${Math.round(value * 100)}%`;
  }

  /** Flughilfe-Knopf zeigt, ob sie an ist */
  setAssist(on: boolean) {
    const b = document.querySelector<HTMLElement>('#touch [data-action="assist"]');
    if (!b) return;
    b.classList.toggle('on', on);
    b.querySelector('b')!.textContent = on ? 'AN' : 'AUS';
  }

  wasPressed(action: 'camera' | 'assist' | 'restart' | 'menu' | 'pause' | 'speed' | 'release' | 'drop' | 'action'): boolean {
    return this.pressed.has(action);
  }

  endFrame() {
    this.pressed.clear();
  }
}
