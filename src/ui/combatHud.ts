import * as THREE from 'three';
import { Laser, LASER_RANGE, LaserTarget } from '../game/laser';
import { fmt1 } from '../util/format';
import type { VehiclePhysics } from '../vehicles/vehicle';
import { EdgeArrows, EdgeItem } from './edgeArrows';

/** Umfang des Hitzerings (r = 34 im SVG) */
const RING = 2 * Math.PI * 34;

interface Frame {
  el: HTMLDivElement;
  label: HTMLElement;
  bar: HTMLElement;
  key: string;
}

/**
 * Anzeigen für den Luftkampf: Fadenkreuz mit Hitzering in Flugrichtung,
 * Rahmen um die Ziele und Pfeile am Bildrand zu Zielen außerhalb des Bildes.
 */
export class CombatHud {
  private root: HTMLDivElement;
  private cross: HTMLDivElement;
  private ring: SVGCircleElement;
  private shieldEl: HTMLDivElement;
  private shieldKey = '';
  private flashEl: HTMLDivElement;
  private frames: Frame[] = [];
  private arrows = new EdgeArrows();
  private items: EdgeItem[] = [];
  private v = new THREE.Vector3();
  private crossKey = '';
  private shown = true;

  constructor() {
    this.root = document.createElement('div');
    this.root.id = 'combat';
    this.root.innerHTML = `<div class="cross">
      <svg viewBox="-50 -50 100 100">
        <circle class="track" r="34" /><circle class="heat" r="34" transform="rotate(-90)" stroke-dasharray="${RING}" stroke-dashoffset="${RING}" />
        <path d="M-22 0H-9M9 0H22M0 -22V-9M0 9V22" /><circle class="dot" r="2" />
      </svg><div class="shield"></div><small>ÜBERHITZT</small></div><div class="flash"></div>`;
    // unter den übrigen Anzeigen
    document.getElementById('hud')!.prepend(this.root);
    this.cross = this.root.querySelector('.cross')!;
    this.shieldEl = this.root.querySelector('.shield')!;
    this.flashEl = this.root.querySelector('.flash')!;
    this.ring = this.root.querySelector('.heat')!;
    this.hide();
  }

  hide() {
    if (!this.shown) return;
    this.shown = false;
    this.root.hidden = true;
    document.body.classList.remove('combat');
    this.arrows.update(null, null!, null!);
  }

  /** Grünes Aufleuchten nach einem Treffer (0 = sofort aus) */
  flash(strength: number) {
    this.flashEl.classList.remove('on');
    if (strength <= 0) return;
    void this.flashEl.offsetWidth; // Animation neu starten
    this.flashEl.classList.add('on');
  }

  /** Schildanzeige unter dem Fadenkreuz: ein Balken je Treffer */
  private setShield(shield: { left: number; max: number } | null) {
    const key = shield ? `${shield.left}/${shield.max}` : '';
    if (key === this.shieldKey) return;
    this.shieldKey = key;
    this.shieldEl.innerHTML = shield ? Array.from({ length: shield.max }, (_, i) => `<i${i < shield.left ? ' class="on"' : ''}></i>`).join('') : '';
    this.cross.classList.toggle('shielded', !!shield);
    this.shieldEl.classList.toggle('empty', shield?.left === 0);
  }

  /** Weltpunkt this.v → Bildschirm (Pixel) in this.v; false = hinter der Kamera */
  private project(camera: THREE.PerspectiveCamera): boolean {
    const v = this.v.applyMatrix4(camera.matrixWorldInverse);
    if (v.z > -1) return false;
    v.applyMatrix4(camera.projectionMatrix);
    v.set(((v.x + 1) / 2) * window.innerWidth, ((1 - v.y) / 2) * window.innerHeight, 0);
    return true;
  }

  /** Jedes Bild, nachdem die Kamera steht */
  update(camera: THREE.PerspectiveCamera, vehicle: VehiclePhysics, laser: Laser, targets: readonly LaserTarget[], shield: { left: number; max: number } | null = null) {
    this.setShield(shield);
    if (!this.shown) {
      this.shown = true;
      this.root.hidden = false;
      document.body.classList.add('combat');
    }
    camera.updateMatrixWorld();
    const player = vehicle.position;

    // Fadenkreuz: Punkt weit voraus in Flugrichtung
    vehicle.getForward(this.v).multiplyScalar(LASER_RANGE).add(player);
    const ok = this.project(camera);
    if (this.cross.hidden === ok) this.cross.hidden = !ok;
    if (ok) this.cross.style.transform = `translate(${this.v.x.toFixed(1)}px, ${this.v.y.toFixed(1)}px)`;
    const heat = Math.round(laser.heat * 60) / 60;
    const key = `${heat}|${laser.overheated}|${laser.locked !== null}|${laser.firing}`;
    if (key !== this.crossKey) {
      this.crossKey = key;
      this.ring.style.strokeDashoffset = String(RING * (1 - heat));
      this.cross.classList.toggle('hot', laser.overheated);
      this.cross.classList.toggle('warm', heat > 0.6);
      this.cross.classList.toggle('locked', laser.locked !== null);
    }

    // Rahmen um die Ziele: Größe in Pixeln aus Abstand und Bildwinkel
    const scale = (camera.projectionMatrix.elements[5] * window.innerHeight) / 2;
    this.items.length = 0;
    let nearest: LaserTarget | undefined;
    for (const t of targets) if (!nearest || t.position.distanceToSquared(player) < nearest.position.distanceToSquared(player)) nearest = t;
    for (let i = 0; i < Math.max(targets.length, this.frames.length); i++) {
      const t = targets[i];
      let f = this.frames[i];
      if (!t) {
        if (!f.el.hidden) f.el.hidden = true;
        continue;
      }
      if (!f) {
        const el = document.createElement('div');
        el.className = 'aim';
        el.innerHTML = '<i></i><span></span><b><u></u></b>';
        this.root.append(el);
        f = this.frames[i] = { el, label: el.querySelector('span')!, bar: el.querySelector('u')!, key: '' };
      }
      const p = t.position;
      this.items.push({ x: p.x, y: p.y, z: p.z, kind: t.rank === 0 ? 'aim-arrow urgent' : 'aim-arrow', text: t.mark ?? '◎', rank: t.rank ?? 1 });
      const d = p.distanceTo(player);
      const depth = this.v.copy(p).distanceTo(camera.position);
      const visible = this.project(camera);
      if (f.el.hidden === visible) f.el.hidden = !visible;
      if (!visible) continue;
      f.el.style.transform = `translate(${this.v.x.toFixed(1)}px, ${this.v.y.toFixed(1)}px)`;
      const near = d < LASER_RANGE;
      // Entfernung nur in Reichweite und am nächsten Ziel, damit sich die Texte nicht überdecken
      const size = Math.round(THREE.MathUtils.clamp(((t.radius * 2.6) / depth) * scale, near ? 30 : d < 4000 ? 20 : 12, 220));
      const mark = t.mark && t.mark !== '◎' ? `${t.mark} ` : '';
      const label = !near && t !== nearest ? '' : d < 1000 ? `${Math.round(d / 10) * 10} m` : `${fmt1(d / 1000)} km`;
      const hp = Math.round((t.hp / t.maxHp) * 40);
      const k = `${size}|${mark}${label}|${hp}|${near}|${t === laser.locked}`;
      if (k === f.key) continue;
      f.key = k;
      f.el.className = `aim${near ? ' near' : ''}${t === laser.locked ? ' locked' : ''}${hp < 40 ? ' hurt' : ''}`;
      f.el.style.setProperty('--s', `${size}px`);
      f.label.textContent = mark + label;
      f.bar.style.width = `${hp * 2.5}%`;
    }
    this.arrows.update(this.items, camera, player, Infinity, true);
  }
}
