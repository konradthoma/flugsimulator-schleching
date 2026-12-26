import { RANGE_HOUR } from '../game/laserRange';
import { formatTime } from '../util/format';
import { STURMFALKE } from '../vehicles/plane';
import type { GameMode, ModeCtx } from './mode';
import { missionStart } from './stepMission';

/** Erprobungsflug: mit dem Sturmfalken Übungsdrohnen abschießen */
export class LaserTrialMode implements GameMode {
  readonly id = 'laserTrial';
  readonly fixedHour = RANGE_HOUR;
  readonly fixedWeather = 'sunny';
  readonly fires = true;
  readonly noTraffic = true;

  constructor(private ctx: ModeCtx) {}

  private get range() {
    return this.ctx.world.laserRange;
  }

  private get laser() {
    return this.ctx.world.laser;
  }

  forcedVehicle() {
    return STURMFALKE;
  }

  begin(ctx: ModeCtx) {
    this.laser.stop();
    this.range.begin();
    missionStart(ctx, ctx.mission!);
  }

  private stop() {
    this.laser.stop();
    this.range.stop();
    this.ctx.combat.hide();
    this.ctx.sound.laser(false, false);
  }

  end() {
    this.stop();
  }

  leave() {
    this.stop();
  }

  update(ctx: ModeCtx, dt: number) {
    const m = ctx.mission;
    if (!m) return;
    const { range, laser } = this;
    if (ctx.state === 'flying') {
      if (range.update(dt, ctx.prevPos, ctx.vehicle.position)) return ctx.crash('Gegen eine Übungsdrohne geflogen!');
      const wasHot = laser.overheated;
      const killed = laser.update(dt, ctx.vehicle.position, ctx.vehicle.quaternion, STURMFALKE.laserMuzzle!, ctx.fireHeld, range.targets);
      if (laser.overheated && !wasHot) ctx.sound.overheat();
      if (killed) {
        ctx.world.explosion.trigger(killed.position);
        ctx.sound.boom();
        const left = range.destroy(killed);
        if (left > 0) ctx.hud.popup(`${range.total - left}/${range.total}`);
        else {
          laser.off();
          ctx.missionDone(m, range.elapsed);
        }
      }
    }
    const done = ctx.state === 'finished';
    ctx.top(`🎯 ${formatTime(range.elapsed)}`, done ? m.name : `Drohnen abgeschossen: ${range.total - range.targets.length} von ${range.total}`, done ? undefined : range.nearest(ctx.vehicle.position));
  }

  frame(ctx: ModeCtx) {
    const live = ctx.state === 'flying' && !ctx.paused;
    if (ctx.state === 'crashed') this.laser.off();
    ctx.touch.setAction(live ? { icon: '⚡', text: 'Laser' } : null, this.laser.overheated);
    ctx.sound.laser(live && this.laser.firing, this.laser.locked !== null);
    ctx.sound.siren(false);
    ctx.hud.setStealth(null, false);
    ctx.ops.update(null, ctx.touch.enabled, null);
  }

  overlay(ctx: ModeCtx) {
    if (ctx.state !== 'flying') return ctx.combat.hide();
    this.laser.view(ctx.camera);
    ctx.combat.update(ctx.camera, ctx.vehicle, this.laser, this.range.targets);
  }

  crashLines(_ctx: ModeCtx, wasFinished: boolean) {
    return wasFinished ? '' : 'Mission nicht geschafft';
  }
}
