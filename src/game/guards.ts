import * as THREE from 'three';
import { Terrain } from '../world/terrain';
import { EnemyBase, Tower } from '../world/enemybase';
import { seededRandom } from '../util/noise';
import { glowTexture } from '../util/textures';
import { drapeMaterial } from '../world/mapfeatures';
import { animateGait, buildHumanoid, Humanoid } from '../vehicles/humanoid';
import { headingOf, wrapAngle } from '../util/geo';
import { ALARM_FADE, BEAM, DARK_SIGHT, FLOOD, LIGHTS_ON, MOONLIGHT, TORCH_ANGLE, TORCH_RANGE } from '../world/base/lights';
import { GUARD_POSTS } from '../world/base/layout';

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
  /** Wie hell es dort ist, wo der Spieler steht (0..1): Flutlicht, Lampen, Scheinwerfer, Mond */
  light: number;
  /** Eine Wache hat den Spieler gerade gehört */
  heard: boolean;
  /** Alarm läuft noch: Anteil der Zeit bis er abklingt (1 = gerade gesehen, 0 = vorbei) */
  alarmLeft: number;
  /** Alarm ist gerade abgeklungen */
  alarmEnded: boolean;
}

/** Hinweis-Symbol über einer Wache: ? misstrauisch, !? sucht, ! verfolgt */
export type GuardAlert = 'q' | 's' | 'x';

type GuardState = 'patrol' | 'suspicious' | 'search' | 'chase' | 'return';

interface Guard {
  model: THREE.Group;
  rig: Humanoid;
  /** aktuelle Gehgeschwindigkeit (m/s) für die Animation */
  moveSpeed: number;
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
  /** So lange (s) sucht die Wache schon an dieser Stelle (mit Hinweg) */
  searchAge: number;
  step: number;
  /** eigener Takt fürs Umschauen */
  phase: number;
  icons: GuardAlert | '';
}

const WALK = 1.4;
const SEARCH = 2.4;
const RUN = 5.6;
const EYE = 1.7;
/** Blickfeld: so weit zur Seite (cos des Winkels) sieht eine Wache voll, dahinter nur noch schwach */
const SIDE_VIEW = -0.17;
const BEHIND = 0.35;
/** Lampe in der Hand (Modell-Koordinaten, Füße = 0) */
const TORCH_POS = new THREE.Vector3(0.27, 1.42, -0.5);

/** Wachen der feindlichen Basis: laufen Streife, sehen und hören, schlagen Alarm. */
export class Guards {
  readonly group = new THREE.Group();
  readonly list: Guard[] = [];
  alarm = false;
  /** So lange (s) hat seit dem Alarm niemand den Spieler gesehen */
  private unseen = 0;
  private alerts: { pos: THREE.Vector3; kind: GuardAlert }[] = [];
  private alarmPos = new THREE.Vector3();
  private t = 0;
  private rand = seededRandom(5);
  private iconTex: Record<string, THREE.Texture> = {};
  private tmp = new THREE.Vector3();
  private eye = new THREE.Vector3();
  private spot = new THREE.Vector3();
  private torchPoolMat = drapeMaterial(
    new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
    0.6,
    0.002,
  );
  private poolGeo: THREE.BufferGeometry | null = null;

  /** Fächer am Boden vor der Wache, innen hell und nach außen schwächer */
  private torchPoolGeometry() {
    if (this.poolGeo) return this.poolGeo;
    const rings = 6;
    const segs = 14;
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const warm = new THREE.Color('#fff1c8');
    for (let r = 0; r <= rings; r++) {
      const d = 0.6 + (TORCH_RANGE - 0.6) * (r / rings);
      const k = 0.36 * (1 - 0.5 * (r / rings)) * (r === rings ? 0.75 : 1);
      for (let a = 0; a <= segs; a++) {
        const ang = -TORCH_ANGLE + (2 * TORCH_ANGLE * a) / segs;
        pos.push(Math.sin(ang) * d, 0, -Math.cos(ang) * d);
        const edge = a === 0 || a === segs ? 0.8 : 1;
        col.push(warm.r * k * edge, warm.g * k * edge, warm.b * k * edge);
      }
    }
    for (let r = 0; r < rings; r++)
      for (let a = 0; a < segs; a++) {
        const i = r * (segs + 1) + a;
        idx.push(i, i + segs + 1, i + 1, i + 1, i + segs + 1, i + segs + 2);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    this.poolGeo = g;
    return g;
  }

  constructor(
    private terrain: Terrain,
    private base: EnemyBase,
  ) {
    this.iconTex.q = this.makeIcon('?', '#ffd23a');
    this.iconTex.s = this.makeIcon('!?', '#ff9a2e', 34);
    this.iconTex.x = this.makeIcon('!', '#ff3b2f');
    const b = base;
    // Streifen und Posten nach den Lage-Daten
    for (const post of GUARD_POSTS) {
      const route = post.route.map(([u, v]) => b.world(u, v));
      const look = post.look;
      const scan = look ? [0, look.spread, -look.spread].map((d) => b.headingOf(look.du, look.dv) + d) : [];
      this.list.push(this.createGuard(route, scan, null, post.start ?? 0));
    }
    // Türme mit Scheinwerfer
    for (const t of b.towers) this.list.push(this.createGuard([t.pos.clone().setY(t.pos.y + 8.15)], [], t, 0));
    this.reset();
  }

  /** Streifenwege und Posten für den Lageplan (u/v); ohne Turmwachen */
  routesLocal() {
    if (!this.routeCache) this.routeCache = this.list.filter((g) => !g.tower).map((g) => g.route.map((p) => this.base.local(p.x, p.z)));
    return this.routeCache;
  }
  private routeCache: { u: number; v: number }[][] | null = null;

  /** Alle Wachen auf Anfang; shuffle = an zufälligen Stellen ihrer Wege beginnen */
  reset(shuffle = false) {
    this.alarm = false;
    this.unseen = 0;
    this.t = 0;
    for (const g of this.list) {
      if (shuffle && g.route.length > 1) g.routeIdx = Math.floor(Math.random() * g.route.length);
      g.pos.copy(g.route[g.routeIdx % g.route.length]);
      if (shuffle && g.route.length > 1) {
        // irgendwo auf dem Wegstück davor
        const prev = g.route[(g.routeIdx + g.route.length - 1) % g.route.length];
        g.pos.lerp(prev, Math.random() * 0.9);
      }
      if (shuffle && g.tower) g.tower.phase = Math.random() * Math.PI * 2;
      g.state = 'patrol';
      g.sus = 0;
      g.wait = 1 + this.rand() * 3;
      g.lostTime = 0;
      g.searchTime = 0;
      g.scanIdx = 0;
      if (g.route.length > 1) {
        const next = g.route[(g.routeIdx + 1) % g.route.length];
        g.heading = headingOf(next.x - g.pos.x, next.z - g.pos.z);
      } else if (g.scan.length) g.heading = g.scan[0];
      this.place(g);
    }
  }

  private makeIcon(text: string, color: string, size = 46) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.beginPath();
    g.arc(32, 32, 28, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = color;
    g.font = `bold ${size}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 32, 35);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createGuard(route: THREE.Vector3[], scan: number[], tower: Tower | null, startIdx: number): Guard {
    const model = new THREE.Group();
    const rig = buildHumanoid({
      uniform: '#6b6248',
      gear: '#4a4434',
      skin: '#d6a585',
      boots: '#1c1d1f',
      headwear: 'cap',
      headwearColor: '#7a2a24',
    });
    const hip = new THREE.Group();
    hip.position.y = 1.0;
    hip.add(rig.root);
    model.add(hip);
    // Taschenlampe in der rechten Hand
    const lampBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.045, 0.2, 6).rotateX(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#2a2a26', roughness: 0.6 }),
    );
    lampBody.position.set(0, -0.06, -0.06);
    lampBody.rotation.x = -1.5;
    rig.handR.add(lampBody);
    const torch = new THREE.Mesh(
      new THREE.ConeGeometry(Math.tan(TORCH_ANGLE) * TORCH_RANGE * 0.7, TORCH_RANGE * 0.7, 14, 1, true)
        .rotateX(Math.PI / 2)
        .translate(0, 0, -TORCH_RANGE * 0.35),
      new THREE.MeshBasicMaterial({ color: '#fff4cf', transparent: true, opacity: 0.06, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
    );
    torch.position.set(TORCH_POS.x, TORCH_POS.y, TORCH_POS.z);
    torch.rotation.x = -0.1;
    torch.visible = false;
    // Lichtfleck am Boden: genau der Bereich, in dem die Wache dich sieht
    const pool = new THREE.Mesh(this.torchPoolGeometry(), this.torchPoolMat);
    pool.position.set(-TORCH_POS.x, 0.12 - TORCH_POS.y, -TORCH_POS.z);
    pool.rotation.x = 0.1;
    torch.add(pool);
    // heller Punkt der Taschenlampe: so sieht man die Wachen nachts von Weitem
    const bulb = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#fff1c2', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    bulb.scale.setScalar(1.6);
    bulb.position.set(0, 0, -0.1);
    torch.add(bulb);
    model.add(torch);
    const icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.iconTex.q, transparent: true, depthWrite: false }));
    icon.scale.setScalar(1.3);
    icon.position.y = 2.7;
    icon.visible = false;
    model.add(icon);
    this.group.add(model);
    return {
      model,
      rig,
      moveSpeed: 0,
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
      searchAge: 0,
      step: 0,
      phase: this.rand() * 10,
      icons: '',
    };
  }

  /** Verhalten und Wahrnehmung aller Wachen für einen Zeitschritt. */
  update(dt: number, player: PlayerSense, night: number): GuardReport {
    this.t += dt;
    const report: GuardReport = {
      max: 0,
      captured: false,
      alarm: this.alarm,
      newAlarm: false,
      noticed: false,
      watcher: null,
      light: 0,
      heard: false,
      alarmLeft: 0,
      alarmEnded: false,
    };
    const lights = night > LIGHTS_ON;
    this.updateBeams(dt, player, lights);
    // Grundhelligkeit am Spieler: Mond und Flutlicht; Lampen und Scheinwerfer kommen in perceive() dazu
    this.flood = lights && player.kind !== 'none' ? this.base.litAt(player.pos.x, player.pos.z) : 0;
    this.playerLight = Math.max(MOONLIGHT, this.flood);
    this.heard = false;
    let anySeen = false;
    let raiseAt: THREE.Vector3 | null = null;
    for (const g of this.list) {
      const before = g.sus;
      const seen = this.perceive(g, dt, player, lights);
      if (seen) anySeen = true;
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
      g.moveSpeed = Math.max(0, g.moveSpeed - dt * 8);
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
      this.showIcon(g, lights);
    }
    if (raiseAt) {
      this.raiseAlarm(raiseAt);
      report.newAlarm = true;
    } else if (this.alarm) {
      // Alarm klingt ab, wenn man lange genug nicht gesehen wird
      this.unseen = anySeen ? 0 : this.unseen + dt;
      if (this.unseen >= ALARM_FADE) {
        this.calmDown();
        report.alarmEnded = true;
      }
    }
    report.alarm = this.alarm;
    report.alarmLeft = this.alarm ? 1 - this.unseen / ALARM_FADE : 0;
    report.light = this.playerLight;
    report.heard = this.heard;
    return report;
  }

  /** Helligkeit am Spieler in diesem Schritt (siehe GuardReport.light) */
  private playerLight = 0;
  private flood = 0;
  private heard = false;

  /** Alarm vorbei: Die Wachen suchen noch zu Ende und kehren dann auf ihre Wege zurück */
  private calmDown() {
    this.alarm = false;
    this.unseen = 0;
    for (const g of this.list) {
      if (g.state === 'chase') continue;
      g.sus = Math.min(g.sus, 0.45);
    }
  }

  /** Wachen mit Hinweis-Symbol (für die Pfeile am Bildrand); die Liste wird wiederverwendet */
  alertGuards(): readonly { pos: THREE.Vector3; kind: GuardAlert }[] {
    this.alerts.length = 0;
    for (const g of this.list) if (g.icons) this.alerts.push({ pos: g.model.position, kind: g.icons });
    return this.alerts;
  }

  private raiseAlarm(at: THREE.Vector3) {
    this.alarm = true;
    this.unseen = 0;
    this.alarmPos.copy(at);
    for (const g of this.list) {
      if (g.tower || g.state === 'chase') continue;
      g.sus = Math.max(g.sus, 0.75);
      g.last.set(at.x + (this.rand() - 0.5) * 40, at.y, at.z + (this.rand() - 0.5) * 40);
      g.state = 'search';
      g.searchTime = 0;
      g.searchAge = 0;
    }
  }

  private startSearch(g: Guard) {
    g.state = 'search';
    g.searchTime = 0;
    g.searchAge = 0;
  }

  /**
   * Sehen und Hören. Gesehen wird man im Licht:
   * - im Lichtkegel der eigenen Taschenlampe bzw. des Suchscheinwerfers,
   * - im Flutlicht von jeder Wache mit freier Sicht bis 45 m (je heller und näher, desto schneller),
   * - im Dunkeln nur aus nächster Nähe (3 m; wer einer Wache in die Arme läuft, sofort).
   * Geräusche machen misstrauisch – die Wache dreht sich dann mit der Lampe zum Geräusch.
   * Gibt zurück, ob die Wache den Spieler gerade sieht.
   */
  private perceive(g: Guard, dt: number, p: PlayerSense, lights: boolean): boolean {
    let gain = 0;
    let hear = 0;
    if (p.kind !== 'none') {
      const tw = g.tower;
      const eye = tw ? tw.lamp : this.eye.copy(g.pos).setY(g.pos.y + EYE);
      const dx = p.pos.x - g.pos.x;
      const dz = p.pos.z - g.pos.z;
      const d = Math.hypot(dx, dz);
      // am Boden (nicht hoch am Schirm): nur dann sehen Lampe, Flutlicht und Nähe
      const low = p.kind === 'foot' || p.kind === 'jet' || p.pos.y - g.pos.y < 4.5;
      let clear: boolean | null = null;
      const sight = () => (clear ??= this.base.lineClear(eye, p.pos));
      if (tw) {
        if (lights && this.inBeam(tw, p.pos) && sight()) {
          gain = 1.6 + 1.2 * p.vis;
          this.playerLight = 1;
        }
      } else if (low) {
        if (d < 1.6) gain = 3; // angerempelt
        else if (lights && this.inTorch(g, dx, dz, d) && sight()) {
          gain = (0.7 + 1.3 * p.vis) * (1.1 - (0.5 * d) / TORCH_RANGE);
          this.playerLight = 1;
        } else if (d < DARK_SIGHT && sight()) gain = (0.6 + p.vis) * 1.5 * this.view(g, dx, dz, d);
      }
      // Flutlicht: jede Wache mit freier Sicht, auch ohne hinzuleuchten
      if (low && this.flood >= FLOOD.dim) {
        const fd = tw ? Math.hypot(d, p.pos.y - eye.y) : d;
        if (fd < FLOOD.range && sight()) {
          gain = Math.max(gain, (0.5 + p.vis) * this.flood * (1 - fd / FLOOD.range) * this.view(g, dx, dz, d));
        }
      }
      if (gain > 0 && this.alarm && !tw) gain *= 1.4;
      const d3 = eye.distanceTo(p.pos);
      if (d3 < p.noise) {
        hear = 0.9 * (1 - d3 / p.noise);
        this.heard = true;
      }
    }
    if (gain > 0) {
      g.sus = Math.min(1, g.sus + gain * dt);
      g.last.copy(p.pos);
    } else if (hear > 0) {
      // Geräusche machen misstrauisch, aber erst Licht bestätigt
      if (g.sus < 0.8) g.sus = Math.min(0.8, g.sus + hear * dt);
      g.last.copy(p.pos);
    } else {
      g.sus = Math.max(0, g.sus - (g.state === 'chase' ? 0.02 : 0.1) * dt);
    }
    return gain > 0;
  }

  /** Blickfeld: vorn und zur Seite voll, hinter dem Rücken schwach */
  private view(g: Guard, dx: number, dz: number, d: number) {
    if (d < 0.3) return 1;
    const cos = (-Math.sin(g.heading) * dx - Math.cos(g.heading) * dz) / d;
    return cos > SIDE_VIEW ? 1 : BEHIND;
  }

  /** Steht der Punkt im Lichtfächer der Taschenlampe? */
  private inTorch(g: Guard, dx: number, dz: number, d: number) {
    if (d > TORCH_RANGE || d < 0.3) return false;
    const fx = -Math.sin(g.heading);
    const fz = -Math.cos(g.heading);
    const cos = (fx * dx + fz * dz) / d;
    return cos > Math.cos(TORCH_ANGLE + 0.04);
  }

  /** Steht der Punkt im Kegel des Suchscheinwerfers (Spitze an der Lampe, 6 m Radius am Boden)? */
  private inBeam(t: Tower, p: THREE.Vector3) {
    const ax = this.tmp.copy(t.target).sub(t.lamp);
    const len = ax.length();
    if (len < 1) return false;
    ax.divideScalar(len);
    const rx = p.x - t.lamp.x;
    const ry = p.y - t.lamp.y;
    const rz = p.z - t.lamp.z;
    const along = rx * ax.x + ry * ax.y + rz * ax.z;
    const f = along / len;
    if (f < 0.08 || f > 1.12) return false;
    const perp = Math.sqrt(Math.max(0, rx * rx + ry * ry + rz * rz - along * along));
    return perp < BEAM.radius * Math.min(f, 1) + 0.4;
  }

  private act(g: Guard, dt: number, p: PlayerSense, seen: boolean) {
    if (g.tower) {
      // Turmwachen bleiben oben und schauen dem Scheinwerfer nach
      const t = g.tower.target;
      this.turnTo(g, headingOf(t.x - g.pos.x, t.z - g.pos.z), dt, 2);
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
        this.turnTo(g, headingOf(g.last.x - g.pos.x, g.last.z - g.pos.z), dt, 2.5);
        g.wait += dt;
        if (g.sus >= 0.6) this.startSearch(g);
        else if (g.sus < 0.12 && g.wait > 2) g.state = 'return';
        break;
      case 'search': {
        // Die Wachen bleiben in der Basis: gesucht wird am nächsten Punkt innerhalb des Zauns
        const spot = this.base.clampInside(this.spot.copy(g.last), 4);
        const arrived = this.moveTo(g, spot, SEARCH, dt, 2);
        g.searchAge += dt;
        if (!arrived && g.searchAge > 40) g.searchTime = 99; // nicht hingekommen: aufgeben bzw. neue Stelle
        if (arrived || g.searchTime > 7) {
          g.heading += dt * 1.3; // umschauen
          g.searchTime += dt;
          if (g.searchTime > 7) {
            if (this.alarm) {
              g.last.set(this.alarmPos.x + (this.rand() - 0.5) * 80, this.alarmPos.y, this.alarmPos.z + (this.rand() - 0.5) * 80);
              g.searchTime = 0;
              g.searchAge = 0;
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
    this.turnTo(g, headingOf(dx, dz), dt, speed > 3 ? 5 : 3);
    const fx = -Math.sin(g.heading);
    const fz = -Math.cos(g.heading);
    const facing = (fx * dx + fz * dz) / d;
    if (facing > 0.5) {
      const step = Math.min(d, speed * dt);
      g.pos.x += fx * step;
      g.pos.z += fz * step;
      this.base.collide(g.pos, 0.4);
      g.step += step * 2.1;
      g.moveSpeed = speed;
    }
    return false;
  }

  private turnTo(g: Guard, heading: number, dt: number, rate: number) {
    let diff = heading - g.heading;
    diff = wrapAngle(diff);
    g.heading += THREE.MathUtils.clamp(diff, -rate * dt, rate * dt);
  }

  private place(g: Guard) {
    if (!g.tower) g.pos.y = this.terrain.heightAt(g.pos.x, g.pos.z);
    g.model.position.copy(g.pos);
    g.model.rotation.y = g.heading;
    // umschauen: beim Suchen weit, sonst nur ab und zu
    const look = g.state === 'search' || g.state === 'suspicious' ? Math.sin(this.t * 1.7 + g.phase) * 0.6 : Math.sin(this.t * 0.5 + g.phase) * 0.25;
    animateGait(g.rig, {
      phase: g.step,
      speed: g.moveSpeed,
      gait: g.moveSpeed > 4 ? 'run' : 'walk',
      crouch: false,
      holdRight: !g.tower,
      look,
    });
  }

  private showIcon(g: Guard, lights: boolean) {
    const kind: GuardAlert | '' =
      g.state === 'chase'
        ? 'x'
        : g.state === 'search' || (g.tower && g.sus > 0.6)
          ? 's'
          : g.sus >= 0.25 || g.state === 'suspicious'
            ? 'q'
            : '';
    if (kind !== g.icons) {
      g.icons = kind;
      g.icon.visible = kind !== '';
      if (kind) (g.icon.material as THREE.SpriteMaterial).map = this.iconTex[kind];
    }
    if (g.icon.visible) g.icon.material.opacity = kind === 'x' ? 1 : 0.45 + g.sus * 0.55;
    g.torch.visible = lights && !g.tower;
  }

  /** Scheinwerfer: suchen das Gelände ab, bei Alarm folgen sie dem Spieler */
  private updateBeams(dt: number, p: PlayerSense, lights: boolean) {
    if (!lights) return;
    for (const g of this.list) {
      const tw = g.tower;
      if (!tw) continue;
      if ((g.state === 'chase' || g.sus > 0.6) && p.kind !== 'none') {
        // dahin schwenken, wo der Spieler zuletzt gesehen oder gehört wurde – aber nur so schnell,
        // dass man rennend aus dem Kegel kommt
        const dx = g.last.x - tw.target.x;
        const dz = g.last.z - tw.target.z;
        const d = Math.hypot(dx, dz);
        const step = Math.min(d, BEAM.follow * dt);
        if (d > 0.01) {
          tw.target.x += (dx / d) * step;
          tw.target.z += (dz / d) * step;
        }
      } else {
        const a = tw.phase + this.t * 0.22;
        const r = BEAM.sweepBase + BEAM.sweepAmp * Math.sin(this.t * 0.31 + tw.phase);
        const goal = this.tmp.set(tw.pos.x + Math.sin(a) * r, 0, tw.pos.z + Math.cos(a) * r);
        tw.target.lerp(goal, Math.min(1, dt * 0.8));
      }
      tw.target.y = this.terrain.heightAt(tw.target.x, tw.target.z);
    }
    this.base.aimBeams();
  }
}
