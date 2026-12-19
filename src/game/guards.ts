import * as THREE from 'three';
import { Terrain } from '../world/terrain';
import { EnemyBase, Tower } from '../world/enemybase';
import { seededRandom } from '../util/noise';
import { glowTexture } from '../world/nightlights';

/** Was die Wachen vom Spieler wahrnehmen können */
export interface PlayerSense {
  /** Körpermitte */
  pos: THREE.Vector3;
  kind: 'none' | 'canopy' | 'foot' | 'jet';
  /** Wie auffällig (geduckt 0,25 … rennend 1,4) */
  vis: number;
  /** So weit hört man den Spieler (m) */
  noise: number;
  /** Kann gerade gefangen werden (zu Fuß oder im langsamen Jet) und ab welchem Abstand */
  captureRadius: number;
}

export interface GuardReport {
  /** höchster Verdacht aller Wachen (0..1) */
  max: number;
  captured: boolean;
  alarm: boolean;
  /** Alarm wurde gerade ausgelöst */
  newAlarm: boolean;
  /** Eine Wache ist gerade misstrauisch geworden */
  noticed: boolean;
  /** Richtung (Weltposition) der aufmerksamsten Wache */
  watcher: THREE.Vector3 | null;
}

type GuardState = 'patrol' | 'suspicious' | 'search' | 'chase' | 'return';

interface Guard {
  model: THREE.Group;
  legs: THREE.Object3D[];
  icon: THREE.Sprite;
  torch: THREE.Mesh;
  pos: THREE.Vector3;
  heading: number;
  home: THREE.Vector3;
  route: THREE.Vector3[];
  routeIdx: number;
  /** Wachposten ohne Weg: schaut in diese Richtungen */
  scan: number[];
  scanIdx: number;
  tower: Tower | null;
  state: GuardState;
  sus: number;
  last: THREE.Vector3;
  wait: number;
  lostTime: number;
  searchTime: number;
  step: number;
  icons: string;
}

const WALK = 1.4;
const SEARCH = 2.4;
const RUN = 5.6;
const EYE = 1.7;

/** Wachen der feindlichen Basis: laufen Streife, sehen und hören, schlagen Alarm. */
export class Guards {
  readonly group = new THREE.Group();
  readonly list: Guard[] = [];
  alarm = false;
  private alarmPos = new THREE.Vector3();
  private t = 0;
  private rand = seededRandom(5);
  private iconTex: Record<string, THREE.Texture> = {};
  private tmp = new THREE.Vector3();
  private eye = new THREE.Vector3();

  constructor(
    private terrain: Terrain,
    private base: EnemyBase,
  ) {
    this.iconTex.q = this.makeIcon('?', '#ffd23a');
    this.iconTex.x = this.makeIcon('!', '#ff3b2f');
    const b = base;
    const loop = (...pts: [number, number][]) => pts.map(([u, v]) => b.world(u, v));
    const add = (route: THREE.Vector3[], scan: number[] = [], tower: Tower | null = null, startIdx = 0) => {
      const g = this.createGuard(route, scan, tower, startIdx);
      this.list.push(g);
    };
    // Torwache: schaut nach draußen
    const out = b.headingOf(0, 1);
    add(loop([283, 316]), [out, out + 0.8, out - 0.8]);
    // Streife um die Unterkünfte
    add(loop([265, 305], [335, 305], [335, 222], [212, 222], [212, 305]), [], null, 2);
    // Streife auf dem Vorfeld
    add(loop([-320, 88], [232, 88], [232, 168], [-320, 168]), [], null, 1);
    // Streife hinter den Schutzbauten
    add(loop([-262, 180], [22, 180], [22, 236], [-262, 236]), [], null, 3);
    // Wache an der Alarmrotte (MiG am Bahnanfang)
    add(loop([-612, 30], [-498, 30], [-498, -30], [-612, -30]), [], null, 1);
    // Streife am Zaun auf der anderen Seite der Bahn
    add(loop([420, -74], [-650, -74]), [], null, 0);
    // Posten am Tanklager
    const depot = b.headingOf(-1, -1);
    add(loop([-382, 214]), [depot, depot + 1.1, depot - 1.1]);
    // Türme mit Scheinwerfer
    for (const t of b.towers) add([t.pos.clone().setY(t.pos.y + 8.15)], [], t);
    this.reset();
  }

  reset() {
    this.alarm = false;
    this.t = 0;
    for (const g of this.list) {
      g.pos.copy(g.route[g.routeIdx % g.route.length]);
      g.state = 'patrol';
      g.sus = 0;
      g.wait = 1 + this.rand() * 3;
      g.lostTime = 0;
      g.searchTime = 0;
      g.scanIdx = 0;
      if (g.route.length > 1) {
        const next = g.route[(g.routeIdx + 1) % g.route.length];
        g.heading = Math.atan2(-(next.x - g.pos.x), -(next.z - g.pos.z));
      } else if (g.scan.length) g.heading = g.scan[0];
      this.place(g);
    }
  }

  private makeIcon(text: string, color: string) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.beginPath();
    g.arc(32, 32, 28, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = color;
    g.font = 'bold 46px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 32, 35);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createGuard(route: THREE.Vector3[], scan: number[], tower: Tower | null, startIdx: number): Guard {
    const m = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true });
    const uniform = m('#6b6248');
    const dark = m('#2a2a26');
    const model = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.66, 0.3), uniform);
    body.position.y = 1.36;
    model.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), m('#d6a585'));
    head.position.y = 1.83;
    model.add(head);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.16, 0.12, 8), m('#7a2a24'));
    cap.position.y = 1.95;
    model.add(cap);
    const legs: THREE.Object3D[] = [];
    for (const x of [-0.12, 0.12]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, 1.03, 0);
      pivot.add(new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.0, 0.18).translate(0, -0.5, 0), uniform));
      model.add(pivot);
      legs.push(pivot);
    }
    for (const x of [-0.31, 0.31]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.6, 0.12), uniform);
      arm.position.set(x, 1.33, 0);
      model.add(arm);
    }
    const torch = new THREE.Mesh(
      new THREE.ConeGeometry(2.6, 14, 12, 1, true).rotateX(Math.PI / 2).translate(0, 0, -7),
      new THREE.MeshBasicMaterial({ color: '#fff4cf', transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
    );
    torch.position.set(0.3, 1.3, -0.2);
    torch.rotation.x = -0.18;
    torch.visible = false;
    // heller Punkt der Taschenlampe: so sieht man die Wachen nachts von Weitem
    const bulb = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#fff1c2', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    bulb.scale.setScalar(1.6);
    bulb.position.set(0, 0, -0.1);
    torch.add(bulb);
    model.add(torch);
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.2, 6).rotateX(Math.PI / 2), dark);
    lamp.position.set(0.3, 1.3, -0.2);
    model.add(lamp);
    const icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.iconTex.q, transparent: true, depthWrite: false }));
    icon.scale.setScalar(1.3);
    icon.position.y = 2.7;
    icon.visible = false;
    model.add(icon);
    this.group.add(model);
    return {
      model,
      legs,
      icon,
      torch,
      pos: route[0].clone(),
      heading: 0,
      home: route[0].clone(),
      route,
      routeIdx: startIdx,
      scan,
      scanIdx: 0,
      tower,
      state: 'patrol',
      sus: 0,
      last: new THREE.Vector3(),
      wait: 0,
      lostTime: 0,
      searchTime: 0,
      step: 0,
      icons: '',
    };
  }

  /** Verhalten und Wahrnehmung aller Wachen für einen Zeitschritt. */
  update(dt: number, player: PlayerSense, night: number): GuardReport {
    this.t += dt;
    const report: GuardReport = { max: 0, captured: false, alarm: this.alarm, newAlarm: false, noticed: false, watcher: null };
    this.updateBeams(dt, player, night);
    let raiseAt: THREE.Vector3 | null = null;
    for (const g of this.list) {
      const before = g.sus;
      const seen = this.perceive(g, dt, player, night);
      if (g.sus >= 1 && g.state !== 'chase') {
        g.state = 'chase';
        g.lostTime = 0;
        if (!this.alarm) raiseAt = player.pos.clone();
      } else if (g.state === 'patrol' || g.state === 'return') {
        if (g.sus >= 0.6) this.startSearch(g);
        else if (g.sus >= 0.25) {
          g.state = 'suspicious';
          g.wait = 0;
        }
      }
      if (before < 0.25 && g.sus >= 0.25) report.noticed = true;
      this.act(g, dt, player, seen);
      // erwischt?
      if (player.captureRadius > 0 && !g.tower && g.state === 'chase') {
        const d = Math.hypot(g.pos.x - player.pos.x, g.pos.z - player.pos.z);
        if (d < player.captureRadius) report.captured = true;
      }
      if (g.sus > report.max) {
        report.max = g.sus;
        report.watcher = g.pos;
      }
      this.place(g);
      this.showIcon(g, night);
    }
    if (raiseAt) {
      this.raiseAlarm(raiseAt);
      report.newAlarm = true;
    }
    report.alarm = this.alarm;
    return report;
  }

  private raiseAlarm(at: THREE.Vector3) {
    this.alarm = true;
    this.alarmPos.copy(at);
    for (const g of this.list) {
      if (g.tower || g.state === 'chase') continue;
      g.sus = Math.max(g.sus, 0.75);
      g.last.set(at.x + (this.rand() - 0.5) * 40, at.y, at.z + (this.rand() - 0.5) * 40);
      g.state = 'search';
      g.searchTime = 0;
    }
  }

  private startSearch(g: Guard) {
    g.state = 'search';
    g.searchTime = 0;
  }

  /** Sehen, Hören und Scheinwerfer. Gibt zurück, ob die Wache den Spieler gerade sieht. */
  private perceive(g: Guard, dt: number, p: PlayerSense, night: number): boolean {
    let gain = 0;
    let hear = 0;
    if (p.kind !== 'none') {
      const eye = g.tower ? this.eye.copy(g.tower.lamp) : this.eye.copy(g.pos).setY(g.pos.y + EYE);
      const dx = p.pos.x - eye.x;
      const dz = p.pos.z - eye.z;
      const d = Math.hypot(dx, dz, p.pos.y - eye.y);
      if (p.kind === 'canopy') {
        // Ein Schirm am Himmel fällt auf – am Tag weit, nachts nur in der Nähe
        const R = THREE.MathUtils.lerp(240, 75, night);
        if (d < R && this.base.lineClear(eye, p.pos)) gain = 0.6 * (1 - d / R);
      } else {
        let R = THREE.MathUtils.lerp(70, 22, night) * (g.tower ? 1.35 : 1);
        const lit = this.base.litAt(p.pos.x, p.pos.z) * night;
        R = Math.max(R, 22 + 40 * lit);
        // Blickwinkel
        const fx = -Math.sin(g.heading);
        const fz = -Math.cos(g.heading);
        const h = Math.hypot(dx, dz) || 1;
        const angle = Math.acos(THREE.MathUtils.clamp((fx * dx + fz * dz) / h, -1, 1));
        if (night > 0.3 && !g.tower && angle < 0.3) R = Math.max(R, 34); // Taschenlampe
        const af = angle < 1.05 ? 1 : angle < 1.65 ? 0.3 : 0;
        if (d < R && af > 0 && this.base.lineClear(eye, p.pos)) {
          gain = p.vis * (1.15 - d / R) * af * (this.alarm ? 1.6 : 1);
        }
        // Scheinwerfer der Türme
        if (g.tower && night > 0.3) {
          const t = g.tower.target;
          if (Math.hypot(t.x - p.pos.x, t.z - p.pos.z) < 7.5 && this.base.lineClear(g.tower.lamp, p.pos)) gain += 3;
        }
      }
      if (d < p.noise) hear = 0.9 * (1 - d / p.noise);
    }
    if (gain > 0) {
      g.sus = Math.min(1, g.sus + gain * dt);
      g.last.copy(p.pos);
    } else if (hear > 0) {
      // Geräusche machen misstrauisch, aber erst Sehen bestätigt
      if (g.sus < 0.8) g.sus = Math.min(0.8, g.sus + hear * dt);
      g.last.copy(p.pos);
    } else {
      g.sus = Math.max(0, g.sus - (g.state === 'chase' ? 0.02 : 0.1) * dt);
    }
    return gain > 0;
  }

  private act(g: Guard, dt: number, p: PlayerSense, seen: boolean) {
    if (g.tower) {
      // Turmwachen bleiben oben und schauen dem Scheinwerfer nach
      const t = g.tower.target;
      this.turnTo(g, Math.atan2(-(t.x - g.pos.x), -(t.z - g.pos.z)), dt, 2);
      if (g.state === 'chase') {
        g.lostTime = seen ? 0 : g.lostTime + dt;
        if (g.lostTime > 8) {
          g.state = 'patrol';
          g.sus = 0.5;
        }
      } else if (g.sus < 0.15) g.state = 'patrol';
      return;
    }
    switch (g.state) {
      case 'patrol':
        this.patrol(g, dt);
        break;
      case 'suspicious':
        this.turnTo(g, Math.atan2(-(g.last.x - g.pos.x), -(g.last.z - g.pos.z)), dt, 2.5);
        g.wait += dt;
        if (g.sus >= 0.6) this.startSearch(g);
        else if (g.sus < 0.12 && g.wait > 2) g.state = 'return';
        break;
      case 'search': {
        const arrived = this.moveTo(g, g.last, SEARCH, dt, 2);
        if (arrived) {
          g.heading += dt * 1.3; // umschauen
          g.searchTime += dt;
          if (g.searchTime > 7) {
            if (this.alarm) {
              g.last.set(this.alarmPos.x + (this.rand() - 0.5) * 80, this.alarmPos.y, this.alarmPos.z + (this.rand() - 0.5) * 80);
              g.searchTime = 0;
            } else if (g.sus < 0.5) g.state = 'return';
          }
        }
        break;
      }
      case 'chase':
        if (seen) {
          g.lostTime = 0;
          g.last.copy(p.pos);
        } else g.lostTime += dt;
        this.moveTo(g, g.last, RUN, dt, 0.5);
        if (g.lostTime > 6) {
          g.sus = 0.8;
          this.startSearch(g);
        }
        break;
      case 'return': {
        const target = g.route[g.routeIdx % g.route.length];
        if (this.moveTo(g, target, WALK, dt, 1.5)) {
          g.state = 'patrol';
          g.wait = 2;
        }
        break;
      }
    }
  }

  private patrol(g: Guard, dt: number) {
    if (g.route.length <= 1) {
      // Posten: abwechselnd in verschiedene Richtungen schauen
      if (g.pos.distanceTo(g.home) > 1.5) {
        this.moveTo(g, g.home, WALK, dt, 1);
        return;
      }
      g.wait -= dt;
      if (g.wait <= 0 && g.scan.length) {
        g.scanIdx = (g.scanIdx + 1) % g.scan.length;
        g.wait = 4 + this.rand() * 3;
      }
      if (g.scan.length) this.turnTo(g, g.scan[g.scanIdx], dt, 1);
      return;
    }
    if (g.wait > 0) {
      // an der Ecke stehen bleiben und sich umsehen
      g.wait -= dt;
      g.heading += Math.sin(this.t * 1.3 + g.routeIdx) * dt * 0.9;
      return;
    }
    const target = g.route[g.routeIdx % g.route.length];
    if (this.moveTo(g, target, WALK, dt, 1)) {
      g.routeIdx = (g.routeIdx + 1) % g.route.length;
      g.wait = 2 + this.rand() * 3;
    }
  }

  /** Geht auf ein Ziel zu; true = angekommen */
  private moveTo(g: Guard, target: THREE.Vector3, speed: number, dt: number, near: number): boolean {
    const dx = target.x - g.pos.x;
    const dz = target.z - g.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < near) return true;
    this.turnTo(g, Math.atan2(-dx, -dz), dt, speed > 3 ? 5 : 3);
    const fx = -Math.sin(g.heading);
    const fz = -Math.cos(g.heading);
    const facing = (fx * dx + fz * dz) / d;
    if (facing > 0.5) {
      const step = Math.min(d, speed * dt);
      g.pos.x += fx * step;
      g.pos.z += fz * step;
      this.base.collide(g.pos, 0.4);
      g.step += step * 2.2;
    }
    return false;
  }

  private turnTo(g: Guard, heading: number, dt: number, rate: number) {
    let diff = heading - g.heading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    g.heading += THREE.MathUtils.clamp(diff, -rate * dt, rate * dt);
  }

  private place(g: Guard) {
    if (!g.tower) g.pos.y = this.terrain.heightAt(g.pos.x, g.pos.z);
    g.model.position.copy(g.pos);
    g.model.rotation.y = g.heading;
    const swing = Math.sin(g.step) * 0.5;
    g.legs[0].rotation.x = swing;
    g.legs[1].rotation.x = -swing;
  }

  private showIcon(g: Guard, night: number) {
    const kind = g.state === 'chase' ? 'x' : g.sus >= 0.25 || g.state === 'search' || g.state === 'suspicious' ? 'q' : '';
    if (kind !== g.icons) {
      g.icons = kind;
      g.icon.visible = kind !== '';
      if (kind) (g.icon.material as THREE.SpriteMaterial).map = this.iconTex[kind];
    }
    if (g.icon.visible) g.icon.material.opacity = kind === 'x' ? 1 : 0.45 + g.sus * 0.55;
    g.torch.visible = night > 0.3 && !g.tower;
  }

  /** Scheinwerfer: suchen das Gelände ab, bei Alarm folgen sie dem Spieler */
  private updateBeams(dt: number, p: PlayerSense, night: number) {
    if (night < 0.15) return;
    for (const g of this.list) {
      const tw = g.tower;
      if (!tw) continue;
      if ((g.state === 'chase' || g.sus > 0.6) && p.kind !== 'none') {
        tw.target.lerp(this.tmp.copy(p.pos), Math.min(1, dt * 1.5));
      } else {
        const a = tw.phase + this.t * 0.22;
        const r = 50 + 28 * Math.sin(this.t * 0.31 + tw.phase);
        const goal = this.tmp.set(tw.pos.x + Math.sin(a) * r, 0, tw.pos.z + Math.cos(a) * r);
        tw.target.lerp(goal, Math.min(1, dt * 0.8));
      }
      tw.target.y = this.terrain.heightAt(tw.target.x, tw.target.z);
    }
    this.base.aimBeams();
  }
}
