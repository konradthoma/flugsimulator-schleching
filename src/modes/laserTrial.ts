import { formatTime } from '../util/format';
import { LaserFlightMode } from './laserFlight';
import type { ModeCtx } from './mode';
import { missionStart } from './stepMission';

/** Erprobungsflug: mit dem Sturmfalken Übungsdrohnen abschießen */
export class LaserTrialMode extends LaserFlightMode {
  readonly id = 'laserTrial';

  private get range() {
    return this.ctx.world.laserRange;
  }

  protected targets() {
    return this.range.targets;
  }

  begin(ctx: ModeCtx) {
    this.laser.stop();
    this.range.begin();
    missionStart(ctx, ctx.mission!);
  }

  protected override stop() {
    super.stop();
    this.range.stop();
  }

  update(ctx: ModeCtx, dt: number) {
    const m = ctx.mission;
    if (!m) return;
    const { range } = this;
    if (ctx.state === 'flying') {
      if (range.update(dt, ctx.prevPos, ctx.vehicle.position)) return ctx.crash('Gegen eine Übungsdrohne geflogen!');
      const killed = this.shoot(ctx, dt);
      if (killed) {
        ctx.world.explosion.trigger(killed.position);
        const left = range.destroy(killed);
        if (left > 0) ctx.hud.popup(`${range.total - left}/${range.total}`);
        else {
          this.laser.off();
          ctx.missionDone(m, range.elapsed);
        }
      }
    }
    const done = ctx.state === 'finished';
    ctx.top(`🎯 ${formatTime(range.elapsed)}`, done ? m.name : `Drohnen abgeschossen: ${range.total - range.targets.length} von ${range.total}`, done ? undefined : range.nearest(ctx.vehicle.position));
  }
}
