import type { VehicleKind } from '../vehicles/vehicle';

export interface CockpitData {
  kind: VehicleKind;
  speed: number; // m/s
  maxSpeed: number;
  stallSpeed: number;
  altitude: number; // m ü. NN
  agl: number;
  verticalSpeed: number; // m/s (beim Segler mit Aufwind)
  heading: number; // Grad
  pitch: number; // rad, + = Nase hoch
  bank: number; // rad, + = rechts
  slip: number; // -1..1
  throttle: number; // Gas, Rotor oder Bremsklappen
  turnRate: number; // Grad/s, + = rechts
  onGround: boolean;
  stalled: boolean;
  /** Löschwasser 0..1 (nur bei der Löschmission) */
  tank: number | null;
  clock: string;
  night: number;
}

const TAU = Math.PI * 2;
const CREAM = '#f3efe2';

/**
 * Cockpitansicht: unten ein Instrumentenbrett mit runden Anzeigen,
 * oben der Rahmen der Kanzel. Beim Segelflugzeug weht vorne ein Wollfaden.
 */
export class Cockpit {
  private frame: HTMLCanvasElement;
  private panel: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private yawString: HTMLDivElement;
  private kind: VehicleKind | null = null;
  private openView = false;
  private shown = false;
  get visible() {
    return this.shown;
  }
  private width = 0;
  private height = 0;
  private dpr = 1;
  /** Mittelwert des Steigens (Variometer-Integrator, 20 s) */
  private average = 0;
  private flutter = 0;
  /** Freier Platz links/rechts (Touch-Steuerung) */
  private marginLeft = 0;
  private marginRight = 0;
  private touch: boolean;
  /**
   * Vorgezeichneter Hintergrund des Bretts (Fläche, Ringe, Skalen, Beschriftung).
   * Pro Bild werden nur noch die beweglichen Teile darübergezeichnet.
   */
  private bg = document.createElement('canvas');
  private bgKey = '';
  /** true, während der Hintergrund gezeichnet wird; die Instrumente zeichnen dann nur ihre festen Teile */
  private drawingBg = false;
  /** Kompassrose als fertiges Bild (wird nur gedreht) */
  private rose = document.createElement('canvas');
  private roseKey = '';

  constructor(touch: boolean) {
    this.frame = document.createElement('canvas');
    this.frame.id = 'cockpit-frame';
    this.panel = document.createElement('canvas');
    this.panel.id = 'cockpit-panel';
    this.yawString = document.createElement('div');
    this.yawString.id = 'yaw-string';
    document.body.append(this.frame, this.panel, this.yawString);
    this.g = this.panel.getContext('2d')!;
    this.touch = touch;
    if (touch) {
      this.marginLeft = 230;
      this.marginRight = 130;
    } else {
      this.marginLeft = this.marginRight = 14;
    }
    window.addEventListener('resize', () => this.layout());
    this.setVisible(false);
  }

  /**
   * Handy im Hochformat: Joystick und Gasregler liegen unten auf dem Brett,
   * die Instrumente stehen in einer Reihe darüber.
   */
  private get portrait(): boolean {
    return this.touch && window.innerWidth <= 600 && window.innerHeight > window.innerWidth;
  }

  /** Höhe der Instrumentenreihe im Hochformat */
  private get rowHeight(): number {
    return Math.round(Math.min(118, Math.max(92, window.innerWidth * 0.25)));
  }

  /** Platz für Joystick und Gasregler unter den Instrumenten (Hochformat) */
  private get controlsHeight(): number {
    const slider = document.querySelector('.throttle-slider') as HTMLElement | null;
    const top = slider && !slider.hidden ? slider.getBoundingClientRect().top : window.innerHeight - 220;
    return Math.max(150, Math.round(window.innerHeight - top + 8));
  }

  /** Höhe des Instrumentenbretts in CSS-Pixeln (in layout() berechnet, damit nicht jedes Bild gemessen wird) */
  private ph = 0;
  get panelHeight(): number {
    if (!this.ph) this.ph = this.measurePanel();
    return this.ph;
  }

  private measurePanel(): number {
    if (this.portrait) return this.rowHeight + this.controlsHeight;
    return Math.round(Math.min(250, Math.max(140, window.innerHeight * 0.27)));
  }

  setVisible(on: boolean) {
    this.shown = on;
    this.frame.hidden = this.panel.hidden = !on;
    this.yawString.hidden = !on || this.kind !== 'glider';
    document.body.classList.toggle('cockpit', on);
    if (on) this.layout();
  }

  /** openView: Kanzel ohne Mittelstrebe und breite Holme (Jets mit Fadenkreuz) */
  setKind(kind: VehicleKind, openView = false) {
    this.kind = kind;
    this.openView = openView;
    this.yawString.hidden = !this.shown || kind !== 'glider';
    if (this.shown) this.layout();
  }

  private layout() {
    this.dpr = Math.min(window.devicePixelRatio, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.ph = this.measurePanel();
    const ph = this.ph;
    this.panel.style.height = `${ph}px`;
    this.panel.width = Math.round(this.width * this.dpr);
    this.panel.height = Math.round(ph * this.dpr);
    this.frame.width = Math.round(this.width * this.dpr);
    this.frame.height = Math.round(this.height * this.dpr);
    this.drawFrame();
  }

  /** Kanzelrahmen (ändert sich nur bei neuer Fenstergröße oder neuem Fluggerät) */
  private drawFrame() {
    const g = this.frame.getContext('2d')!;
    const W = this.width;
    const H = this.height;
    const ph = this.panelHeight;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const top = H - ph;
    g.fillStyle = '#1d2024';
    g.strokeStyle = '#1d2024';
    g.lineCap = 'round';
    if (this.kind === 'glider') {
      // Haube fast ohne Rahmen: nur dünne Kanten am Rand
      g.lineWidth = 7;
      g.beginPath();
      g.moveTo(-10, top - 40);
      g.quadraticCurveTo(W * 0.03, H * 0.15, W * 0.2, -10);
      g.moveTo(W + 10, top - 40);
      g.quadraticCurveTo(W * 0.97, H * 0.15, W * 0.8, -10);
      g.stroke();
    } else if (this.kind === 'heli') {
      // große Glaskanzel mit schrägen Streben
      g.lineWidth = 12;
      g.beginPath();
      g.moveTo(W * 0.5, top);
      g.lineTo(W * 0.5, top - 30);
      g.moveTo(-10, H * 0.12);
      g.quadraticCurveTo(W * 0.25, H * 0.02, W * 0.5, H * 0.06);
      g.quadraticCurveTo(W * 0.75, H * 0.02, W + 10, H * 0.12);
      g.stroke();
      g.lineWidth = 16;
      g.beginPath();
      g.moveTo(W * 0.04, top);
      g.lineTo(W * 0.12, -10);
      g.moveTo(W * 0.96, top);
      g.lineTo(W * 0.88, -10);
      g.stroke();
    } else if (this.portrait || this.openView) {
      // Hochformat und Jets mit Fadenkreuz: schmale Holme ganz am Rand, keine Mittelstrebe (sonst ist die Sicht halbiert)
      const roof = Math.min(40, H * 0.04);
      g.fillRect(0, 0, W, roof);
      g.beginPath();
      g.moveTo(0, roof);
      g.lineTo(W * 0.07, roof);
      g.lineTo(W * 0.015, top + 10);
      g.lineTo(0, top + 10);
      g.fill();
      g.beginPath();
      g.moveTo(W, roof);
      g.lineTo(W * 0.93, roof);
      g.lineTo(W * 0.985, top + 10);
      g.lineTo(W, top + 10);
      g.fill();
    } else {
      // Motorflugzeug: Windschutzscheibe mit Mittelstrebe und Dachholm
      g.lineWidth = 22;
      g.beginPath();
      g.moveTo(W * 0.08, top + 10);
      g.lineTo(W * 0.2, H * 0.1);
      g.moveTo(W * 0.92, top + 10);
      g.lineTo(W * 0.8, H * 0.1);
      g.stroke();
      g.lineWidth = 9;
      g.beginPath();
      g.moveTo(W * 0.5, top);
      g.lineTo(W * 0.5, H * 0.1);
      g.stroke();
      g.fillRect(0, 0, W, H * 0.1);
      g.beginPath();
      g.moveTo(0, H * 0.1);
      g.lineTo(W * 0.2, H * 0.1);
      g.lineTo(W * 0.08, top + 10);
      g.lineTo(0, top + 10);
      g.fill();
      g.beginPath();
      g.moveTo(W, H * 0.1);
      g.lineTo(W * 0.8, H * 0.1);
      g.lineTo(W * 0.92, top + 10);
      g.lineTo(W, top + 10);
      g.fill();
    }
    // Blendschutz über dem Brett
    g.fillStyle = '#25282c';
    g.beginPath();
    g.moveTo(0, top + 6);
    g.quadraticCurveTo(W / 2, top - 26, W, top + 6);
    g.lineTo(W, H);
    g.lineTo(0, H);
    g.fill();
  }

  update(d: CockpitData, dt: number) {
    if (!this.shown) return;
    if (d.kind !== this.kind) this.setKind(d.kind);
    // Variometer-Mittelwert über ca. 20 s
    const k = Math.min(1, dt / 20);
    this.average += ((d.onGround ? 0 : d.verticalSpeed) - this.average) * k;

    if (d.kind === 'glider') {
      this.flutter += dt * 25;
      const angle = d.onGround && d.speed < 5 ? 80 : d.slip * 38 + Math.sin(this.flutter) * (2 + d.speed * 0.05);
      this.yawString.style.transform = `translateX(-50%) rotate(${angle}deg)`;
    }

    const W = this.width;
    const ph = this.panelHeight;
    const dim = 1 - d.night * 0.55;
    const top = shade('#3a3e43', dim);
    const bottom = shade('#26292d', dim);

    const gauges: ((x: number, y: number, r: number) => void)[] = [];
    const vsRange = d.kind === 'glider' ? 5 : 10;
    const portrait = this.portrait;
    if (portrait) {
      // nur die wichtigsten Instrumente, dafür groß genug zum Ablesen
      gauges.push((x, y, r) => this.airspeed(x, y, r, d));
      if (d.kind === 'glider') gauges.push((x, y, r) => this.vario(x, y, r, d.verticalSpeed, vsRange, true));
      gauges.push((x, y, r) => this.attitude(x, y, r, d));
      gauges.push((x, y, r) => this.altimeter(x, y, r, d.altitude));
      if (d.kind !== 'glider') gauges.push((x, y, r) => this.vario(x, y, r, d.verticalSpeed, vsRange, false));
      if (d.tank !== null) gauges.push((x, y, r) => this.tankGauge(x, y, r, d.tank!));
    } else {
      gauges.push((x, y, r) => this.airspeed(x, y, r, d));
      if (d.kind === 'glider') gauges.push((x, y, r) => this.vario(x, y, r, d.verticalSpeed, vsRange, true));
      gauges.push((x, y, r) => this.attitude(x, y, r, d));
      gauges.push((x, y, r) => this.altimeter(x, y, r, d.altitude));
      if (d.kind !== 'glider') gauges.push((x, y, r) => this.vario(x, y, r, d.verticalSpeed, vsRange, false));
      gauges.push((x, y, r) => this.compass(x, y, r, d.heading));
      gauges.push((x, y, r) => this.turnSlip(x, y, r, d));
      if (d.tank !== null) gauges.push((x, y, r) => this.tankGauge(x, y, r, d.tank!));
      else if (d.kind === 'glider') gauges.push((x, y, r) => this.lever(x, y, r, d.throttle, 'Bremsklappen'));
      else gauges.push((x, y, r) => this.engine(x, y, r, d));
    }

    // Lage der Instrumente
    let r: number;
    const at: [number, number][] = [];
    if (portrait) {
      const rh = this.rowHeight;
      const spacing = (W - 12) / gauges.length;
      r = Math.min(rh * 0.42, spacing * 0.45);
      gauges.forEach((_, i) => at.push([6 + spacing * (i + 0.5), rh * 0.52]));
    } else {
      const left = this.marginLeft;
      const avail = W - left - this.marginRight;
      const n = gauges.length;
      r = Math.max(26, Math.min(ph * 0.4, (avail / n) * 0.45));
      const spacing = avail / n;
      gauges.forEach((_, i) => at.push([left + spacing * (i + 0.5), ph * 0.5 + 4]));
    }

    // Hintergrund nur neu zeichnen, wenn sich etwas daran ändert
    const key = [this.panel.width, this.panel.height, this.dpr, d.kind, portrait, d.tank !== null, d.maxSpeed, d.stallSpeed, top, bottom].join('|');
    if (key !== this.bgKey) {
      this.bgKey = key;
      this.bg.width = this.panel.width;
      this.bg.height = this.panel.height;
      const panelCtx = this.g;
      this.g = this.bg.getContext('2d')!;
      this.drawingBg = true;
      this.g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const grad = this.g.createLinearGradient(0, 0, 0, ph);
      grad.addColorStop(0, top);
      grad.addColorStop(1, bottom);
      this.g.fillStyle = grad;
      this.g.fillRect(0, 0, W, ph);
      gauges.forEach((draw, i) => draw(at[i][0], at[i][1], r));
      this.drawingBg = false;
      this.g = panelCtx;
    }

    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.bg, 0, 0);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    gauges.forEach((draw, i) => draw(at[i][0], at[i][1], r));

    if (portrait) {
      // Höhe über Grund und Uhr klein zwischen Joystick und Gasregler
      const rh = this.rowHeight;
      g.textAlign = 'center';
      g.fillStyle = d.agl < 100 && !d.onGround ? '#ff6b5b' : 'rgba(243,239,226,.9)';
      g.font = '700 15px system-ui, sans-serif';
      g.fillText(`${Math.max(0, Math.round(d.agl))} m über Grund`, W / 2, rh + 22);
      g.fillStyle = 'rgba(243,239,226,.7)';
      g.font = '600 12px system-ui, sans-serif';
      g.fillText(`🕐 ${d.clock}`, W / 2, rh + 42);
      return;
    }
    // Uhr oben links auf dem Brett
    g.fillStyle = 'rgba(243,239,226,.8)';
    g.font = `600 ${Math.round(Math.max(11, r * 0.22))}px system-ui, sans-serif`;
    g.textAlign = 'left';
    g.fillText(`🕐 ${d.clock}`, this.marginLeft + 8, 16);
  }

  // ---------- einzelne Instrumente ----------

  private bezel(x: number, y: number, r: number, label: string) {
    const g = this.g;
    g.fillStyle = '#0d0f11';
    g.beginPath();
    g.arc(x, y, r * 1.08, 0, TAU);
    g.fill();
    g.fillStyle = '#16191c';
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
    if (label) {
      g.fillStyle = 'rgba(243,239,226,.75)';
      g.font = `600 ${Math.round(r * 0.15)}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.fillText(label, x, y + r * 0.62);
    }
  }

  private needle(x: number, y: number, r: number, angle: number, length = 0.82, width = 0.06, color = CREAM) {
    const g = this.g;
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(-r * width, 0);
    g.lineTo(0, -r * length);
    g.lineTo(r * width, 0);
    g.lineTo(0, r * 0.15);
    g.fill();
    g.restore();
    g.fillStyle = '#444';
    g.beginPath();
    g.arc(x, y, r * 0.08, 0, TAU);
    g.fill();
  }

  private ticks(x: number, y: number, r: number, from: number, to: number, count: number, major: number, labels?: (i: number) => string) {
    const g = this.g;
    g.strokeStyle = CREAM;
    g.fillStyle = CREAM;
    g.font = `600 ${Math.round(r * 0.17)}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let i = 0; i <= count; i++) {
      const a = from + ((to - from) * i) / count;
      const big = i % major === 0;
      g.lineWidth = big ? 2 : 1;
      const r1 = r * (big ? 0.78 : 0.86);
      g.beginPath();
      g.moveTo(x + Math.sin(a) * r1, y - Math.cos(a) * r1);
      g.lineTo(x + Math.sin(a) * r * 0.95, y - Math.cos(a) * r * 0.95);
      g.stroke();
      if (big && labels) {
        const text = labels(i);
        if (text) g.fillText(text, x + Math.sin(a) * r * 0.62, y - Math.cos(a) * r * 0.62);
      }
    }
    g.textBaseline = 'alphabetic';
  }

  private arc(x: number, y: number, r: number, a0: number, a1: number, color: string, width: number) {
    const g = this.g;
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    g.arc(x, y, r, a0 - Math.PI / 2, a1 - Math.PI / 2);
    g.stroke();
  }

  /** Fahrtmesser (km/h) mit grünem, gelbem Bereich und rotem Strich */
  private airspeed(x: number, y: number, r: number, d: CockpitData) {
    const max = Math.ceil((d.maxSpeed * 3.6 * 1.15) / 50) * 50;
    const a0 = -Math.PI * 0.8;
    const a1 = Math.PI * 0.8;
    const ang = (kmh: number) => a0 + (a1 - a0) * Math.min(1, Math.max(0, kmh / max));
    if (!this.drawingBg) {
      this.needle(x, y, r, ang(d.speed * 3.6));
      if (d.stalled) this.warnLamp(x, y + r * 0.3, r, 'ABRISS');
      return;
    }
    this.bezel(x, y, r, 'km/h');
    const stall = d.stallSpeed * 3.6;
    const vmax = d.maxSpeed * 3.6;
    this.arc(x, y, r * 0.9, ang(stall * 0.9), ang(vmax * 0.72), '#2fbf4a', r * 0.07);
    this.arc(x, y, r * 0.9, ang(vmax * 0.72), ang(vmax), '#f2c12e', r * 0.07);
    this.arc(x, y, r * 0.9, ang(vmax) - 0.02, ang(vmax) + 0.02, '#e0362b', r * 0.14);
    const step = max > 600 ? 100 : 50;
    this.ticks(x, y, r, a0, a1, max / (step / 5), 5, (i) => String((i * step) / 5));
  }

  /** Variometer bzw. Steigmesser (m/s); beim Segler mit Mittelwert */
  private vario(x: number, y: number, r: number, vs: number, range: number, glider: boolean) {
    const zero = -Math.PI / 2;
    const span = Math.PI * 0.72;
    const ang = (v: number) => zero + (Math.max(-range, Math.min(range, v)) / range) * span;
    if (this.drawingBg) {
      this.bezel(x, y, r, '');
      if (glider) {
        this.arc(x, y, r * 0.9, zero, ang(range), '#2fbf4a', r * 0.05);
        this.arc(x, y, r * 0.9, ang(-range), zero, '#e0362b', r * 0.05);
      }
      this.ticks(x, y, r, ang(-range), ang(range), range * 2, glider ? 1 : 2, (i) => String(Math.abs(i - range)));
      return;
    }
    if (glider) {
      // kleiner Mittelwertanzeiger
      this.needle(x, y, r, ang(this.average), 0.6, 0.09, '#ff9b2f');
      const g = this.g;
      g.fillStyle = CREAM;
      g.font = `700 ${Math.round(r * 0.16)}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.fillText(`Ø${this.average >= 0 ? '+' : ''}${this.average.toFixed(1).replace('.', ',')}`, x + r * 0.5, y + r * 0.08);
    }
    const g2 = this.g;
    g2.fillStyle = 'rgba(243,239,226,.75)';
    g2.font = `600 ${Math.round(r * 0.14)}px system-ui, sans-serif`;
    g2.textAlign = 'center';
    g2.fillText(glider ? 'Vario' : 'Steigen', x + r * 0.5, y - r * 0.12);
    g2.fillText('m/s', x + r * 0.5, y + r * 0.3);
    this.needle(x, y, r, ang(vs));
  }

  /** Künstlicher Horizont */
  private attitude(x: number, y: number, r: number, d: CockpitData) {
    const g = this.g;
    if (this.drawingBg) return this.bezel(x, y, r, '');
    g.save();
    g.beginPath();
    g.arc(x, y, r * 0.95, 0, TAU);
    g.clip();
    g.translate(x, y);
    g.rotate(-d.bank);
    const pxPerRad = r * 2.2;
    const off = Math.max(-r * 1.5, Math.min(r * 1.5, d.pitch * pxPerRad));
    g.fillStyle = '#2f7fd0';
    g.fillRect(-r * 2, -r * 3 + off, r * 4, r * 3);
    g.fillStyle = '#8a5a2b';
    g.fillRect(-r * 2, off, r * 4, r * 3);
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(-r * 2, off);
    g.lineTo(r * 2, off);
    g.stroke();
    g.lineWidth = 1.2;
    g.font = `600 ${Math.round(r * 0.12)}px system-ui, sans-serif`;
    g.fillStyle = '#fff';
    g.textAlign = 'left';
    for (const deg of [-20, -10, 10, 20]) {
      const yy = off - (deg * Math.PI) / 180 * pxPerRad;
      const w = r * (Math.abs(deg) === 10 ? 0.25 : 0.4);
      g.beginPath();
      g.moveTo(-w, yy);
      g.lineTo(w, yy);
      g.stroke();
      g.fillText(String(Math.abs(deg)), w + 3, yy + 4);
    }
    g.restore();
    // Querneigungsskala oben
    g.strokeStyle = CREAM;
    g.lineWidth = 1.5;
    for (const deg of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
      const a = (deg * Math.PI) / 180;
      const r1 = r * (deg % 30 === 0 ? 0.78 : 0.85);
      g.beginPath();
      g.moveTo(x + Math.sin(a) * r1, y - Math.cos(a) * r1);
      g.lineTo(x + Math.sin(a) * r * 0.93, y - Math.cos(a) * r * 0.93);
      g.stroke();
    }
    // Zeiger der Querneigung
    g.save();
    g.translate(x, y);
    g.rotate(-d.bank);
    g.fillStyle = '#ffd23a';
    g.beginPath();
    g.moveTo(0, -r * 0.76);
    g.lineTo(-r * 0.06, -r * 0.64);
    g.lineTo(r * 0.06, -r * 0.64);
    g.fill();
    g.restore();
    // festes Flugzeugsymbol
    g.strokeStyle = '#ffb020';
    g.lineWidth = Math.max(2.5, r * 0.06);
    g.beginPath();
    g.moveTo(x - r * 0.5, y);
    g.lineTo(x - r * 0.15, y);
    g.lineTo(x, y + r * 0.1);
    g.lineTo(x + r * 0.15, y);
    g.lineTo(x + r * 0.5, y);
    g.stroke();
    g.fillStyle = '#ffb020';
    g.beginPath();
    g.arc(x, y, r * 0.04, 0, TAU);
    g.fill();
  }

  /** Höhenmesser: großer Zeiger 100er, kleiner 1000er, dazu Ziffern */
  private altimeter(x: number, y: number, r: number, alt: number) {
    const g = this.g;
    if (this.drawingBg) {
      this.bezel(x, y, r, 'Höhe m');
      this.ticks(x, y, r, 0, TAU, 50, 5, (i) => (i < 50 ? String(i / 5) : ''));
      return;
    }
    g.fillStyle = '#000';
    g.fillRect(x - r * 0.36, y + r * 0.18, r * 0.72, r * 0.26);
    g.fillStyle = CREAM;
    g.font = `700 ${Math.round(r * 0.2)}px ui-monospace, monospace`;
    g.textAlign = 'center';
    g.fillText(String(Math.round(alt)).padStart(4, ' '), x, y + r * 0.38);
    this.needle(x, y, r, ((alt % 10000) / 10000) * TAU, 0.5, 0.1);
    this.needle(x, y, r, ((alt % 1000) / 1000) * TAU, 0.85, 0.05);
  }

  /** Kompass: drehende Rose, oben die Markierung */
  private compass(x: number, y: number, r: number, heading: number) {
    const g = this.g;
    if (this.drawingBg) return this.bezel(x, y, r, '');
    // Rose einmal als Bild zeichnen, danach nur noch drehen
    const size = Math.ceil(r * 2 * this.dpr) + 4;
    const roseKey = `${r}|${this.dpr}`;
    if (roseKey !== this.roseKey) {
      this.roseKey = roseKey;
      this.rose.width = this.rose.height = size;
      this.drawRose(this.rose.getContext('2d')!, size / 2, r);
    }
    g.save();
    g.translate(x, y);
    g.rotate((-heading * Math.PI) / 180);
    g.drawImage(this.rose, -size / 2 / this.dpr, -size / 2 / this.dpr, size / this.dpr, size / this.dpr);
    g.restore();
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#ffb020';
    g.beginPath();
    g.moveTo(x, y - r * 0.98);
    g.lineTo(x - r * 0.08, y - r * 0.8);
    g.lineTo(x + r * 0.08, y - r * 0.8);
    g.fill();
    // kleines Flugzeug in der Mitte
    g.strokeStyle = '#ffb020';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x, y - r * 0.25);
    g.lineTo(x, y + r * 0.2);
    g.moveTo(x - r * 0.2, y - r * 0.05);
    g.lineTo(x + r * 0.2, y - r * 0.05);
    g.moveTo(x - r * 0.08, y + r * 0.18);
    g.lineTo(x + r * 0.08, y + r * 0.18);
    g.stroke();
  }

  /** Striche und Beschriftung der Kompassrose (Norden oben) in ein eigenes Bild */
  private drawRose(g: CanvasRenderingContext2D, c: number, r: number) {
    g.setTransform(this.dpr, 0, 0, this.dpr, c, c);
    g.strokeStyle = CREAM;
    g.fillStyle = CREAM;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const names: Record<number, string> = { 0: 'N', 90: 'O', 180: 'S', 270: 'W', 30: '3', 60: '6', 120: '12', 150: '15', 210: '21', 240: '24', 300: '30', 330: '33' };
    for (let deg = 0; deg < 360; deg += 5) {
      const a = (deg * Math.PI) / 180;
      const big = deg % 30 === 0;
      g.lineWidth = big ? 2 : 1;
      g.beginPath();
      g.moveTo(Math.sin(a) * r * (big ? 0.78 : 0.86), -Math.cos(a) * r * (big ? 0.78 : 0.86));
      g.lineTo(Math.sin(a) * r * 0.95, -Math.cos(a) * r * 0.95);
      g.stroke();
      if (names[deg]) {
        g.save();
        g.translate(Math.sin(a) * r * 0.6, -Math.cos(a) * r * 0.6);
        g.rotate(a);
        g.fillStyle = deg === 0 ? '#ff6a4a' : CREAM;
        g.font = `700 ${Math.round(r * (deg % 90 === 0 ? 0.22 : 0.15))}px system-ui, sans-serif`;
        g.fillText(names[deg], 0, 0);
        g.restore();
      }
    }
  }

  /** Wendezeiger mit Libelle (Kugel): Kugel in der Mitte = sauber geflogen */
  private turnSlip(x: number, y: number, r: number, d: CockpitData) {
    const g = this.g;
    if (this.drawingBg) {
      this.bezel(x, y, r, 'Kurve');
      // Markierungen für Standardkurve (3°/s)
      g.strokeStyle = CREAM;
      g.lineWidth = 2;
      for (const s of [-1, 1]) {
        const a = s * 0.35;
        g.beginPath();
        g.moveTo(x + Math.cos(a) * r * 0.62 * s, y + Math.sin(a) * r * 0.62 * s - r * 0.05);
        g.lineTo(x + Math.cos(a) * r * 0.85 * s, y + Math.sin(a) * r * 0.85 * s - r * 0.05);
        g.stroke();
      }
      return;
    }
    g.save();
    g.translate(x, y - r * 0.05);
    g.rotate(Math.max(-0.6, Math.min(0.6, (d.turnRate / 3) * 0.35)));
    g.strokeStyle = '#ffffff';
    g.lineWidth = Math.max(2.5, r * 0.07);
    g.beginPath();
    g.moveTo(-r * 0.62, 0);
    g.lineTo(r * 0.62, 0);
    g.moveTo(0, -r * 0.16);
    g.lineTo(0, r * 0.05);
    g.stroke();
    g.restore();
    // Libelle
    const ty = y + r * 0.35;
    g.strokeStyle = '#999';
    g.lineWidth = r * 0.2;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x - r * 0.45, ty - r * 0.04);
    g.quadraticCurveTo(x, ty + r * 0.08, x + r * 0.45, ty - r * 0.04);
    g.stroke();
    g.strokeStyle = '#000';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(x - r * 0.1, ty - r * 0.1);
    g.lineTo(x - r * 0.1, ty + r * 0.12);
    g.moveTo(x + r * 0.1, ty - r * 0.1);
    g.lineTo(x + r * 0.1, ty + r * 0.12);
    g.stroke();
    const bx = Math.max(-1, Math.min(1, -d.slip)) * r * 0.36;
    g.fillStyle = '#111';
    g.beginPath();
    g.arc(x + bx, ty + r * 0.02 + Math.abs(bx) * -0.1, r * 0.085, 0, TAU);
    g.fill();
    g.lineCap = 'butt';
  }

  /** Drehzahlmesser bzw. Rotorleistung */
  private engine(x: number, y: number, r: number, d: CockpitData) {
    const heli = d.kind === 'heli';
    const a0 = -Math.PI * 0.75;
    const a1 = Math.PI * 0.75;
    if (this.drawingBg) {
      this.bezel(x, y, r, heli ? 'Rotor %' : 'U/min ×100');
      if (heli) this.ticks(x, y, r, a0, a1, 10, 2, (i) => String(i * 10));
      else {
        this.arc(x, y, r * 0.9, a0 + (a1 - a0) * (2100 / 3000), a0 + (a1 - a0) * (2700 / 3000), '#2fbf4a', r * 0.06);
        this.arc(x, y, r * 0.9, a0 + (a1 - a0) * 0.9 - 0.02, a0 + (a1 - a0) * 0.9 + 0.02, '#e0362b', r * 0.12);
        this.ticks(x, y, r, a0, a1, 30, 5, (i) => String(i));
      }
      return;
    }
    if (heli) this.needle(x, y, r, a0 + (a1 - a0) * d.throttle);
    else {
      const rpm = 700 + d.throttle * 1900 + d.speed * 4;
      this.needle(x, y, r, a0 + (a1 - a0) * Math.min(1, rpm / 3000));
    }
  }

  /** Stellung der Bremsklappen als Hebel */
  private lever(x: number, y: number, r: number, value: number, label: string) {
    if (this.drawingBg) return;
    const g = this.g;
    g.fillStyle = '#16191c';
    g.fillRect(x - r * 0.3, y - r * 0.9, r * 0.6, r * 1.7);
    g.fillStyle = '#0b0c0e';
    g.fillRect(x - r * 0.06, y - r * 0.8, r * 0.12, r * 1.4);
    g.fillStyle = '#2f8fe0';
    const yy = y - r * 0.8 + r * 1.4 * value;
    g.fillRect(x - r * 0.28, yy - r * 0.1, r * 0.56, r * 0.2);
    g.fillStyle = CREAM;
    g.font = `600 ${Math.round(r * 0.15)}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.fillText(label, x, y + r * 1.02);
    g.fillText(value > 0.85 ? 'Radbremse' : value > 0.02 ? `${Math.round(value * 100)} %` : 'zu', x, y - r * 0.95);
  }

  /** Löschwassertank */
  private tankGauge(x: number, y: number, r: number, tank: number) {
    const g = this.g;
    if (this.drawingBg) return this.bezel(x, y, r, 'Wasser');
    const a0 = -Math.PI * 0.7;
    const a1 = Math.PI * 0.7;
    this.arc(x, y, r * 0.9, a0, a0 + (a1 - a0) * tank, '#3fa9ff', r * 0.12);
    this.ticks(x, y, r, a0, a1, 4, 1, (i) => ['0', '¼', '½', '¾', 'voll'][i]);
    this.needle(x, y, r, a0 + (a1 - a0) * tank);
    void g;
  }

  private warnLamp(x: number, y: number, r: number, text: string) {
    const g = this.g;
    g.fillStyle = '#e0362b';
    g.font = `800 ${Math.round(r * 0.16)}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.fillText(text, x, y);
  }
}

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * f);
  const gg = Math.round(((n >> 8) & 255) * f);
  const b = Math.round((n & 255) * f);
  return `rgb(${r},${gg},${b})`;
}
