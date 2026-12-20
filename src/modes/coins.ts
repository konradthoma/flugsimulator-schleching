import { START } from '../core/world';
import { writeSave } from '../game/save';
import type { GameMode, ModeCtx } from './mode';
import { FlightScore } from './scoring';
import * as THREE from 'three';

const ALL_BONUS = 50;

/** Münzen sammeln */
export class CoinsMode implements GameMode {
  readonly id = 'coins';
  private score = new FlightScore(
    (s) => s.bestFlight,
    (s, v) => (s.bestFlight = v),
    (s) => s.highscores.coins,
  );

  constructor(private ctx: ModeCtx) {}

  begin(ctx: ModeCtx) {
    const { coins, terrain } = ctx.world;
    coins.group.visible = true;
    const y = Math.max(terrain.heightAt(START.x, START.z) + 450, 1100);
    ctx.vehicle.reset(new THREE.Vector3(START.x, y, START.z), 0, ctx.airSpeed);
    coins.reset();
    this.score.reset();
  }

  end(ctx: ModeCtx) {
    ctx.world.coins.group.visible = false;
  }

  update(ctx: ModeCtx) {
    const { coins } = ctx.world;
    const { save, vehicle, sound, hud } = ctx;
    const radius = (16 + vehicle.speed * 0.03) * (save.upgrades.magnet ? 1.8 : 1);
    const hits = coins.collect(ctx.prevPos, vehicle.position, radius);
    if (hits.length > 0) {
      const points = hits.reduce((sum, c) => sum + c.value, 0);
      this.score.points += points;
      save.coins += points;
      if (hits.some((c) => c.value > 1)) sound.bigCoin();
      else sound.coin();
      hud.popup(`+${points}`);

      if (coins.remaining === 0) {
        this.score.points += ALL_BONUS;
        save.coins += ALL_BONUS;
        sound.allCollected();
        ctx.msgs.set('flash', `🎉 Alle Münzen gesammelt!\n+${ALL_BONUS} Bonuspunkte`, 4000);
      }
      writeSave(save);
    }
    ctx.top(`🪙 ${this.score.points}`, `Gesamt ${save.coins} · noch ${coins.remaining} Münzen`, coins.nearest(vehicle.position)?.position);
  }

  tick(dt: number) {
    this.ctx.world.coins.update(dt);
  }

  recordFlight(ctx: ModeCtx) {
    return this.score.record(ctx.save, ctx.stats.name);
  }

  crashLines(ctx: ModeCtx) {
    const { record } = this.recordFlight(ctx);
    const n = this.score.points;
    return `${n} ${n === 1 ? 'Punkt' : 'Punkte'} in diesem Flug${record ? ' – neuer Rekord! 🏆' : ''}`;
  }
}
