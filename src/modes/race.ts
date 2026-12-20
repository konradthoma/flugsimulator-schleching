import { addHighscore, writeSave } from '../game/save';
import { formatTime } from '../util/format';
import type { GameMode, ModeCtx } from './mode';

const RACE_REWARD = 10;
const RECORD_REWARD = 20;

/** Ringrennen */
export class RaceMode implements GameMode {
  readonly id = 'race';

  begin(ctx: ModeCtx) {
    const { race } = ctx.world;
    race.group.visible = true;
    race.reset();
    ctx.vehicle.reset(race.startPosition, race.startHeading, ctx.airSpeed);
  }

  end(ctx: ModeCtx) {
    ctx.world.race.group.visible = false;
  }

  update(ctx: ModeCtx, dt: number) {
    const { race } = ctx.world;
    const { save, stats, sound, hud } = ctx;
    const event = race.update(dt, ctx.prevPos, ctx.vehicle.position);
    if (event?.type === 'start') {
      sound.coin();
      hud.popup('Los! ⏱');
    } else if (event?.type === 'ring') {
      sound.coin();
      hud.popup(`${event.index + 1}/${race.total}`);
    } else if (event?.type === 'finish') {
      const best = save.bestTimes[stats.id];
      const record = !best || event.time < best;
      const reward = RACE_REWARD + (record ? RECORD_REWARD : 0);
      if (record) save.bestTimes[stats.id] = event.time;
      const place = addHighscore(save.highscores.race, event.time, stats.name, true);
      save.coins += reward;
      writeSave(save);
      sound.allCollected();
      ctx.finish();
      const bestLine = record ? 'Neue Bestzeit! 🏆' : `Bestzeit: ${formatTime(best!)}`;
      const placeLine = place > 0 ? ` · Platz ${place} in der Bestenliste` : '';
      ctx.msgs.set('result', `🏁 Ziel! ${formatTime(event.time)}\n${bestLine}${placeLine}\n+${reward} Punkte\n${ctx.againText()}`);
    }

    const best = save.bestTimes[stats.id];
    const timeText = race.running || race.finished ? formatTime(race.elapsed) : '0:00,0';
    const ringText = race.finished ? 'Geschafft!' : race.nextIndex === 0 ? 'Flieg durch den grünen Startring' : `Ring ${race.nextIndex + 1} von ${race.total}`;
    ctx.top(`⏱ ${timeText}`, `${ringText}${best ? ` · Bestzeit ${formatTime(best)}` : ''}`, race.nextRing?.center);
  }

  crashLines(_ctx: ModeCtx, wasFinished: boolean) {
    return wasFinished ? '' : 'Rennen nicht geschafft';
  }
}
