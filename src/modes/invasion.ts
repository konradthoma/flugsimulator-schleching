import * as THREE from 'three';
import { InvasionEvent, KILL_BONUS, SHIELD } from '../game/invasion';
import { STURMFALKE } from '../vehicles/plane';
import { fade, LaserFlightMode } from './laserFlight';
import type { ModeCtx } from './mode';
import { missionStart } from './stepMission';

/** So lange stehen Durchsagen im Bild (s Spielzeit) */
const NOTE_TIME = 3.5;
/** In den letzten Sekunden tickt die Uhr hörbar */
const TICKING = 15;

/** Alarmstart Herrenchiemsee: UFOs abschießen, bevor das Schloss fällt */
export class InvasionMode extends LaserFlightMode {
  readonly id = 'invasion';
  /** Durchsage unten im Bild */
  private note = '';
  private noteFor = 0;
  private events: InvasionEvent[] = [];
  private forward = new THREE.Vector3();
  private lastSecond = 0;

  private get invasion() {
    return this.ctx.world.invasion;
  }

  protected targets() {
    return this.invasion.targets;
  }

  protected override shield() {
    // am Boden steht dort der Starthinweis
    return this.ctx.vehicle.onGround ? null : { left: this.invasion.shield, max: SHIELD };
  }

  private say(text: string) {
    this.note = text;
    this.noteFor = NOTE_TIME;
  }

  begin(ctx: ModeCtx) {
    this.laser.stop();
    this.invasion.begin();
    ctx.world.alarm.active = true;
    this.note = '';
    this.noteFor = 0;
    this.lastSecond = 0;
    missionStart(ctx, ctx.mission!);
  }

  protected override stop() {
    super.stop();
    this.invasion.stop();
    this.ctx.world.alarm.active = false;
    this.ctx.combat.flash(0);
  }

  update(ctx: ModeCtx, dt: number) {
    const m = ctx.mission;
    if (!m) return;
    const inv = this.invasion;
    this.noteFor -= dt;
    if (ctx.state === 'flying') this.fight(ctx, dt);
    if (ctx.state === 'crashed') return;
    const over = ctx.state === 'finished';
    const s = Math.ceil(inv.clock);
    const clock = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    if (over) ctx.top(inv.left ? '🏰 Gefallen' : '🏰 Gerettet!', m.name);
    else {
      const landed = inv.landed;
      const speed = landed ? ` · Uhr ${inv.rate.toLocaleString('de-DE')}× schnell` : '';
      ctx.top(`🏰 Schloss fällt in ${clock}`, `UFOs ${inv.left} · gelandet ${landed}${speed}`, inv.goal(ctx.vehicle.position));
    }
  }

  private fight(ctx: ModeCtx, dt: number) {
    const m = ctx.mission!;
    const inv = this.invasion;
    const v = ctx.vehicle;
    const events = this.events;
    events.length = 0;
    inv.update(dt, ctx.prevPos, v.position, v.getForward(this.forward), ctx.velocity, !v.onGround, events);
    for (const e of events) {
      if (e === 'wave') {
        this.say(inv.elapsed < 60 && inv.left === inv.total ? '👽 UFOs gesichtet! Landeschiffe ▼ im Anflug' : '🛸 Neue Landeschiffe ▼ im Anflug');
        ctx.sound.notice();
      } else if (e === 'landed') {
        this.say('⚠ UFO gelandet – die Uhr läuft schneller!');
        ctx.sound.fail();
      } else if (e === 'hit') {
        ctx.combat.flash(1);
        ctx.sound.shieldHit();
        if (inv.shield === 0) this.say('⚠ Schild leer – weich aus!');
      } else if (e === 'down') return ctx.crash('Von einem UFO abgeschossen!');
      else if (e === 'lost') {
        this.laser.off();
        this.note = '';
        return ctx.missionFail('Das Schloss ist gefallen – die UFOs haben einen Stützpunkt auf der Erde!');
      }
    }
    if (inv.collides(ctx.prevPos, v.position)) return ctx.crash('Mit einem UFO zusammengestoßen!');

    const second = Math.ceil(inv.clock);
    if (second <= TICKING && second !== this.lastSecond) ctx.sound.tick();
    this.lastSecond = second;

    const killed = this.shoot(ctx, dt);
    if (!killed) return;
    const left = inv.destroy(killed);
    if (left > 0) return ctx.hud.popup(`+${KILL_BONUS} s`);
    inv.win();
    this.laser.off();
    this.note = '';
    ctx.world.alarm.active = false;
    const { owned } = ctx.save;
    const unlocked = !owned.includes(STURMFALKE.id);
    if (unlocked) owned.push(STURMFALKE.id);
    ctx.missionDone(m, inv.elapsed, unlocked ? '\n🎖 Der Sturmfalke gehört jetzt dir!' : '');
  }

  warning() {
    return this.noteFor > 0 && this.note ? this.note : null;
  }

  tick(dt: number) {
    this.invasion.tick(dt, this.ctx.vehicle.getForward(this.forward));
  }

  protected override siren(ctx: ModeCtx, live: boolean): [boolean, number] {
    const c = ctx.world.airfield.center;
    const p = ctx.vehicle.position;
    const volume = fade(Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z), 400, 3000);
    return [live && volume > 0, volume];
  }
}
