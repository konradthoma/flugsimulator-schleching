import { fmt1 } from '../util/format';
import { compass8 } from '../util/geo';
import type { EyeState } from '../game/infiltration';
const $ = (id: string) => document.getElementById(id)!;

/** Zuletzt geschriebene Werte je Element und Eigenschaft: ins DOM wird nur bei Änderung geschrieben */
const written = new WeakMap<HTMLElement, Record<string, string>>();
function changed(el: HTMLElement, key: string, value: string): boolean {
  let last = written.get(el);
  if (!last) written.set(el, (last = {}));
  if (last[key] === value) return false;
  last[key] = value;
  return true;
}
function text(el: HTMLElement, value: string) {
  if (changed(el, 'text', value)) el.textContent = value;
}
function style(el: HTMLElement, prop: 'color' | 'width' | 'visibility' | 'transform' | 'background', value: string) {
  if (changed(el, prop, value)) el.style[prop] = value;
}


export interface HudData {
  speed: number; // m/s
  altitude: number; // m ü. NN
  aboveGround: number; // m
  heading: number; // Grad
  throttle: number; // 0..1
  stalled: boolean;
  verticalSpeed: number; // m/s
  onGround: boolean;
}

const KEYS_PLANE = `
  <kbd>W</kbd>/<kbd>S</kbd> Gas geben/wegnehmen<br />
  <kbd>↑</kbd>/<kbd>↓</kbd> Nase runter/hoch<br />
  <kbd>←</kbd>/<kbd>→</kbd> nach links/rechts kippen<br />
  <kbd>A</kbd>/<kbd>D</kbd> Seitenruder (am Boden: lenken)<br />
  <kbd>I</kbd> Höhenruder umkehren: <span class="opt-invert">aus</span><br />`;

const KEYS_GLIDER = `
  <kbd>W</kbd>/<kbd>S</kbd> Bremsklappen ein/aus<br />
  <kbd>↑</kbd>/<kbd>↓</kbd> Nase runter/hoch<br />
  <kbd>←</kbd>/<kbd>→</kbd> nach links/rechts kippen<br />
  <kbd>A</kbd>/<kbd>D</kbd> Seitenruder (Faden mittig halten!)<br />
  <kbd>R</kbd> Seil ausklinken<br />
  <kbd>I</kbd> Höhenruder umkehren: <span class="opt-invert">aus</span><br />`;

const KEYS_PERSON = `
  <kbd>E</kbd> Aktion: springen, Schirm öffnen, einsteigen<br />
  <kbd>↑</kbd>/<kbd>↓</kbd> vor/zurück (Schirm: ↓ bremsen und abfangen)<br />
  <kbd>←</kbd>/<kbd>→</kbd> drehen bzw. Kurve<br />
  <kbd>A</kbd>/<kbd>D</kbd> seitwärts gehen<br />
  <kbd>W</kbd>/<kbd>S</kbd> Tempo: schleichen · gehen · rennen<br />
  <kbd>Shift</kbd> halten: geduckt schleichen<br />
  <kbd>L</kbd> Lageplan<br />`;

const KEYS_HELI = `
  <kbd>W</kbd>/<kbd>S</kbd> steigen/sinken<br />
  <kbd>↑</kbd>/<kbd>↓</kbd> vorwärts/rückwärts<br />
  <kbd>←</kbd>/<kbd>→</kbd> nach links/rechts drehen<br />
  <kbd>A</kbd>/<kbd>D</kbd> seitwärts fliegen<br />`;

/** Die Anzeige über dem Spielbild. */
/** Licht-Auge beim Schleichen */
const EYE_TEXT: Record<EyeState, string> = { hide: 'Versteckt', dark: 'Dunkel', dim: 'Halbdunkel', lit: 'Im Licht' };

export class Hud {
  private speed = $('hud-speed');
  private alt = $('hud-alt');
  private agl = $('hud-agl');
  private heading = $('hud-heading');
  private throttle = $('hud-throttle');
  private place = $('hud-place');
  private message = $('hud-message');
  private controls = $('controls');
  private vs = $('hud-vs');
  private throttleLabel = $('hud-throttle-label');
  /** schmale Leiste fürs Handy im Hochformat */
  private fs = { speed: $('fs-speed'), agl: $('fs-agl'), vs: $('fs-vs'), hdg: $('fs-hdg'), deg: $('fs-deg') };

  show() {
    $('loading').remove();
    $('hud').hidden = false;
  }

  update(d: HudData) {
    const speed = String(Math.round(d.speed * 3.6));
    const speedColor = d.stalled ? '#ff6b5b' : '';
    const agl = String(Math.max(0, Math.round(d.aboveGround)));
    const aglColor = d.aboveGround < 100 ? '#ff6b5b' : '';
    text(this.speed, speed);
    style(this.speed, 'color', speedColor);
    text(this.alt, String(Math.round(d.altitude)));
    text(this.agl, agl);
    style(this.agl, 'color', aglColor);
    text(this.heading, `${compass8(d.heading)} ${Math.round(d.heading)}°`);
    style(this.throttle, 'width', `${Math.round(d.throttle * 100)}%`);
    const vs = Math.round(d.verticalSpeed * 10) / 10;
    text(this.vs, d.onGround ? 'am Boden' : `${vs > 0 ? '▲ ' : vs < 0 ? '▼ ' : ''}${fmt1(Math.abs(vs))} m/s`);
    const f = this.fs;
    text(f.speed, speed);
    style(f.speed, 'color', speedColor);
    text(f.agl, agl);
    style(f.agl, 'color', aglColor);
    text(f.vs, d.onGround ? '–' : `${vs > 0 ? '▲' : vs < 0 ? '▼' : ''}${fmt1(Math.abs(vs))}`);
    style(f.vs, 'color', !d.onGround && vs < -10 ? '#ff6b5b' : '');
    text(f.hdg, compass8(d.heading));
    text(f.deg, `${Math.round(d.heading)}°`);
  }

  /** Zeitraffer-Anzeige (nur sichtbar, wenn schneller als normal) */
  setTimeScale(scale: number) {
    const el = $('hud-timescale');
    el.hidden = scale === 1;
    el.querySelector('b')!.textContent = `${String(scale).replace('.', ',')}×`;
  }

  /** Steuerungshilfe und Beschriftungen passend zum Fluggerät. */
  setVehicleKind(kind: 'plane' | 'heli' | 'glider' | 'person', waterBomber = false, mission = false, laser = false) {
    this.throttleLabel.textContent = kind === 'heli' ? 'Rotor' : kind === 'glider' ? 'Klappen' : kind === 'person' ? 'Tempo' : 'Gas';
    this.controls.innerHTML = `<b>Steuerung</b> <small>(K zum Ein-/Ausblenden)</small><br />
      ${kind === 'heli' ? KEYS_HELI : kind === 'glider' ? KEYS_GLIDER : kind === 'person' ? KEYS_PERSON : KEYS_PLANE}
      ${mission && kind === 'plane' ? '<kbd>E</kbd> Aktion<br />' : ''}
      ${laser ? '<kbd>Leertaste</kbd> oder <kbd>F</kbd> halten: Laser<br />' : ''}
      ${waterBomber ? '<kbd>B</kbd> Löschwasser abwerfen<br />' : ''}
      <kbd>C</kbd> Kamera wechseln (Cockpit mit Instrumenten)<br />
      <kbd>H</kbd> Flughilfe: <span class="opt-assist">an</span><br />
      <kbd>P</kbd> Pause<br />
      <kbd>T</kbd> Zeitraffer (1× · 1,5× · 2× · 3×)<br />
      <kbd>Leertaste</kbd> Neustart${laser ? ' (erst nach dem Ende)' : ''}<br />
      <kbd>M</kbd> Menü und Hangar`;
  }

  private score = $('score');
  private scoreSub = $('score-sub');
  private warning = $('hud-warning');
  private pointer = $('coin-pointer');
  private arrow = $('coin-arrow');
  private dist = $('coin-dist');
  private popupEl = $('hud-popup');
  private popupTimer = 0;

  /** Große Anzeige oben in der Mitte (Punkte oder Zeit) und eine kleine Zeile darunter. */
  setTopInfo(big: string, small: string) {
    if (this.score.textContent !== big) this.score.textContent = big;
    if (this.scoreSub.textContent !== small) this.scoreSub.textContent = small;
  }

  /** Warnung vor einem anderen Flugzeug (null = keine Warnung). */
  setWarning(message: string | null) {
    text(this.warning, message ?? '');
    style(this.warning, 'visibility', message ? 'visible' : 'hidden');
  }

  /** Pfeil zum nächsten Ziel. relDeg: 0 = geradeaus, 90 = rechts. */
  setCoinPointer(relDeg: number | null, distance = 0, heightDiff = 0) {
    if (relDeg === null) {
      style(this.pointer, 'visibility', 'hidden');
      return;
    }
    style(this.pointer, 'visibility', '');
    // auf ein Zehntelgrad gerundet: feiner sieht man es nicht, und es wird seltener geschrieben
    style(this.arrow, 'transform', `rotate(${Math.round((relDeg - 90) * 10) / 10}deg)`);
    const updown = heightDiff > 40 ? ' ▲' : heightDiff < -40 ? ' ▼' : '';
    text(this.dist, distance > 1000 ? `${fmt1(distance / 1000)} km${updown}` : `${Math.round(distance)} m${updown}`);
  }

  /** Kurz eingeblendeter Text, z. B. "+5". */
  popup(text: string) {
    this.popupEl.textContent = text;
    this.popupEl.classList.add('show');
    window.clearTimeout(this.popupTimer);
    this.popupTimer = window.setTimeout(() => this.popupEl.classList.remove('show'), text.length > 6 ? 1200 : 350);
  }

  private stealth = $('stealth');
  private stealthBar = this.stealth.querySelector<HTMLElement>('b i')!;
  private stealthEye = this.stealth.querySelector<HTMLElement>('.eye')!;
  private stealthEyeDot = this.stealthEye.querySelector<HTMLElement>('i')!;
  private stealthEyeText = this.stealthEye.querySelector<HTMLElement>('small')!;

  /**
   * Anzeige beim Schleichen (null = ausblenden): Licht-Auge (wie gut man zu sehen ist) und
   * Verdachtsbalken (wie aufmerksam die Wachen sind). Bei Alarm zeigt der Balken, wie lange er noch dauert.
   */
  setStealth(level: number | null, alarm: boolean, eye: EyeState | null = null, alarmLeft = 1) {
    const el = this.stealth;
    if (changed(el, 'hidden', String(level === null))) el.hidden = level === null;
    if (level === null) return;
    if (changed(el, 'alarm', String(alarm))) el.classList.toggle('alarm', alarm);
    style(this.stealthBar, 'width', `${Math.round((alarm ? alarmLeft : level) * 100)}%`);
    style(this.stealthBar, 'background', alarm || level > 0.6 ? '#ff4b3a' : level > 0.25 ? '#ffd23a' : '#7ad36b');
    const e = this.stealthEye;
    if (changed(e, 'eye', String(eye))) {
      e.hidden = eye === null;
      e.className = `eye ${eye ?? ''}`;
      this.stealthEyeDot.textContent = eye === 'hide' ? '🌿' : '';
      this.stealthEyeText.textContent = eye ? EYE_TEXT[eye] : '';
    }
  }

  /** Uhrzeit, Wetter und Wind */
  setWeatherLine(text: string) {
    const el = $('hud-weather');
    if (el.textContent !== text) el.textContent = text;
  }

  setPlace(name: string) {
    text(this.place, name);
  }

  setMessage(message: string) {
    text(this.message, message);
  }

  toggleControls() {
    this.controls.classList.toggle('hidden');
  }

  setOptions(invert: boolean, assist: boolean) {
    // die Steuerungshilfe wird beim Fahrzeugwechsel neu geschrieben, daher die Elemente jedes Mal suchen
    const i = this.controls.querySelector<HTMLElement>('.opt-invert');
    const a = this.controls.querySelector<HTMLElement>('.opt-assist');
    if (i) text(i, invert ? 'an' : 'aus');
    if (a) text(a, assist ? 'an' : 'aus');
  }
}
