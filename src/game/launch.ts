import * as THREE from 'three';
import { Terrain } from '../world/terrain';
import { Airfield } from '../world/airfield';
import { GliderPhysics } from '../physics/gliderPhysics';
import { getPlane } from '../vehicles/plane';
import { VehicleControls, VehicleModel } from '../vehicles/vehicle';

export type LaunchKind = 'winch' | 'aerotow';

export type LaunchEvent = { type: 'released'; text: string } | { type: 'broken'; text: string } | { type: 'info'; text: string };

const G = 9.81;
const UP = new THREE.Vector3(0, 1, 0);
/** Länge des Schleppseils hinter dem Motorflugzeug (m) */
const TOW_ROPE = 48;
/** Höhe über dem Flugplatz, in der das Schleppflugzeug ausklinken lässt (m) */
const TOW_HEIGHT = 650;
const ROPE_POINTS = 16;

type Phase = 'idle' | 'ready' | 'towing' | 'after';

const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/**
 * Start für das Segelflugzeug:
 * - Windenstart: Eine Seilwinde am Ende des Platzes zieht das Seil mit bis zu 2 g ein.
 *   Nach dem Abheben steil hochziehen; oben klinkt das Seil von selbst aus.
 * - Flugzeugschlepp: Ein Motorflugzeug zieht den Segler an einem 48-m-Seil auf 650 m.
 *   Hinter dem Schleppflugzeug bleiben – zu hoch oder zu weit seitlich klinkt der Schlepppilot aus.
 */
export class Launch {
  readonly group = new THREE.Group();
  kind: LaunchKind = 'winch';
  phase: Phase = 'idle';
  /** Höhe beim Ausklinken über dem Platz */
  releaseHeight = 0;

  private winch: THREE.Group;
  private winchPos = new THREE.Vector3();
  private tug: VehicleModel;
  private rope: THREE.Line;
  private ropeGeo: THREE.BufferGeometry;
  private ropeEnd = new THREE.Vector3();
  private chute: THREE.Mesh;

  // Schleppflugzeug
  readonly tugPos = new THREE.Vector3();
  private tugHeading = 0;
  private tugSpeed = 0;
  private tugVs = 0;
  private tugBank = 0;
  private tugOnGround = true;
  private tugTime = 0;
  private tugTarget = new THREE.Vector3();
  private tugFwd = new THREE.Vector3();
  private tugVel = new THREE.Vector3();
  private signalTime = 0;

  private phaseTime = 0;
  private tension = 0;
  private overload = 0;
  private badPosition = 0;
  private steepTime = 0;
  private hook = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private tmpE = new THREE.Euler();
  private status = '';

  constructor(
    private terrain: Terrain,
    private airfield: Airfield,
  ) {
    // Seilwinde: kleiner Lastwagen mit Seiltrommel, hinter dem Ende der Bahn
    this.winchPos.copy(airfield.center).addScaledVector(airfield.dir, airfield.length / 2 + 480);
    this.winchPos.y = terrain.heightAt(this.winchPos.x, this.winchPos.z);
    this.winch = this.buildWinch();
    this.winch.position.copy(this.winchPos);
    this.winch.rotation.y = airfield.heading;
    this.group.add(this.winch);

    this.tug = getPlane('piccolo').build();
    this.tug.model.visible = false;
    this.group.add(this.tug.model);

    this.ropeGeo = new THREE.BufferGeometry();
    this.ropeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ROPE_POINTS * 3), 3));
    this.rope = new THREE.Line(this.ropeGeo, new THREE.LineBasicMaterial({ color: '#f2e9c9' }));
    this.rope.frustumCulled = false;
    this.rope.visible = false;
    this.group.add(this.rope);

    // kleiner Bremsschirm am Seilende (Windenstart)
    this.chute = new THREE.Mesh(new THREE.SphereGeometry(1.2, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#ff5a1f', side: THREE.DoubleSide }));
    this.chute.visible = false;
    this.group.add(this.chute);
  }

  private buildWinch() {
    const g = new THREE.Group();
    const body = new THREE.MeshStandardMaterial({ color: '#2f6e3b', roughness: 0.8, flatShading: true });
    const dark = new THREE.MeshStandardMaterial({ color: '#2a2a2a', roughness: 0.9, flatShading: true });
    const glass = new THREE.MeshStandardMaterial({ color: '#28394a', roughness: 0.2 });
    g.add(new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.2, 7).translate(0, 1.2, 0), body));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.8, 2.2).translate(0, 2.6, 2.2), body)); // Fahrerhaus (zur Bahn hin hinten)
    g.add(new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.8, 0.1).translate(0, 2.9, 3.31), glass));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 2.2, 14).rotateZ(Math.PI / 2).translate(0, 2.4, -1.3), dark)); // Trommel
    for (const z of [-2.5, 2.5]) for (const x of [-1.2, 1.2]) g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.4, 10).rotateZ(Math.PI / 2).translate(x, 0.5, z), dark));
    return g;
  }

  get towing() {
    return this.phase === 'ready' || this.phase === 'towing';
  }

  /** Motor des Schleppflugzeugs (für das Geräusch), 0 = aus */
  get tugThrottle() {
    if (this.kind !== 'aerotow' || this.phase === 'idle') return 0;
    return this.phase === 'after' ? 0.35 : 1;
  }

  get tugDistance() {
    return this.tugPos.distanceTo(this.hook);
  }

  /** Startet den Schlepp; das Segelflugzeug steht schon am Anfang der Bahn. */
  begin(kind: LaunchKind, glider: GliderPhysics, target: THREE.Vector3 | null) {
    this.kind = kind;
    this.phase = 'ready';
    this.phaseTime = 0;
    this.overload = this.badPosition = this.steepTime = 0;
    this.tension = 0;
    this.releaseHeight = 0;
    this.chute.visible = false;
    this.rope.visible = true;
    this.winch.visible = true;
    this.tug.model.visible = kind === 'aerotow';
    glider.towAccel.set(0, 0, 0);
    if (kind === 'aerotow') {
      this.tugHeading = this.airfield.heading;
      this.tugFwd.set(-Math.sin(this.tugHeading), 0, -Math.cos(this.tugHeading));
      this.tugPos.copy(glider.position).addScaledVector(this.tugFwd, TOW_ROPE + 7);
      this.tugPos.y = this.terrain.heightAt(this.tugPos.x, this.tugPos.z) + 1.4;
      this.tugSpeed = this.tugVs = this.tugBank = this.tugTime = this.signalTime = 0;
      this.tugOnGround = true;
      // Schlepp in Richtung der Berge bzw. zur nächsten guten Thermik
      this.tugTarget.copy(target ?? new THREE.Vector3(854, 0, -3183));
      this.syncTug(0);
    }
    this.status = kind === 'winch' ? 'Seil wird straff gezogen …' : 'Seil straff – das Schleppflugzeug gibt gleich Gas';
    this.updateHook(glider);
    this.drawRope(glider);
  }

  /** Alles wegräumen (neuer Flug ohne Schlepp) */
  stop() {
    this.phase = 'idle';
    this.rope.visible = false;
    this.chute.visible = false;
    this.tug.model.visible = false;
    this.status = '';
  }

  /** Seil vom Piloten aus ausklinken */
  release(glider: GliderPhysics): LaunchEvent | null {
    if (!this.towing) return null;
    return this.detach(glider, 'released', glider.onGround ? 'Ausgeklinkt (noch am Boden)' : `Ausgeklinkt in ${Math.round(this.heightAboveField(glider))} m ✂`);
  }

  private heightAboveField(glider: GliderPhysics) {
    return glider.position.y - this.airfield.center.y;
  }

  private detach(glider: GliderPhysics, type: 'released' | 'broken', text: string): LaunchEvent {
    this.phase = 'after';
    this.phaseTime = 0;
    this.releaseHeight = this.heightAboveField(glider);
    glider.towAccel.set(0, 0, 0);
    this.ropeEnd.copy(this.hook);
    this.status = '';
    return { type, text };
  }

  statusText(): string {
    return this.status;
  }

  private updateHook(glider: GliderPhysics) {
    glider.getForward(this.fwd);
    this.hook.copy(glider.position).addScaledVector(this.fwd, 2.4).y -= 0.25;
  }

  /**
   * Ein Simulationsschritt: setzt den Seilzug am Segler und hilft (mit Flughilfe) beim Steuern.
   * Muss vor glider.update() aufgerufen werden.
   */
  update(dt: number, glider: GliderPhysics, c: VehicleControls, agl: number): LaunchEvent | null {
    if (this.phase === 'idle') return null;
    this.phaseTime += dt;
    this.updateHook(glider);
    let event: LaunchEvent | null = null;

    if (this.phase === 'after') {
      this.afterRelease(dt);
    } else if (this.kind === 'winch') {
      event = this.updateWinch(dt, glider, c, agl);
    } else {
      event = this.updateAerotow(dt, glider, c, agl);
    }
    this.drawRope(glider);
    return event;
  }

  // ---------- Windenstart ----------
  private updateWinch(dt: number, glider: GliderPhysics, c: VehicleControls, agl: number): LaunchEvent | null {
    const ropeVec = this.winchPos.clone().setY(this.winchPos.y + 2.4).sub(this.hook);
    const d = ropeVec.length();
    const dir = ropeVec.divideScalar(Math.max(d, 0.1));
    const elev = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(-dir.y, -1, 1)));
    glider.getForward(this.fwd);
    const dot = dir.dot(this.fwd);

    if (this.phase === 'ready') {
      glider.towAccel.set(0, 0, 0);
      if (this.phaseTime < 2.2) {
        this.status = this.phaseTime < 1.2 ? 'Seil straff …' : 'Fertig … Los! 🪝';
        return null;
      }
      this.phase = 'towing';
      this.phaseTime = 0;
    }

    // Windenfahrer: zieht so, dass der Segler etwa 105 km/h fliegt
    const target = 29;
    const want = (target - glider.speed) * 2.5 + G * Math.max(0, this.fwd.y) + 1.2;
    let T = THREE.MathUtils.clamp(want / Math.max(dot, 0.3), 0, 2.2 * G);
    if (glider.onGround) T = Math.min(T, 0.95 * G);
    // oben nimmt der Windenfahrer das Gas weg
    T *= 1 - THREE.MathUtils.smoothstep(elev, 55, 75);
    this.tension = T;
    glider.towAccel.copy(dir).multiplyScalar(T);

    // Sollbruchstelle: zu steil zu früh gezogen oder viel zu schnell
    if (!glider.onGround && elev < 40 && want / Math.max(dot, 0.3) > 2.6 * G) this.overload += dt;
    else this.overload = Math.max(0, this.overload - dt);
    if (this.overload > 0.8) return this.detach(glider, 'broken', 'Sollbruchstelle gerissen – zu steil gezogen! Geradeaus landen!');
    if (glider.speed > 42) return this.detach(glider, 'broken', 'Sollbruchstelle gerissen – zu schnell! Nase hoch!');

    // Rückfallsicherung: oben klinkt das Seil von selbst aus
    if (!glider.onGround && dot < 0.1) this.steepTime += dt;
    else this.steepTime = 0;
    if (elev > 72 || this.steepTime > 0.8 || d < 25) {
      return this.detach(glider, 'released', `Ausgeklinkt in ${Math.round(this.heightAboveField(glider))} m – jetzt Thermik suchen! ☁`);
    }

    // Flughilfe: abheben, steil steigen, Flügel gerade, auf die Winde zu
    if (c.assist) {
      const bearing = Math.atan2(-dir.x, -dir.z);
      const err = angleDiff(bearing, this.headingRad(glider));
      if (glider.onGround) {
        if (c.pitch === 0) c.pitch = glider.speed > glider.stats.stallSpeed * 0.95 ? 0.7 : 0;
        if (c.roll === 0 && c.yaw === 0) c.yaw = THREE.MathUtils.clamp(-err * 3, -1, 1);
      } else {
        if (c.pitch === 0) {
          const climb = THREE.MathUtils.degToRad(38) * THREE.MathUtils.smoothstep(agl, 6, 80) * (1 - THREE.MathUtils.smoothstep(elev, 50, 70));
          c.pitch = THREE.MathUtils.clamp((Math.max(0.1, climb) - glider.pitchAngle) * 2.5, -1, 1);
        }
        if (c.roll === 0) c.roll = THREE.MathUtils.clamp((THREE.MathUtils.clamp(-err * 1.2, -0.2, 0.2) - glider.bank) * 2, -1, 1);
      }
    }
    this.status = glider.onGround
      ? `Winde zieht · ${Math.round(glider.speed * 3.6)} km/h`
      : `Windenstart · Seilzug ${(T / G).toFixed(1).replace('.', ',')} g · ${agl < 60 ? 'jetzt hochziehen!' : 'steil steigen'}`;
    return null;
  }

  private headingRad(glider: GliderPhysics) {
    glider.getForward(this.fwd);
    return Math.atan2(-this.fwd.x, -this.fwd.z);
  }

  // ---------- Flugzeugschlepp ----------
  private updateAerotow(dt: number, glider: GliderPhysics, c: VehicleControls, agl: number): LaunchEvent | null {
    if (this.phase === 'ready') {
      glider.towAccel.set(0, 0, 0);
      if (this.phaseTime < 2.5) {
        this.status = this.phaseTime < 1.3 ? 'Seil straff …' : 'Fertig … Los! 🛩';
        return null;
      }
      this.phase = 'towing';
      this.phaseTime = 0;
    }
    this.flyTug(dt);

    const tail = this.tmp.copy(this.tugPos).addScaledVector(this.tugFwd, -5.2);
    tail.y += 0.3;
    const ropeVec = tail.clone().sub(this.hook);
    const d = ropeVec.length();
    const dir = ropeVec.divideScalar(Math.max(d, 0.1));
    glider.getForward(this.fwd);
    const gliderVel = this.fwd.clone().multiplyScalar(glider.speed);
    const separating = this.tugVel.clone().sub(gliderVel).dot(dir);
    let T = 0;
    if (d > TOW_ROPE) T = 1.8 * (d - TOW_ROPE) + 1.4 * Math.max(0, separating);
    if (T > 30) return this.detach(glider, 'broken', 'Seil gerissen – es war durchgehangen und hat geruckt!');
    T = Math.min(T, 18);
    this.tension = T;
    glider.towAccel.copy(dir).multiplyScalar(T);

    // Position hinter dem Schleppflugzeug prüfen
    const dy = glider.position.y - this.tugPos.y;
    const behind = this.tugFwd.clone().negate();
    const side = Math.abs(Math.asin(THREE.MathUtils.clamp(behind.clone().cross(dir.clone().negate()).y, -1, 1)));
    const tugLow = this.tugOnGround || this.tugPos.y - this.terrain.heightAt(this.tugPos.x, this.tugPos.z) < 40;
    const tooHigh = !glider.onGround && dy > (tugLow ? 12 : 30);
    const tooLow = !this.tugOnGround && dy < -30;
    const tooWide = !glider.onGround && side > 0.75;
    if (tooHigh || tooLow || tooWide) this.badPosition += dt;
    else this.badPosition = Math.max(0, this.badPosition - dt);
    if (this.badPosition > (tugLow ? 0.5 : 2.5)) {
      const why = tooHigh ? 'du warst zu hoch' : tooLow ? 'du warst zu tief' : 'du warst zu weit seitlich';
      return this.detach(glider, 'broken', `Der Schlepppilot hat ausgeklinkt – ${why}!`);
    }

    // Schlepphöhe erreicht: Schleppflugzeug wackelt mit den Flügeln
    const height = this.heightAboveField(glider);
    if (height > TOW_HEIGHT) {
      this.signalTime += dt;
      if (this.signalTime > 25) return this.detach(glider, 'released', `Der Schlepppilot hat ausgeklinkt (${Math.round(height)} m)`);
    }

    // Flughilfe: hinter und knapp über dem Schleppflugzeug bleiben
    if (c.assist) {
      const bearing = Math.atan2(-dir.x, -dir.z);
      const err = angleDiff(bearing, this.headingRad(glider));
      if (glider.onGround) {
        if (c.pitch === 0) c.pitch = glider.speed > glider.stats.stallSpeed ? 0.5 : 0;
        if (c.roll === 0 && c.yaw === 0) c.yaw = THREE.MathUtils.clamp(-err * 3, -1, 1);
      } else {
        if (c.pitch === 0) {
          const wantY = this.tugPos.y + (this.tugOnGround ? 2 - (this.tugPos.y - glider.position.y) : 3);
          const tugPitch = Math.atan2(this.tugVs, Math.max(this.tugSpeed, 1));
          const desired = THREE.MathUtils.clamp(tugPitch + (wantY - glider.position.y) * 0.015 - (glider.verticalSpeed - this.tugVs) * 0.04, -0.25, 0.35);
          c.pitch = THREE.MathUtils.clamp((desired - glider.pitchAngle) * 3, -1, 1);
        }
        if (c.roll === 0) {
          const bank = THREE.MathUtils.clamp(-err * 2.2 + this.tugBank, -0.55, 0.55);
          c.roll = THREE.MathUtils.clamp((bank - glider.bank) * 2.5, -1, 1);
        }
      }
    }
    if (height > TOW_HEIGHT) this.status = `Schlepphöhe erreicht – klink jetzt aus! ${Math.max(0, Math.ceil(25 - this.signalTime))}`;
    else if (this.tugOnGround) this.status = glider.onGround ? 'Schlepp rollt – Flügel waagerecht halten' : 'Knapp über dem Boden bleiben, bis das Schleppflugzeug abhebt!';
    else this.status = `Im Schlepp · ${Math.round(height)} von ${TOW_HEIGHT} m · ${dy > 15 ? 'zu hoch!' : dy < -15 ? 'zu tief!' : 'gute Position'}`;
    void agl;
    return null;
  }

  /** Das Schleppflugzeug fliegt von selbst: Startlauf, Steigflug, Kurs zum Ziel, Geländeabstand. */
  private flyTug(dt: number) {
    const t = this.terrain;
    this.tugTime += dt;
    const ground = t.heightAt(this.tugPos.x, this.tugPos.z);
    let turn = 0;
    if (this.tugOnGround) {
      this.tugSpeed += 2.1 * dt;
      this.tugVs = 0;
      this.tugPos.y = ground + 1.4;
      if (this.tugSpeed > 27) this.tugOnGround = false;
    } else {
      this.tugSpeed += (31 - this.tugSpeed) * Math.min(1, dt * 0.5);
      // Kurs: erst geradeaus, dann zum Ziel; nach dem Ausklinken zurück und runter
      let wantHeading = this.tugHeading;
      if (this.tugTime > 40) {
        const toTarget = Math.atan2(-(this.tugTarget.x - this.tugPos.x), -(this.tugTarget.z - this.tugPos.z));
        const dist = Math.hypot(this.tugTarget.x - this.tugPos.x, this.tugTarget.z - this.tugPos.z);
        wantHeading = dist > 700 ? toTarget : this.tugHeading + 0.3; // am Ziel kreisen
      }
      // Gelände voraus? Ausweichen und steigen
      const ahead = (dist: number, h: number) => t.heightAt(this.tugPos.x - Math.sin(h) * dist, this.tugPos.z - Math.cos(h) * dist);
      let need = 0;
      for (const k of [300, 600, 1000]) need = Math.max(need, ahead(k, this.tugHeading) + 180 - this.tugPos.y);
      if (need > 0) {
        const left = ahead(700, this.tugHeading + 0.6);
        const right = ahead(700, this.tugHeading - 0.6);
        wantHeading = this.tugHeading + (left < right ? 0.8 : -0.8);
      }
      turn = THREE.MathUtils.clamp(angleDiff(wantHeading, this.tugHeading), -1, 1);
      const vsTarget = this.phase === 'after' ? -5 : need > 0 ? 4.5 : 3.6;
      this.tugVs += (vsTarget - this.tugVs) * Math.min(1, dt * 0.8);
      this.tugPos.y += this.tugVs * dt;
      this.tugPos.y = Math.max(this.tugPos.y, ground + 1.4);
    }
    const rate = turn * 0.09; // ca. 5°/s bei voller Kurve
    this.tugHeading += rate * dt;
    // Flügelwackeln als Zeichen zum Ausklinken
    const wiggle = this.signalTime > 0 && this.phase === 'towing' ? Math.sin(this.signalTime * 6) * 0.35 : 0;
    this.tugBank += (Math.atan((rate * this.tugSpeed) / G) * -1 + wiggle - this.tugBank) * Math.min(1, dt * 2);
    this.tugFwd.set(-Math.sin(this.tugHeading), 0, -Math.cos(this.tugHeading));
    this.tugPos.addScaledVector(this.tugFwd, this.tugSpeed * dt);
    this.tugVel.copy(this.tugFwd).multiplyScalar(this.tugSpeed).y = this.tugVs;
    this.syncTug(dt);
  }

  private syncTug(dt: number) {
    const m = this.tug.model;
    m.position.copy(this.tugPos);
    const pitch = Math.atan2(this.tugVs, Math.max(this.tugSpeed, 1));
    this.tmpE.set(pitch, this.tugHeading, -this.tugBank, 'YXZ');
    m.quaternion.setFromEuler(this.tmpE);
    if (this.tug.propeller) this.tug.propeller.rotation.z += dt * (this.tugThrottle * 60 + 10);
  }

  private afterRelease(dt: number) {
    if (this.kind === 'aerotow') {
      // Schleppflugzeug dreht ab und sinkt zurück zum Platz
      if (this.phaseTime < 1) this.tugTarget.copy(this.airfield.center);
      this.flyTug(dt);
      if (this.phaseTime > 100) this.tug.model.visible = false;
    } else {
      // Seilende fällt am Fallschirm, die Winde holt das Seil ein
      const toWinch = this.tmp.copy(this.winchPos).sub(this.ropeEnd).setY(0);
      const dist = toWinch.length();
      if (dist > 3) this.ropeEnd.addScaledVector(toWinch.normalize(), Math.min(dist, 14 * dt));
      const ground = this.terrain.heightAt(this.ropeEnd.x, this.ropeEnd.z) + 0.5;
      this.ropeEnd.y = Math.max(ground, this.ropeEnd.y - 5 * dt);
      this.chute.visible = this.ropeEnd.y > ground + 1;
      this.chute.position.copy(this.ropeEnd).y += 3;
      if (dist < 4) {
        this.rope.visible = false;
        this.chute.visible = false;
      }
    }
  }

  /** Seil mit Durchhang zeichnen */
  private drawRope(glider: GliderPhysics) {
    const arr = (this.ropeGeo.attributes.position as THREE.BufferAttribute).array as Float32Array;
    let a: THREE.Vector3;
    let b: THREE.Vector3;
    let sagScale: number;
    if (this.kind === 'winch') {
      a = this.phase === 'after' ? this.ropeEnd : this.hook;
      b = this.winchPos.clone().setY(this.winchPos.y + 2.4);
      sagScale = this.phase === 'after' ? 0 : 1 - Math.min(1, this.tension / (0.6 * G));
    } else {
      b = this.tugPos.clone().addScaledVector(this.tugFwd, -5.2);
      if (this.phase === 'after') {
        // Seil hängt hinter dem Schleppflugzeug herab
        a = b.clone().addScaledVector(this.tugFwd, -TOW_ROPE * 0.8);
        a.y -= TOW_ROPE * 0.55;
        sagScale = 0.3;
      } else {
        a = this.hook;
        sagScale = 1 - Math.min(1, this.tension / 3);
      }
    }
    const d = a.distanceTo(b);
    for (let i = 0; i < ROPE_POINTS; i++) {
      const k = i / (ROPE_POINTS - 1);
      const p = this.tmp.copy(a).lerp(b, k);
      p.y -= sagScale * d * 0.06 * 4 * k * (1 - k);
      if (this.kind === 'winch') p.y = Math.max(p.y, this.terrain.heightAt(p.x, p.z) + 0.3);
      arr[i * 3] = p.x;
      arr[i * 3 + 1] = p.y;
      arr[i * 3 + 2] = p.z;
    }
    this.ropeGeo.attributes.position.needsUpdate = true;
    void glider;
    void UP;
  }
}
