import { formatTime } from '../util/format';
import type { Mission, MissionEvent } from '../game/missions';
import type { GameMode, ModeCtx } from './mode';

/** Fluggerät an den Startpunkt einer Mission stellen */
export function missionStart(ctx: ModeCtx, m: Mission) {
  const st = m.start;
  if (st.onGround && ctx.stats.kind === 'glider') ctx.gliderStart();
  else if (st.onGround) ctx.placeOnGround(st.position, st.heading);
  else ctx.vehicle.reset(st.position, st.heading, ctx.airSpeed);
}

/** Gemeinsame Antwort auf Missions-Ereignisse (Zwischenschritt, geschafft, gescheitert) */
export function handleMissionEvent(ctx: ModeCtx, m: Mission, event: MissionEvent | null) {
  // nach dem Ende (geschafft oder gescheitert) zählt kein neues Ereignis mehr
  if (ctx.state !== 'flying' || !event) return;
  if (event.type === 'step') {
    ctx.sound.success();
    ctx.hud.popup(event.text);
  } else if (event.type === 'done') ctx.missionDone(m, event.time);
  else ctx.missionFail(event.reason);
}

/** Missionen mit Zielen nacheinander (Landung, Paket, Tiefflug, Gipfel, Rettung …) */
export class StepMissionMode implements GameMode {
  readonly id = 'mission';

  begin(ctx: ModeCtx) {
    const m = ctx.mission!;
    ctx.world.missions.begin(m);
    missionStart(ctx, m);
  }

  end(ctx: ModeCtx) {
    ctx.world.missions.stop();
  }

  update(ctx: ModeCtx, dt: number, agl: number) {
    const m = ctx.mission;
    if (!m) return;
    const { missions } = ctx.world;
    ctx.takeDrop();
    const event = ctx.state === 'flying' ? missions.update(dt, ctx.prevPos, ctx.vehicle, agl) : null;
    handleMissionEvent(ctx, m, event);
    const done = ctx.state === 'finished';
    ctx.top(`🎯 ${formatTime(missions.elapsed)}`, done ? m.name : missions.statusText(agl), done ? undefined : missions.target);
  }

  crashLines(_ctx: ModeCtx, wasFinished: boolean) {
    return wasFinished ? '' : 'Mission nicht geschafft';
  }
}
