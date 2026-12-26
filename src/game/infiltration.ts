import * as THREE from 'three';
import { Terrain, LAND } from '../world/terrain';
import { Airfield } from '../world/airfield';
import { EnemyBase } from '../world/enemybase';
import { Guards, PlayerSense } from './guards';
import { Mission, MissionEvent } from './missions';
import { buildHercules } from '../vehicles/plane';
import { VehicleModel, VehiclePhysics } from '../vehicles/vehicle';
import { FLARE_HEIGHT, GAIT, Gait, PersonPhysics } from '../physics/personPhysics';
import { NoiseRings } from './noiseRings';
import { LightLevel, lightLevel } from '../world/base/lights';
import { HIP } from '../vehicles/person';
import { headingOf } from '../util/geo';

export type InfilPhase = 'aboard' | 'freefall' | 'canopy' | 'foot' | 'boarding' | 'startup' | 'jet';
export type InfilEvent = MissionEvent | { type: 'jet' } | { type: 'info'; text: string } | { type: 'alarm' } | { type: 'alarmEnded' } | { type: 'noticed' };

/** Licht-Auge: versteckt, dunkel, Halbdunkel oder im Licht */
export type EyeState = 'hide' | LightLevel;

/** Flugbahn der Hercules: lange Gerade über die Basis, dann Rechtskurve und zurück */
const LEG = 5300;
const TURN_R = 1000;
const HERC_SPEED = 72;
const HERC_HEIGHT = 1250;
/** Grünes Licht: so weit vor bzw. hinter der Basis (m) */
const WINDOW_BEFORE = 2600;
const WINDOW_AFTER = 150;
/** Stehplatz auf der Rampe (Modellkoordinaten, Hüfthöhe) */
const RAMP = new THREE.Vector3(0, -2.15 + HIP, 10.6);
const BOARD_TIME = 3;
const SPOOL_TIME = 7;

/**
 * Mission „Operation Nachtfalke“: Absprung aus der Hercules, Landung am Schirm, an den Wachen
 * vorbeischleichen, die MiG-29 stehlen und damit nach Hause fliegen. Keine Waffen –
 * wer erwischt wird, ist gefangen.
 */
/** Uhrzeit der Mission: Abenddämmerung – dunkel genug zum Schleichen, hell genug zum Sehen */
export const MISSION_HOUR = 22;

export interface OpsState {
  phase: InfilPhase;
  agl: number;
  vs: number;
  objective: string;
  /** Sprunglicht in der Hercules: rot, grün oder aus (Wende) */
  light: 'red' | 'green' | 'turn' | null;
  baseKm: number;
  gait: Gait;
  crouch: boolean;
  progress: { label: string; value: number } | null;
  /** Tastenhinweis am Computer */
  prompt: { key: string; text: string } | null;
  /** Jetzt abfangen */
  flare: boolean;
}

export class Infiltration {
  readonly group = new THREE.Group();
  readonly base: EnemyBase;
  readonly guards: Guards;
  readonly mission: Mission;
  phase: InfilPhase = 'aboard';
  active = false;
  elapsed = 0;
  /** Triebwerke der MiG: 0..1 */
  spool = 0;
  /** höchster Verdacht der Wachen (0..1) */
  suspicion = 0;
  alarm = false;
  /** Alarm: Anteil bis er abklingt (1 = gerade gesehen) */
  alarmLeft = 0;
  /** Licht-Auge (null = nicht zu Fuß bzw. am Schirm) */
  eye: EyeState | null = null;
  readonly rings: NoiseRings;
  private lastFootfall = 0;
  private herc: VehicleModel;
  private hercS = 0;
  private hercPos = new THREE.Vector3();
  private hercHeading = 0;
  private hercVel = new THREE.Vector3();
  private boardTime = 0;
  private airborne = false;
  private hintedAway = false;
  private green = false;
  private tmp = new THREE.Vector3();
  private legA = new THREE.Vector3();
  private right = new THREE.Vector3();

  constructor(
    private terrain: Terrain,
    private airfield: Airfield,
  ) {
    this.base = new EnemyBase(terrain);
    this.guards = new Guards(terrain, this.base);
    this.herc = buildHercules();
    this.herc.model.visible = false;
    this.rings = new NoiseRings(terrain);
    this.group.add(this.base.group, this.guards.group, this.herc.model, this.rings.group);
    const b = this.base;
    // Gerade kommt aus Richtung Heimat (Südosten) und führt über die Basis nach Nordwesten
    this.legA.copy(b.center).addScaledVector(b.dir, LEG - 300);
    this.right.set(b.dir.z, 0, -b.dir.x);
    this.setHerc(1500);
    this.mission = {
      id: 'nachtfalke',
      name: '🪂 Operation Nachtfalke',
      description:
        'Spring aus der Hercules ab, lande mit dem Fallschirm bei der feindlichen Basis, schleich dich an den Wachen vorbei, stiehl die MiG-29 und flieg sie nach Hause. Es ist Nacht: Die Wachen sehen dich nur im Licht – im Flutlicht, im Kegel ihrer Taschenlampen und Suchscheinwerfer – oder wenn du ihnen zu nahe kommst. Halte dich im Dunkeln. Keine Waffen – wer erwischt wird, ist gefangen.',
      reward: 250,
      provided: {
        tag: '🪂 Fallschirm, zu Fuß und MiG-29',
        start: `Los geht's – Absprung! 🪂`,
        hint: (touch) => `🪂 Für diese Mission brauchst du kein eigenes Fluggerät: Du springst aus einer Hercules ab und fliegst mit der erbeuteten MiG-29 zurück.<br />
        🌆 Die Mission spielt immer in der Abenddämmerung (Uhrzeit unten gilt hier nicht). Die Wachen sehen dich nur in ihren Lichtkegeln, hören dich aber, wenn du nicht schleichst.<br />
        ${touch ? 'Steuerung: Joystick in die Richtung schieben, in die du laufen willst (wenig = schleichen, ganz = gehen), 🏃 halten = rennen, 🧎 = ducken. Grüner Knopf = Aktion; am Schirm kurz vor dem Boden halten = abfangen.' : 'Steuerung: Pfeiltasten laufen und lenken, W/S Tempo, Shift schleichen, E Aktion (springen, Schirm öffnen, einsteigen); am Schirm ↓ oder E halten = abfangen.'}`,
      },
      start: { position: this.hercPos.clone(), heading: this.hercHeading, onGround: false },
      steps: [],
    };
  }

  /** Ablauf neu starten: Spieler steht in der Hercules auf der Rampe */
  begin(person: PersonPhysics) {
    this.active = true;
    this.phase = 'aboard';
    this.elapsed = 0;
    this.spool = 0;
    this.boardTime = 0;
    this.airborne = false;
    this.hintedAway = false;
    this.alarm = false;
    this.alarmLeft = 0;
    this.eye = null;
    this.suspicion = 0;
    this.rings.clear();
    // jedes Mal anders: ein anderes Loch im Zaun, Wachen an anderen Stellen
    this.base.setHole(Math.floor(Math.random() * this.base.holeCount));
    this.guards.reset(true);
    this.base.migModel.visible = true;
    this.herc.model.visible = true;
    this.setHerc(1500);
    person.reset(this.rampWorld(), this.hercHeading, HERC_SPEED, false);
    person.ride(this.rampWorld(), this.hercHeading, this.hercVel);
    person.collide = (p, r) => this.base.collide(p, r);
    person.blocked = (x, z) => this.terrain.isWater(x, z);
  }

  stop() {
    this.active = false;
    this.herc.model.visible = false;
    this.base.migModel.visible = true;
    this.guards.reset();
    this.rings.clear();
  }

  /** Gas der MiG gesperrt (beim Einsteigen und solange die Triebwerke anlaufen) */
  get throttleLocked() {
    return this.phase === 'boarding' || this.phase === 'startup';
  }

  /** Hercules immer mitbewegen (auch nach dem Absprung fliegt sie weiter) */
  updateAircraft(dt: number) {
    if (!this.herc.model.visible) return;
    this.setHerc(this.hercS + HERC_SPEED * dt);
    for (const p of this.herc.propellers ?? []) p.rotation.z += dt * 30;
    // Absprunglicht
    const along = this.alongToBase();
    this.green = this.hercS < LEG && along < WINDOW_BEFORE && along > -WINDOW_AFTER;
    const color = this.green ? '#2bff5a' : '#ff2a1f';
    const parts = this.herc.parts!;
    ((parts.lamp as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(color);
    ((parts.glow as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(color);
  }

  /** Abstand (entlang der Flugbahn) bis über die Basis */
  private alongToBase() {
    const dx = this.base.center.x - this.hercPos.x;
    const dz = this.base.center.z - this.hercPos.z;
    return -(dx * this.base.dir.x + dz * this.base.dir.z);
  }

  /**
   * Ein Zeitschritt. action = Aktionstaste (E bzw. Knopf) wurde gedrückt.
   * Gibt Ereignisse zurück: Hinweise, Alarm, Wechsel in den Jet, geschafft oder gefangen.
   */
  update(dt: number, v: VehiclePhysics, action: boolean, night: number): InfilEvent | null {
    if (!this.active) return null;
    this.elapsed += dt;
    let event: InfilEvent | null = null;
    const person = v instanceof PersonPhysics ? v : null;

    switch (this.phase) {
      case 'aboard':
        if (!person) break;
        person.ride(this.rampWorld(), this.hercHeading, this.hercVel);
        if (action) {
          if (this.green) {
            person.jump();
            this.phase = 'freefall';
            event = { type: 'info', text: 'Abgesprungen' };
          } else event = { type: 'info', text: 'Noch rotes Licht' };
        }
        break;
      case 'freefall':
        if (!person) break;
        if (action) person.openCanopy();
        if (person.mode === 'canopy') {
          this.phase = 'canopy';
          event = { type: 'info', text: person.autoOpened ? 'Automatische Öffnung' : 'Schirm offen' };
        }
        break;
      case 'canopy':
        if (person && person.mode === 'foot') {
          this.phase = 'foot';
          const inside = this.base.inside(person.position.x, person.position.z);
          event = {
            type: 'info',
            text: inside ? 'Gelandet – in der Basis!' : 'Gelandet',
          };
        }
        break;
      case 'foot':
        if (person && action && this.nearJet(person.position)) {
          this.phase = 'boarding';
          this.boardTime = 0;
          person.mode = 'boarding';
          event = { type: 'info', text: 'Einsteigen …' };
        }
        break;
      case 'boarding':
        this.boardTime += dt;
        if (this.boardTime >= BOARD_TIME) {
          this.phase = 'startup';
          this.spool = 0;
          this.base.migModel.visible = false;
          event = { type: 'jet' };
        }
        break;
      case 'startup':
        this.spool = Math.min(1, this.spool + dt / SPOOL_TIME);
        if (this.spool >= 1) {
          this.phase = 'jet';
          event = { type: 'info', text: 'Triebwerke bereit – Vollgas!' };
        }
        break;
      case 'jet':
        if (!v.onGround) this.airborne = true;
        if (v.onGround && this.airborne && v.speed < 3) {
          if (this.onHomeRunway(v.position)) {
            this.active = false;
            this.herc.model.visible = false;
            return { type: 'done', time: this.elapsed };
          }
          if (!this.hintedAway) {
            this.hintedAway = true;
            event = { type: 'info', text: 'Falscher Platz – nach Unterwössen' };
          }
        }
        if (!v.onGround) this.hintedAway = false;
        break;
    }

    // Wachen
    const sense = this.sense(v);
    const report = this.guards.update(dt, sense, night);
    this.suspicion = report.max;
    this.alarm = report.alarm;
    this.alarmLeft = report.alarmLeft;
    this.eye = sense.kind === 'foot' ? (sense.hidden && report.light < 1 ? 'hide' : lightLevel(report.light)) : null;
    // Geräuschring bei jedem Schritt (Schleichen hört man kaum: kein Ring)
    this.rings.update(dt);
    if (person && sense.kind === 'foot') {
      const footfall = Math.floor(person.step / Math.PI);
      if (footfall !== this.lastFootfall && sense.noise > GAIT.noise.sneak) this.rings.spawn(person.position, sense.noise, report.heard);
      this.lastFootfall = footfall;
    }
    if (report.captured) {
      this.active = false;
      return { type: 'fail', reason: this.phase === 'jet' || this.phase === 'startup' ? 'Die Wachen haben dich aus dem Cockpit gezogen – gefangen!' : 'Gefangen genommen! Eine Wache hat dich erwischt.' };
    }
    if (report.newAlarm) return { type: 'alarm' };
    if (report.alarmEnded) return { type: 'alarmEnded' };
    if (!event && report.noticed) event = { type: 'noticed' };
    return event;
  }

  /** Was die Wachen wahrnehmen können */
  private sense(v: VehiclePhysics): PlayerSense & { hidden: boolean } {
    const s: PlayerSense & { hidden: boolean } = { pos: v.position, kind: 'none', vis: 1, noise: 0, captureRadius: 0, hidden: false };
    if (v instanceof PersonPhysics) {
      if (this.phase === 'canopy') s.kind = 'canopy';
      else if (this.phase === 'foot' || this.phase === 'boarding') {
        s.kind = 'foot';
        const gait = v.gait;
        const boarding = this.phase === 'boarding';
        s.vis = boarding ? 1.2 : gait === 'still' ? (v.crouched ? GAIT.vis.crouchStill : GAIT.vis.still) : GAIT.vis[gait];
        s.noise = boarding ? 6 : GAIT.noise[gait];
        // Büsche und Wald außerhalb des Zauns verstecken
        const land = this.terrain.landAt(v.position.x, v.position.z);
        if ((land === LAND.forest || land === LAND.scrub) && !this.base.inside(v.position.x, v.position.z)) {
          s.vis *= 0.35;
          s.hidden = true;
        }
        s.captureRadius = 1.8;
      }
      return s;
    }
    if (this.phase === 'startup' || (this.phase === 'jet' && v.onGround)) {
      s.kind = 'jet';
      s.vis = 1.6;
      s.noise = this.phase === 'startup' ? 120 + this.spool * 280 : 500;
      s.captureRadius = v.speed < 6 ? 5 : 0;
    }
    return s;
  }

  nearJet(p: THREE.Vector3) {
    return Math.hypot(p.x - this.base.migSpot.x, p.z - this.base.migSpot.z) < 9;
  }

  private onHomeRunway(p: THREE.Vector3) {
    const a = this.airfield;
    const dx = p.x - a.center.x;
    const dz = p.z - a.center.z;
    const along = Math.abs(dx * a.dir.x + dz * a.dir.z);
    const across = Math.abs(dx * a.side.x + dz * a.side.z);
    return along < a.length / 2 + 60 && across < 45;
  }

  /** Wohin der Pfeil zeigt */
  target(p: THREE.Vector3): THREE.Vector3 | undefined {
    switch (this.phase) {
      case 'aboard':
      case 'freefall':
        return this.base.center;
      case 'canopy':
      case 'foot':
        return this.base.inside(p.x, p.z) ? this.base.migSpot : this.base.hole;
      case 'jet':
        return this.airborne ? this.airfield.center : undefined;
      default:
        return undefined;
    }
  }

  /** Text für die Aktionstaste (oder null = gerade keine Aktion) */
  /** Großer Knopf am Handy: Symbol und Beschriftung, null = ausblenden */
  actionLabel(p: THREE.Vector3, agl: number): { icon: string; text: string } | null {
    if (this.phase === 'aboard') return this.green ? { icon: '⬇', text: 'Springen' } : null;
    if (this.phase === 'freefall') return { icon: '🪂', text: 'Schirm öffnen' };
    if (this.phase === 'canopy' && agl < FLARE_HEIGHT + 4) return { icon: '⏬', text: 'Abfangen: halten' };
    if (this.phase === 'foot' && this.nearJet(p)) return { icon: '✈', text: 'Einsteigen' };
    return null;
  }

  /** Zustand für die Einsatz-Anzeigen (statt Sätzen) */
  ops(v: VehiclePhysics, agl: number): OpsState {
    const along = this.alongToBase();
    const person = v instanceof PersonPhysics ? v : null;
    const inside = this.base.inside(v.position.x, v.position.z);
    const st: OpsState = {
      phase: this.phase,
      agl,
      vs: v.verticalSpeed,
      objective: '',
      light: null,
      baseKm: Math.max(0, along) / 1000,
      // gewählte Gangart (auch im Stehen)
      gait: person ? person.chosenGait : 'still',
      crouch: person?.crouched ?? false,
      progress: null,
      prompt: null,
      flare: false,
    };
    switch (this.phase) {
      case 'aboard':
        st.objective = 'Sprung über der Basis';
        st.light = this.green ? 'green' : along > WINDOW_BEFORE && this.hercS < LEG ? 'red' : 'turn';
        if (this.green) st.prompt = { key: 'E', text: 'Springen' };
        break;
      case 'freefall':
        st.objective = 'Landezone vor dem Zaun';
        st.prompt = { key: 'E', text: 'Schirm öffnen' };
        break;
      case 'canopy':
        st.objective = 'Landezone vor dem Zaun';
        st.flare = agl < FLARE_HEIGHT + 4;
        if (st.flare) st.prompt = { key: '↓ / E halten', text: 'Abfangen' };
        break;
      case 'foot':
        st.objective = inside ? 'MiG-29' : 'Loch im Zaun';
        if (this.nearJet(v.position)) st.prompt = { key: 'E', text: 'Einsteigen' };
        break;
      case 'boarding':
        st.objective = 'MiG-29';
        st.progress = { label: 'Einsteigen', value: this.boardTime / BOARD_TIME };
        break;
      case 'startup':
        st.objective = 'MiG-29';
        st.progress = { label: 'Triebwerke', value: this.spool };
        break;
      case 'jet':
        st.objective = this.airborne ? 'Unterwössen' : 'Start: abheben ab 190 km/h';
        break;
    }
    return st;
  }

  private rampWorld() {
    return this.tmp.copy(RAMP).applyQuaternion(this.herc.model.quaternion).add(this.hercPos);
  }

  /** Position der Hercules auf der Rennbahn-Schleife (s = Strecke in m) */
  private setHerc(s: number) {
    const turn = Math.PI * TURN_R;
    const total = 2 * LEG + 2 * turn;
    s = ((s % total) + total) % total;
    this.hercS = s;
    const b = this.base;
    const inbound = this.tmp.copy(b.dir).negate();
    const h0 = headingOf(inbound.x, inbound.z);
    const A = this.legA;
    const B = A.clone().addScaledVector(inbound, LEG);
    const y = b.center.y + HERC_HEIGHT;
    let heading: number;
    if (s < LEG) {
      this.hercPos.copy(A).addScaledVector(inbound, s);
      heading = h0;
    } else if (s < LEG + turn) {
      const th = (s - LEG) / TURN_R;
      const c = B.clone().addScaledVector(this.right, TURN_R);
      this.hercPos.copy(c).add(this.rotate(this.right.clone().multiplyScalar(-TURN_R), -th));
      heading = h0 - th;
    } else if (s < 2 * LEG + turn) {
      const back = B.clone().addScaledVector(this.right, 2 * TURN_R);
      this.hercPos.copy(back).addScaledVector(inbound, -(s - LEG - turn));
      heading = h0 - Math.PI;
    } else {
      const th = (s - 2 * LEG - turn) / TURN_R;
      const c = A.clone().addScaledVector(this.right, TURN_R);
      this.hercPos.copy(c).add(this.rotate(this.right.clone().multiplyScalar(TURN_R), -th));
      heading = h0 - Math.PI - th;
    }
    this.hercPos.y = y;
    this.hercHeading = heading;
    this.hercVel.set(-Math.sin(heading), 0, -Math.cos(heading)).multiplyScalar(HERC_SPEED);
    const m = this.herc.model;
    m.position.copy(this.hercPos);
    m.rotation.set(0, heading, 0);
    // in den Kurven leicht schräg
    if (s >= LEG && s < LEG + turn) m.rotateZ(-0.35);
    else if (s >= 2 * LEG + turn) m.rotateZ(-0.35);
  }

  /** Waagerechten Vektor um einen Kurswinkel drehen (wie die Blickrichtung) */
  private rotate(v: THREE.Vector3, d: number) {
    const c = Math.cos(d);
    const sn = Math.sin(d);
    return v.set(v.x * c + v.z * sn, 0, -v.x * sn + v.z * c);
  }
}
