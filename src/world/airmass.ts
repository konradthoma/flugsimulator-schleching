import * as THREE from 'three';
import { LAND, Terrain } from './terrain';
import { seededRandom } from '../util/noise';
import { solarHeating, WeatherInfo } from './weather';

interface Thermal {
  /** Ablösepunkt am Boden (wandert mit dem Wind) */
  x: number;
  z: number;
  groundY: number;
  /** Kernradius (m) */
  radius: number;
  /** Steigen im Kern bei voller Stärke (m/s) */
  strength: number;
  age: number;
  life: number;
  cloud: THREE.Group;
}

const MAX_THERMALS = 42;
/** Thermik gibt es in diesem Umkreis um das Fluggerät */
const RANGE = 11000;

/**
 * Die Luft bewegt sich: Grundwind, Thermik (warme Luftblasen über sonnigen Hängen,
 * Feldern und Dörfern, gekrönt von Quellwolken) und Hangaufwind, wo der Wind gegen
 * die Berge bläst. Auf der Leeseite sinkt die Luft.
 */
export class AirMass {
  readonly group = new THREE.Group();
  /** Grundwind (m/s, waagerecht) */
  readonly wind = new THREE.Vector3();
  /** Wolkenbasis der Quellwolken (m ü. NN) */
  cloudBase = 2200;
  /** Wie stark die Thermik gerade ist (0..1, aus Wetter und Sonnenstand) */
  thermalFactor = 0;
  /** Zusätzlicher Aufwind, z. B. über dem Vulkan */
  extraLift: ((x: number, y: number, z: number) => number) | null = null;

  private thermals: Thermal[] = [];
  private rand = seededRandom(2024);
  private weather!: WeatherInfo;
  private windAngle = 0;
  private t = 0;
  private cloudGeo = new THREE.IcosahedronGeometry(1, 1);
  private cloudMat = new THREE.MeshStandardMaterial({ color: '#ffffff', flatShading: true, roughness: 1, transparent: true, opacity: 0.95 });

  constructor(private terrain: Terrain) {}

  /** Wetter oder Tageszeit geändert: Thermik neu verteilen. */
  setConditions(weather: WeatherInfo, hour: number, around: THREE.Vector3) {
    this.weather = weather;
    this.windAngle = THREE.MathUtils.degToRad(weather.windFrom);
    this.updateWind();
    const heat = solarHeating(hour);
    this.thermalFactor = weather.thermals * heat;
    // warme Tage: hohe Basis; schwache Thermik: tiefe Basis
    this.cloudBase = 1750 + heat * 750;
    for (const th of this.thermals) this.group.remove(th.cloud);
    this.thermals = [];
    if (this.thermalFactor <= 0.02) return;
    for (let i = 0; i < MAX_THERMALS; i++) {
      const th = this.spawn(around, true);
      if (th) this.thermals.push(th);
    }
  }

  /** Tageszeit läuft weiter: Stärke anpassen, ohne die Thermik neu zu verteilen */
  refresh(weather: WeatherInfo, hour: number) {
    this.weather = weather;
    const heat = solarHeating(hour);
    this.thermalFactor = weather.thermals * heat;
    this.cloudBase = 1750 + heat * 750;
  }

  /** Langsam drehender und schwankender Grundwind */
  private updateWind() {
    const w = this.weather;
    if (!w) return;
    const angle = this.windAngle + Math.sin(this.t * 0.01) * 0.2;
    const speed = w.wind * (1 + Math.sin(this.t * 0.023) * 0.15);
    // "Wind aus Westen" bläst nach Osten: Richtung = Herkunft + 180°
    this.wind.set(-Math.sin(angle) * speed, 0, Math.cos(angle) * speed);
  }

  /** Neue Thermikblase in der Nähe suchen (bevorzugt Sonnenhänge, Felder und Orte). */
  private spawn(around: THREE.Vector3, randomAge: boolean): Thermal | null {
    const t = this.terrain;
    for (let tries = 0; tries < 30; tries++) {
      const a = this.rand() * Math.PI * 2;
      const r = Math.sqrt(this.rand()) * RANGE;
      const x = around.x + Math.cos(a) * r;
      const z = around.z + Math.sin(a) * r;
      if (!t.isInside(x, z) || t.outsideDistance(x, z) > -800) continue;
      const land = t.landAt(x, z);
      if (land === LAND.water) continue;
      const ground: Record<number, number> = { [LAND.forest]: 0.35, [LAND.wetland]: 0.2, [LAND.settlement]: 1.2, [LAND.rock]: 1.3, [LAND.scree]: 1.2, [LAND.farmland]: 1, [LAND.industrial]: 1.3 };
      let weight = ground[land] ?? 0.8;
      // Südhänge werden am wärmsten (Süden = +z: Gelände fällt nach Süden ab)
      const dhdz = (t.heightAt(x, z + 40) - t.heightAt(x, z - 40)) / 80;
      weight *= 1 + THREE.MathUtils.clamp(-dhdz * 3, -0.6, 1.5);
      // Kuppen und Grate lösen Thermik aus
      const h = t.heightAt(x, z);
      weight *= 0.7 + THREE.MathUtils.smoothstep(h, 600, 1500) * 0.8;
      if (this.rand() * 2.2 > weight) continue;
      const strength = (1.2 + this.rand() * 2.8) * this.thermalFactor + 0.4;
      const life = 600 + this.rand() * 900;
      const th: Thermal = {
        x,
        z,
        groundY: h,
        radius: 110 + this.rand() * 130 + strength * 25,
        strength,
        age: randomAge ? this.rand() * life * 0.8 : 0,
        life,
        cloud: this.buildCloud(strength),
      };
      this.group.add(th.cloud);
      return th;
    }
    return null;
  }

  private buildCloud(strength: number): THREE.Group {
    const g = new THREE.Group();
    const size = 160 + strength * 70;
    const puffs = 6 + Math.floor(this.rand() * 4);
    for (let i = 0; i < puffs; i++) {
      const m = new THREE.Mesh(this.cloudGeo, this.cloudMat);
      const s = size * (0.45 + this.rand() * 0.45);
      // flache Unterseite, nach oben aufgetürmt
      m.scale.set(s * 1.2, s * (0.55 + this.rand() * 0.5), s);
      m.position.set((this.rand() - 0.5) * size * 1.6, s * 0.45 + this.rand() * size * 0.5, (this.rand() - 0.5) * size * 1.3);
      g.add(m);
    }
    g.visible = false;
    return g;
  }

  /** Lebenszyklus: wachsen, reif, zerfallen (0..1) */
  private lifeFactor(th: Thermal) {
    const grow = THREE.MathUtils.smoothstep(th.age, 0, 150);
    const decay = 1 - THREE.MathUtils.smoothstep(th.age, th.life - 200, th.life);
    return grow * decay;
  }

  /** Waagerechter Versatz der Thermiksäule durch den Wind (sie "lehnt" sich in den Wind) */
  private leanAt(th: Thermal, y: number) {
    return Math.max(0, y - th.groundY) / Math.max(1.5, th.strength);
  }

  update(dt: number, around: THREE.Vector3, cloudColor: THREE.Color) {
    this.t += dt;
    this.updateWind();
    // vor dem ersten setConditions gibt es noch kein Wetter
    if (!this.weather) return;
    this.cloudMat.color.copy(cloudColor);
    for (let i = 0; i < this.thermals.length; i++) {
      const th = this.thermals[i];
      th.age += dt;
      // Thermik wandert langsam mit dem Wind (Ablösepunkt bleibt aber am Boden hängen)
      th.x += this.wind.x * dt * 0.15;
      th.z += this.wind.z * dt * 0.15;
      const far = Math.hypot(th.x - around.x, th.z - around.z) > RANGE * 1.25;
      if (th.age > th.life || far) {
        this.group.remove(th.cloud);
        const fresh = this.spawn(around, far);
        if (fresh) this.thermals[i] = fresh;
        else this.thermals.splice(i--, 1);
        continue;
      }
      const f = this.lifeFactor(th);
      const cloud = th.cloud;
      cloud.visible = this.weather.cumulus && this.thermalFactor > 0.08 && f > 0.05 && this.cloudBase > th.groundY + 300;
      if (cloud.visible) {
        const lean = this.leanAt(th, this.cloudBase);
        cloud.position.set(th.x + this.wind.x * lean, this.cloudBase, th.z + this.wind.z * lean);
        // Wolke entsteht kurz nach der Blase und löst sich langsam auf
        const s = THREE.MathUtils.clamp(f * 1.15 * Math.min(1, this.thermalFactor * 2.5), 0.05, 1);
        cloud.scale.set(s, s * (0.6 + 0.4 * f), s);
      }
    }
    while (this.thermals.length < MAX_THERMALS && this.thermalFactor > 0.02) {
      const th = this.spawn(around, false);
      if (!th) break;
      this.thermals.push(th);
    }
  }

  /** Thermik an einer Stelle (m/s) */
  thermalAt(x: number, y: number, z: number): number {
    if (this.thermalFactor <= 0.02 || y > this.cloudBase + 20) return 0;
    let w = -0.35 * this.thermalFactor; // zwischen den Blasen sinkt die Luft etwas
    for (const th of this.thermals) {
      const lean = this.leanAt(th, y);
      const dx = x - (th.x + this.wind.x * lean);
      const dz = z - (th.z + this.wind.z * lean);
      const d2 = dx * dx + dz * dz;
      const R = th.radius;
      if (d2 > 9 * R * R) continue;
      const f = this.lifeFactor(th);
      if (f <= 0) continue;
      const r = Math.sqrt(d2);
      const agl = y - th.groundY;
      // nah am Boden schwach, unter der Wolkenbasis am stärksten, darüber vorbei
      const vertical = THREE.MathUtils.smoothstep(agl, 0, 180) * (1 - THREE.MathUtils.smoothstep(y, this.cloudBase - 60, this.cloudBase + 20));
      const core = Math.exp(-(r * r) / (R * R));
      const ring = Math.exp(-(((r - 1.9 * R) / (0.55 * R)) ** 2));
      w += th.strength * f * vertical * (core - 0.3 * ring) + 0.35 * this.thermalFactor * Math.min(1, core * 3);
    }
    return w;
  }

  /** Hangaufwind: Wind wird am Hang nach oben gelenkt (Lee: Abwind). */
  ridgeAt(x: number, y: number, z: number): number {
    const speed = Math.hypot(this.wind.x, this.wind.z);
    if (speed < 0.5) return 0;
    const t = this.terrain;
    const d = 60;
    const lift = (px: number, pz: number) => {
      const gx = (t.heightAt(px + d, pz) - t.heightAt(px - d, pz)) / (2 * d);
      const gz = (t.heightAt(px, pz + d) - t.heightAt(px, pz - d)) / (2 * d);
      return this.wind.x * gx + this.wind.z * gz;
    };
    // vor dem Hang (luvseitig) steigt die Luft schon: auch etwas windabwärts nachsehen
    const ux = this.wind.x / speed;
    const uz = this.wind.z / speed;
    const w = lift(x, z) * 0.6 + lift(x + ux * 140, z + uz * 140) * 0.6;
    const agl = y - t.heightAt(x, z);
    if (agl < 0) return 0;
    const fade = agl < 120 ? 1 : Math.exp(-(agl - 120) / 320);
    return THREE.MathUtils.clamp(w * fade, -3, 5);
  }

  /** Gesamte senkrechte Luftbewegung (m/s) */
  verticalAt(x: number, y: number, z: number): number {
    return this.thermalAt(x, y, z) + this.ridgeAt(x, y, z) + (this.extraLift?.(x, y, z) ?? 0);
  }

  /** Stärkste Thermik in der Nähe (für den Pfeil im Freiflug mit Segelflugzeug) */
  nearestThermal(pos: THREE.Vector3, maxDist = 6000): THREE.Vector3 | null {
    let best: THREE.Vector3 | null = null;
    let bestScore = Infinity;
    for (const th of this.thermals) {
      const f = this.lifeFactor(th);
      if (f < 0.5) continue;
      const lean = this.leanAt(th, pos.y);
      const x = th.x + this.wind.x * lean;
      const z = th.z + this.wind.z * lean;
      const d = Math.hypot(x - pos.x, z - pos.z);
      if (d > maxDist) continue;
      const score = d / (th.strength * f);
      if (score < bestScore) {
        bestScore = score;
        best = new THREE.Vector3(x, pos.y, z);
      }
    }
    return best;
  }
}
