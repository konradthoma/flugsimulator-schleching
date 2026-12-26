import * as THREE from 'three';
import type { Terrain } from '../world/terrain';
import type { Airfield } from '../world/airfield';
import { CASTLE, Castle } from '../world/castle';
import { EnergyDome } from '../world/energyDome';
import { Explosion } from '../world/effects';
import { findFlatSpot } from '../world/places';
import { glowTexture } from '../util/textures';
import type { Mission } from './missions';
import type { LaserTarget } from './laser';
import { Lander, Scout, Ufo } from './ufos';

/** Zeit, bis das Schloss fällt (s); jedes gelandete UFO lässt die Uhr um diesen Anteil schneller laufen */
export const CASTLE_TIME = 300;
const LANDED_RATE = 0.25;
/** So viel Zeit gewinnt das Schloss mit jedem Abschuss (s) */
export const KILL_BONUS = 10;
/** Landungen (s nach dem Start) und Flugzeit der Landeschiffe */
const LANDINGS = [90, 135, 180];
const DESCENT = 50;
/** Ist der Himmel leer, kommt die nächste Welle früher (nach dieser Pause) */
const EARLY_WAVE = 3;
/** Anflug der Landeschiffe: Abstand und Höhe am Anfang (m) */
const APPROACH = 5400;
const APPROACH_HEIGHT = 2100;

/** Schutzschild: Treffer, die es aushält; lädt sich nach einer Pause wieder auf */
export const SHIELD = 5;
const RECHARGE_DELAY = 6;
const RECHARGE_STEP = 1;

/** Plasmakugeln */
const BALL_SPEED = 300;
const BALL_LIFE = 4;
const BALL_HIT = 10;
const BALLS = 16;
/** Mindestpause zwischen zwei Schüssen aller Späher zusammen (s) */
const FIRE_PAUSE = 1.5;
const FIRE_MIN = 220;
const FIRE_MAX = 1300;

/** Vorbereitete Varianten: Himmelsrichtungen der drei Wellen (Grad) und Seite, von der die Späher kommen (x) */
const VARIANTS: { from: [number, number, number]; scouts: number }[] = [
  { from: [345, 75, 290], scouts: 2600 },
  { from: [80, 300, 10], scouts: 400 },
  { from: [295, 5, 85], scouts: 4200 },
];

export type InvasionEvent = 'wave' | 'landed' | 'hit' | 'down' | 'lost';

interface Ball {
  sprite: THREE.Sprite;
  velocity: THREE.Vector3;
  life: number;
}

/**
 * UFO-Invasion auf Schloss Herrenchiemsee: Wellen, Uhr, Schüsse und Schutzschild.
 * Gewonnen ist, wenn alle UFOs abgeschossen sind; verloren, wenn die Uhr abläuft.
 */
export class Invasion {
  readonly group = new THREE.Group();
  readonly mission: Mission;
  elapsed = 0;
  /** Restzeit des Schlosses (s) */
  clock = CASTLE_TIME;
  shield = SHIELD;
  /** nächste Variante; wechselt mit jedem Start */
  variant = 0;

  private scouts: Scout[];
  private landers: Lander[];
  private dome: EnergyDome;
  private balls: Ball[] = [];
  private booms = [new Explosion(), new Explosion(), new Explosion()];
  private nextBoom = 0;
  private alive: Ufo[] = [];
  private wave = 0;
  private emptyFor = 0;
  private sinceHit = 0;
  private fireIn = 0;
  private running = false;
  private directions = VARIANTS[0];
  private path = new THREE.Line3();
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private lastPlayer = new THREE.Vector3();

  constructor(
    private terrain: Terrain,
    private castle: Castle,
    airfield: Airfield,
  ) {
    const center = new THREE.Vector3(CASTLE.x, castle.floor, CASTLE.z);
    this.dome = new EnergyDome(center);
    this.scouts = [0, 1, 2, 3].map((i) => new Scout(i, Math.random));
    // Landeplätze rund um das Schloss: eben, trocken und außerhalb der Kuppel
    const roof = center.clone().setY(castle.floor + 30);
    this.landers = [0, 1, 2, 3, 4, 5].map((i) => {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const spot = findFlatSpot(terrain, center.x + Math.sin(a) * 165, center.z - Math.cos(a) * 165, 0, 45, 14, (p) => !terrain.isWater(p.x, p.z) && Math.hypot(p.x - center.x, p.z - center.z) > 128, 9);
      spot.y = terrain.surfaceAt(spot.x, spot.z) + 14;
      return new Lander(spot, roof);
    });
    const ballMat = new THREE.SpriteMaterial({ map: glowTexture('rgba(255,255,255,1)', 'rgba(120,255,140,0.8)'), color: '#8dff7a', blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    for (let i = 0; i < BALLS; i++) {
      const sprite = new THREE.Sprite(ballMat);
      sprite.scale.setScalar(20);
      sprite.visible = false;
      this.balls.push({ sprite, velocity: new THREE.Vector3(), life: 0 });
      this.group.add(sprite);
    }
    this.group.add(this.dome.group, ...this.scouts.map((s) => s.group), ...this.landers.flatMap((l) => [l.group, l.ray]), ...this.booms.map((b) => b.group));
    this.group.visible = false;
    this.mission = {
      id: 'invasion',
      name: '👽 Alarmstart Herrenchiemsee',
      description:
        'UFOs greifen Schloss Herrenchiemsee an und wollen dort einen Stützpunkt errichten! Starte in Unterwössen mit dem Sturmfalken und schieß alle 10 mit der Laserkanone ab, bevor das Schloss fällt.',
      reward: 300,
      provided: {
        tag: '⚡ Sturmfalke mit Laser',
        start: `Los geht's – Alarmstart! 🚨`,
        hint: (touch) => `⚡ Der Sturmfalke wird gestellt. Beim ersten Sieg gehört er dir!<br />
          👽 Vier kleine <b>Späher</b> schießen auf dich: Bevor sie einen Haken schlagen, blinken sie rot. Dein Schild hält ${SHIELD} Treffer aus und lädt sich nach ${RECHARGE_DELAY} Sekunden ohne Treffer wieder auf.<br />
          🛸 Sechs große <b>Landeschiffe</b> (▼) fliegen zum Schloss. Jedes gelandete lässt die Uhr schneller laufen, bis du es abschießt. Jeder Abschuss bringt ${KILL_BONUS} Sekunden.<br />
          ${touch ? '⚡ halten = feuern. Mit weniger Gas fliegst du engere Kurven.' : 'Leertaste oder F halten = feuern. Mit weniger Gas fliegst du engere Kurven. Neustart mit der Leertaste geht erst nach dem Ende.'}<br />
          🎯 Zum Üben gibt es den „Erprobungsflug Sturmfalke“.`,
      },
      start: { position: airfield.threshold, heading: airfield.heading, onGround: true },
      steps: [],
    };
  }

  get total() {
    return this.scouts.length + this.landers.length;
  }

  /** Noch nicht abgeschossene UFOs, auch die, die erst kommen */
  get left() {
    let n = this.alive.length;
    for (let w = this.wave; w < LANDINGS.length; w++) n += w === 0 ? this.scouts.length + 2 : 2;
    return n;
  }

  get landed() {
    return this.alive.reduce((n, u) => n + (u instanceof Lander && u.landed ? 1 : 0), 0);
  }

  /** So schnell läuft die Uhr gerade (1 = normal) */
  get rate() {
    return 1 + this.landed * LANDED_RATE;
  }

  get targets(): readonly LaserTarget[] {
    return this.alive;
  }

  /** Wohin der Pfeil oben zeigt: gelandete UFOs zuerst, dann Landeschiffe, dann Späher; ohne UFO zum Schloss */
  goal(p: THREE.Vector3): THREE.Vector3 {
    let best: Ufo | undefined;
    for (const u of this.alive) if (!best || u.rank < best.rank || (u.rank === best.rank && u.position.distanceToSquared(p) < best.position.distanceToSquared(p))) best = u;
    return best?.position ?? this.castle.center;
  }

  begin() {
    this.stop();
    this.directions = VARIANTS[this.variant % VARIANTS.length];
    this.variant++;
    this.elapsed = 0;
    this.clock = CASTLE_TIME;
    this.shield = SHIELD;
    this.wave = 0;
    this.emptyFor = 0;
    this.sinceHit = 0;
    this.fireIn = 3;
    this.running = true;
    this.lastPlayer.set(0, 0, 0);
    this.group.visible = true;
  }

  stop() {
    this.running = false;
    this.alive = [];
    for (const u of [...this.scouts, ...this.landers]) u.group.visible = false;
    for (const l of this.landers) l.ray.visible = false;
    for (const b of this.balls) this.clearBall(b);
    for (const b of this.booms) b.group.visible = false;
    this.dome.set(0);
    this.group.visible = false;
  }

  /** Gewonnen: Kuppel und Kugeln verschwinden, die letzte Explosion läuft zu Ende */
  win() {
    this.running = false;
    for (const b of this.balls) this.clearBall(b);
    this.dome.set(0);
  }

  private clearBall(b: Ball) {
    b.life = 0;
    b.sprite.visible = false;
  }

  /** Nächste Welle: zwei Landeschiffe aus einer Richtung, beim ersten Mal auch die Späher */
  private spawnWave() {
    const w = this.wave++;
    const a = THREE.MathUtils.degToRad(this.directions.from[w]);
    for (let i = 0; i < 2; i++) {
      const l = this.landers[w * 2 + i];
      const side = (i ? 1 : -1) * 190;
      const from = this.tmp.set(CASTLE.x + Math.sin(a) * APPROACH + Math.cos(a) * side, 0, CASTLE.z - Math.cos(a) * APPROACH + Math.sin(a) * side);
      from.y = this.castle.floor + APPROACH_HEIGHT + i * 120;
      // das zweite Schiff landet etwas später
      l.spawn(from, DESCENT + i * 3);
      this.alive.push(l);
    }
    if (w === 0) {
      this.scouts.forEach((s, i) => {
        const x = this.directions.scouts + (i - 1.5) * 220;
        const z = -13200 - (i % 2) * 200;
        s.spawn(this.tmp.set(x, this.terrain.surfaceAt(x, z) + 520 + i * 40, z));
        this.alive.push(s);
      });
    }
  }

  /** Ein Schritt; events: was in diesem Schritt passiert ist */
  update(dt: number, from: THREE.Vector3, player: THREE.Vector3, forward: THREE.Vector3, velocity: THREE.Vector3, airborne: boolean, events: InvasionEvent[]) {
    this.lastPlayer.copy(player);
    this.elapsed += dt;

    // Wellen: nach Plan oder früher, wenn schon alles abgeschossen ist
    this.emptyFor = this.wave > 0 && this.alive.length === 0 ? this.emptyFor + dt : 0;
    if (this.wave < LANDINGS.length && (this.elapsed >= LANDINGS[this.wave] - DESCENT || this.emptyFor > EARLY_WAVE)) {
      this.spawnWave();
      events.push('wave');
    }

    this.moveUfos(dt, player, forward, events);

    // Uhr und Kuppel
    this.clock = Math.max(0, this.clock - dt * this.rate);
    this.dome.set(1 - this.clock / CASTLE_TIME);
    if (this.clock <= 0) {
      this.running = false;
      for (const b of this.balls) this.clearBall(b);
      events.push('lost');
      return;
    }

    // Schild
    this.sinceHit += dt;
    if (this.shield < SHIELD && this.sinceHit > RECHARGE_DELAY) {
      this.shield++;
      this.sinceHit -= RECHARGE_STEP;
    }
    if (airborne) this.shoot(dt, player, velocity);
    this.moveBalls(dt, from, player, events);
  }

  private moveUfos(dt: number, player: THREE.Vector3, forward: THREE.Vector3, events: InvasionEvent[] | null) {
    for (const u of this.alive) {
      if (u instanceof Scout) u.update(dt, this.terrain, player, forward);
      else if (u instanceof Lander && u.update(dt)) events?.push('landed');
    }
  }

  /** Die Späher schießen abwechselnd, mit Vorhalt und etwas Streuung: Wer kurvt, wird kaum getroffen */
  private shoot(dt: number, player: THREE.Vector3, velocity: THREE.Vector3) {
    this.fireIn -= dt;
    if (this.fireIn > 0) return;
    const ready = this.alive.filter((u) => {
      const d = u.position.distanceTo(player);
      return u instanceof Scout && d > FIRE_MIN && d < FIRE_MAX;
    });
    const ball = this.balls.find((b) => b.life <= 0);
    if (!ready.length || !ball) return;
    const s = ready[Math.floor(Math.random() * ready.length)];
    // Treffpunkt: Abstand und Geschwindigkeit des Jets gegen die der Kugel
    const rel = this.tmp.subVectors(player, s.position);
    const a = velocity.lengthSq() - BALL_SPEED * BALL_SPEED;
    const b = 2 * rel.dot(velocity);
    const c = rel.lengthSq();
    let t = rel.length() / BALL_SPEED;
    const disc = b * b - 4 * a * c;
    if (Math.abs(a) > 1 && disc >= 0) {
      const roots = [(-b - Math.sqrt(disc)) / (2 * a), (-b + Math.sqrt(disc)) / (2 * a)].filter((x) => x > 0);
      if (roots.length) t = Math.min(...roots);
    }
    // kommt die Kugel nicht an, gleich wieder versuchen (vielleicht mit einem anderen Späher)
    if (t > BALL_LIFE) {
      this.fireIn = 0.2;
      return;
    }
    this.fireIn = FIRE_PAUSE + Math.random() * 0.8;
    const spread = () => (Math.random() - 0.5) * 24;
    const aim = this.tmp2.copy(player).addScaledVector(velocity, t);
    aim.x += spread();
    aim.y += spread();
    aim.z += spread();
    ball.life = BALL_LIFE;
    ball.sprite.visible = true;
    ball.sprite.position.copy(s.position);
    ball.velocity.subVectors(aim, s.position).normalize().multiplyScalar(BALL_SPEED);
  }

  private moveBalls(dt: number, from: THREE.Vector3, player: THREE.Vector3, events: InvasionEvent[]) {
    for (const b of this.balls) {
      if (b.life <= 0) continue;
      b.life -= dt;
      const p = b.sprite.position;
      // Weg der Kugel relativ zum Jet, damit bei hohem Tempo nichts durchrutscht
      this.path.start.subVectors(p, from);
      p.addScaledVector(b.velocity, dt);
      this.path.end.subVectors(p, player);
      const hit = this.path.closestPointToPoint(ORIGIN, true, this.tmp).length() < BALL_HIT;
      if (hit) {
        this.sinceHit = 0;
        if (this.shield > 0) {
          this.shield--;
          events.push('hit');
        } else events.push('down');
      }
      if (hit || b.life <= 0 || p.y < this.terrain.surfaceAt(p.x, p.z)) this.clearBall(b);
    }
  }

  /** Zusammenstoß mit einem UFO auf dem Weg from → to? */
  collides(from: THREE.Vector3, to: THREE.Vector3): boolean {
    this.path.set(from, to);
    return this.alive.some((u) => this.path.closestPointToPoint(u.position, true, this.tmp).distanceTo(u.position) < u.radius * 0.8 + 4);
  }

  /** Abgeschossenes UFO entfernen; Rückgabe: wie viele noch übrig sind (auch künftige) */
  destroy(t: LaserTarget): number {
    const i = this.alive.findIndex((u) => u === t);
    if (i >= 0) {
      const u = this.alive.splice(i, 1)[0];
      this.clock = Math.min(CASTLE_TIME, this.clock + KILL_BONUS);
      u.group.visible = false;
      if (u instanceof Lander) u.ray.visible = false;
      const boom = this.booms[this.nextBoom++ % this.booms.length];
      boom.group.scale.setScalar(u.radius / 8);
      boom.trigger(u.position);
    }
    return this.left;
  }

  /** Effekte, auch nach dem Ende: Explosionen, Kuppel, und die UFOs bleiben nach einer Niederlage in Bewegung */
  tick(dt: number, forward: THREE.Vector3) {
    if (!this.group.visible) return;
    for (const b of this.booms) b.update(dt);
    this.dome.update(dt);
    if (!this.running && this.alive.length) this.moveUfos(dt, this.lastPlayer, forward, null);
  }
}

const ORIGIN = new THREE.Vector3();
