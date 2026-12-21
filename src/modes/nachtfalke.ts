import * as THREE from 'three';
import { getVehicle } from '../vehicles';
import { HIP, PERSON } from '../vehicles/person';
import { MISSION_HOUR, OpsState } from '../game/infiltration';
import type { PersonPhysics } from '../physics/personPhysics';
import { formatTime } from '../util/format';
import type { GameMode, ModeCtx } from './mode';

/** Phasen, in denen man schleicht (Verdachtsanzeige sichtbar) */
const SNEAKING = ['canopy', 'foot', 'boarding', 'startup'];

/**
 * Operation Nachtfalke: aus der Hercules springen, in die Basis schleichen,
 * die MiG-29 stehlen und nach Hause fliegen.
 */
export class NachtfalkeMode implements GameMode {
  readonly id = 'nachtfalke';
  readonly fixedHour = MISSION_HOUR;
  readonly ops = true;
  readonly noStartHint = true;
  /** Einsatz-Anzeigen (null = ausblenden) */
  private opsState: OpsState | null = null;

  constructor(private ctx: ModeCtx) {}

  private get infil() {
    return this.ctx.world.infil;
  }

  forcedVehicle() {
    return PERSON;
  }

  begin(ctx: ModeCtx) {
    this.infil.begin(ctx.vehicle as PersonPhysics);
  }

  end() {
    this.infil.stop();
  }

  leave() {
    this.infil.stop();
  }

  afterPhysics(_ctx: ModeCtx, dt: number) {
    this.infil.updateAircraft(dt);
  }

  update(ctx: ModeCtx, dt: number, agl: number) {
    const m = ctx.mission;
    if (!m) return;
    const infil = this.infil;
    const { sound, msgs, save } = ctx;
    const action = ctx.takeAction();
    const ev = ctx.state === 'flying' ? infil.update(dt, ctx.vehicle, action, ctx.world.sky.night) : null;
    if (ev?.type === 'jet') {
      // Einsteigen geschafft: ab jetzt fliegt man die MiG-29
      ctx.swapVehicle(getVehicle('mig29'), infil.base.migSpot.clone(), infil.base.heading);
      sound.success();
      msgs.set('flash', 'Im Cockpit! Die Triebwerke laufen an …', 3000);
    } else if (ev?.type === 'info') {
      msgs.set('flash', ev.text, 4000);
    } else if (ev?.type === 'noticed') {
      sound.notice();
    } else if (ev?.type === 'alarm') {
      sound.fail();
      msgs.set('flash', '🚨 Alarm! Du wurdest entdeckt – lauf und versteck dich!', 3500);
    } else if (ev?.type === 'alarmEnded') {
      sound.notice();
      msgs.set('flash', 'Alarm vorbei – die Wachen kehren auf ihre Wege zurück', 3500);
    } else if (ev?.type === 'done') {
      const unlocked = !save.owned.includes('mig29');
      if (unlocked) save.owned.push('mig29');
      ctx.missionDone(m, ev.time, unlocked ? '\n🎖 Die MiG-29 gehört jetzt dir – im Hangar und zum Fliegen!' : '');
    } else if (ev?.type === 'fail') {
      ctx.missionFail(ev.reason);
    }
    const done = ctx.state === 'finished';
    const v = ctx.vehicle;
    const big = infil.alarm && infil.active ? `🚨 ${formatTime(infil.elapsed)}` : `🪂 ${formatTime(infil.elapsed)}`;
    const personAgl = ctx.stats.kind === 'person' ? agl - HIP : agl;
    const st = infil.ops(v, personAgl);
    this.opsState = done || !infil.active ? null : st;
    const sneaking = infil.active && SNEAKING.includes(infil.phase);
    ctx.hud.setStealth(sneaking ? infil.suspicion : null, infil.alarm, infil.eye, infil.alarmLeft);
    ctx.top(big, done ? m.name : `🎯 ${st.objective}`, done ? undefined : infil.target(v.position));
  }

  frame(ctx: ModeCtx) {
    const infil = this.infil;
    const v = ctx.vehicle;
    const opsOn = ctx.state !== 'menu' && this.opsState !== null;
    ctx.ops.update(
      opsOn ? this.opsState : null,
      ctx.touch.enabled,
      opsOn
        ? {
            base: infil.base,
            player: v.position,
            heading: THREE.MathUtils.degToRad(-v.headingDeg),
            home: ctx.world.airfield.center,
            goal: infil.phase === 'jet' ? 'home' : infil.base.inside(v.position.x, v.position.z) || ['boarding', 'startup'].includes(infil.phase) ? 'mig' : 'hole',
            routes: infil.guards.routesLocal(),
          }
        : null,
    );
    // Pfeile am Bildrand zu misstrauischen Wachen außerhalb des Bildes
    const sneaking = opsOn && infil.active && SNEAKING.includes(infil.phase);
    ctx.ops.setAlerts(sneaking ? infil.guards.alertGuards() : null, ctx.camera, v.position);
    const live = ctx.state === 'flying' && !ctx.paused;
    const agl = v.position.y - ctx.world.terrain.heightAt(v.position.x, v.position.z) - HIP;
    ctx.touch.setAction(live ? infil.actionLabel(v.position, agl) : null);
    ctx.sound.siren(infil.alarm && infil.active && live);
    if (ctx.state === 'menu') ctx.hud.setStealth(null, false);
  }

  throttleLocked(ctx: ModeCtx) {
    return this.infil.throttleLocked && ctx.stats.kind === 'plane';
  }

  spool() {
    return this.infil.phase === 'startup' ? this.infil.spool : null;
  }

  boundaryExempt() {
    return this.infil.phase === 'aboard';
  }

  crashLines(_ctx: ModeCtx, wasFinished: boolean) {
    return wasFinished ? '' : 'Mission nicht geschafft';
  }
}
