import * as THREE from 'three';
import { RANGE_HOUR } from '../game/laserRange';
import type { LaserTarget } from '../game/laser';
import { STURMFALKE } from '../vehicles/plane';
import type { GameMode, ModeCtx, ModeId } from './mode';

/** Gemeinsames der Missionen mit dem Sturmfalken: Flugzeug, Wetter, Laser und seine Anzeigen */
export abstract class LaserFlightMode implements GameMode {
  abstract readonly id: ModeId;
  readonly fixedHour = RANGE_HOUR;
  readonly fixedWeather = 'sunny';
  readonly fires = true;
  readonly noTraffic = true;

  constructor(protected ctx: ModeCtx) {}

  protected get laser() {
    return this.ctx.world.laser;
  }

  forcedVehicle() {
    return STURMFALKE;
  }

  abstract begin(ctx: ModeCtx): void;
  abstract update(ctx: ModeCtx, dt: number, agl: number): void;
  /** Ziele für Laser und Anzeigen */
  protected abstract targets(): readonly LaserTarget[];
  /** Rest des Schutzschilds (null = keins) */
  protected shield(): { left: number; max: number } | null {
    return null;
  }

  protected stop() {
    this.laser.stop();
    this.ctx.combat.hide();
    this.ctx.sound.laser(false, false);
  }

  end() {
    this.stop();
  }

  leave() {
    this.stop();
  }

  /** Laser bedienen; liefert das gerade zerstörte Ziel */
  protected shoot(ctx: ModeCtx, dt: number): LaserTarget | null {
    const { laser } = this;
    const wasHot = laser.overheated;
    const killed = laser.update(dt, ctx.vehicle.position, ctx.vehicle.quaternion, STURMFALKE.laserMuzzle!, ctx.fireHeld, this.targets());
    if (laser.overheated && !wasHot) ctx.sound.overheat();
    if (killed) ctx.sound.boom();
    return killed;
  }

  frame(ctx: ModeCtx) {
    const live = ctx.state === 'flying' && !ctx.paused;
    if (ctx.state === 'crashed') this.laser.off();
    ctx.touch.setAction(live ? { icon: '⚡', text: 'Laser' } : null, this.laser.overheated);
    ctx.sound.laser(live && this.laser.firing, this.laser.locked !== null);
    ctx.sound.siren(...this.siren(ctx, live));
    ctx.hud.setStealth(null, false);
    ctx.ops.update(null, ctx.touch.enabled, null);
  }

  /** Sirene an? Und wie laut (0…1)? */
  protected siren(_ctx: ModeCtx, _live: boolean): [boolean, number] {
    return [false, 0];
  }

  overlay(ctx: ModeCtx) {
    if (ctx.state !== 'flying') return ctx.combat.hide();
    this.laser.view(ctx.camera);
    ctx.combat.update(ctx.camera, ctx.vehicle, this.laser, this.targets(), this.shield());
  }

  crashLines(_ctx: ModeCtx, wasFinished: boolean) {
    return wasFinished ? '' : 'Mission nicht geschafft';
  }
}

/** Lautstärke mit der Entfernung: voll bis near, still ab far (m) */
export const fade = (d: number, near: number, far: number) => THREE.MathUtils.clamp((far - d) / (far - near), 0, 1) ** 2;
