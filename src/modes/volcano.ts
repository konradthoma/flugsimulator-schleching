import * as THREE from 'three';
import { writeSave } from '../game/save';
import { fmt1 } from '../util/format';
import { headingOf } from '../util/geo';
import type { GameMode, ModeCtx } from './mode';
import { FlightScore } from './scoring';

/** Vulkan Hochplatte: Punkte, je näher man dem Krater kommt */
export class VolcanoMode implements GameMode {
  readonly id = 'volcano';
  private score = new FlightScore(
    (s) => s.bestVolcano,
    (s, v) => (s.bestVolcano = v),
    (s) => s.highscores.volcano,
  );
  /** Punkte mit Nachkommastellen; angezeigt wird ganzzahlig */
  private exact = 0;
  private warn: string | null = null;

  /** Vulkan ein- oder ausschalten (mit Aschehimmel, ohne Bäume auf der Lava) */
  private set(ctx: ModeCtx, on: boolean) {
    const { volcano, sky, scenery } = ctx.world;
    if (on) volcano.reset();
    if (volcano.visible === on) return;
    volcano.visible = on;
    sky.setAsh(on);
    scenery.setTreeFilter(on ? (x, z) => volcano.isLava(x, z) : null);
    ctx.rebuildScenery();
  }

  begin(ctx: ModeCtx) {
    this.set(ctx, true);
    const { volcano, airfield, terrain } = ctx.world;
    // In der Luft über dem Achental, mit Blick auf den Vulkan
    const c = volcano.crater;
    const away = new THREE.Vector3(airfield.center.x - c.x, 0, airfield.center.z - c.z).normalize();
    const p = c.clone().addScaledVector(away, 5200);
    p.y = Math.max(terrain.heightAt(p.x, p.z) + 400, c.y + 150);
    // Blick zurück zum Krater
    ctx.vehicle.reset(p, headingOf(-away.x, -away.z), ctx.airSpeed);
    this.exact = 0;
    this.warn = null;
    this.score.reset();
  }

  end(ctx: ModeCtx) {
    this.set(ctx, false);
  }

  update(ctx: ModeCtx, dt: number, agl: number) {
    const { volcano } = ctx.world;
    const { vehicle, save, sound } = ctx;
    const d = volcano.distanceTo(vehicle.position);
    const factor = d < 1200 ? 5 : d < 2200 ? 3 : d < 3500 ? 2 : d < 5000 ? 1 : 0;
    // Auf dem Boden gibt es nichts – man muss schon fliegen
    if (!vehicle.onGround) this.exact += dt * factor * (0.5 + volcano.intensity * 0.5);
    const whole = Math.floor(this.exact);
    const score = this.score;
    if (whole > score.points) {
      save.coins += whole - score.points;
      if (Math.floor(whole / 25) > Math.floor(score.points / 25)) {
        sound.coin();
        writeSave(save);
      }
      score.points = whole;
    }
    const near = factor === 5 ? 'ganz nah dran!' : factor === 0 ? 'zu weit weg – flieg näher ran' : `${fmt1(d / 1000)} km vom Krater`;
    ctx.top(`🌋 ${score.points}`, `×${factor} · ${near}${save.bestVolcano ? ` · Rekord ${save.bestVolcano}` : ''}`, d > 3500 ? volcano.crater : undefined);

    const hazard = volcano.hazard(ctx.prevPos, vehicle.position, ctx.stats.size, agl, dt);
    this.warn = hazard?.kind === 'warn' ? hazard.text : null;
    if (hazard?.kind === 'crash') ctx.crash(hazard.reason);
  }

  warning() {
    return this.warn;
  }

  recordFlight(ctx: ModeCtx) {
    return this.score.record(ctx.save, ctx.stats.name);
  }

  crashLines(ctx: ModeCtx) {
    const { record, place } = this.recordFlight(ctx);
    const placeLine = place > 0 && !record ? ` · Platz ${place} in der Bestenliste` : '';
    return `🌋 ${this.score.points} Punkte am Vulkan${record ? ' – neuer Rekord! 🏆' : placeLine}`;
  }
}
