import { formatTime } from '../util/format';
import type { VehicleStats } from '../vehicles';
import type { GameMode, ModeCtx } from './mode';
import { handleMissionEvent, missionStart } from './stepMission';

/** Waldbrand löschen: Wasser am See holen und über den Brandherden abwerfen */
export class FireMode implements GameMode {
  readonly id = 'fire';

  constructor(private ctx: ModeCtx) {}

  /** Kann dieses Fluggerät Löschwasser tragen? */
  canDrop(stats: VehicleStats) {
    return stats.kind === 'heli' || (stats.kind === 'plane' && !!stats.amphibian);
  }

  begin(ctx: ModeCtx) {
    const m = ctx.mission!;
    ctx.world.fire.begin(ctx.stats.kind === 'heli');
    ctx.world.missions.begin(m);
    missionStart(ctx, m);
  }

  end(ctx: ModeCtx) {
    ctx.world.fire.stop();
  }

  leave(ctx: ModeCtx) {
    ctx.world.fire.stop();
  }

  update(ctx: ModeCtx, dt: number, agl: number) {
    const m = ctx.mission;
    if (!m) return;
    const { fire, airmass } = ctx.world;
    const v = ctx.vehicle;
    const drop = ctx.takeDrop() && ctx.state === 'flying';
    const event = fire.update(dt, v.position, ctx.velocity, v.onGround, agl, drop, airmass.wind);
    handleMissionEvent(ctx, m, event);
    const done = ctx.state === 'finished';
    const scooper = ctx.stats.kind === 'plane';
    const small = done ? `${m.name} · ${formatTime(fire.elapsed)}` : `${formatTime(fire.elapsed)} · ${fire.statusText(agl, scooper)}`;
    ctx.top(`🔥 ${fire.burning} ${fire.burning === 1 ? 'Brandherd' : 'Brandherde'}`, small, done ? undefined : fire.target);
  }

  tank() {
    return this.ctx.world.fire.active ? this.ctx.world.fire.tank : null;
  }

  crashLines(_ctx: ModeCtx, wasFinished: boolean) {
    return wasFinished ? '' : 'Mission nicht geschafft';
  }
}
