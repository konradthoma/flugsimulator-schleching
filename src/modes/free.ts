import { fmt1 } from '../util/format';
import type { GameMode, ModeCtx } from './mode';

/** Freiflug vom Flugplatz; mit dem Segelflugzeug mit Thermik-Zeiger */
export class FreeMode implements GameMode {
  readonly id = 'free';

  begin(ctx: ModeCtx) {
    const { airfield } = ctx.world;
    const kind = ctx.stats.kind;
    if (kind === 'heli') ctx.placeOnGround(airfield.helipad, airfield.heading);
    else if (kind === 'glider') ctx.gliderStart();
    else ctx.placeOnGround(airfield.threshold, airfield.heading);
  }

  update(ctx: ModeCtx) {
    if (ctx.stats.kind === 'glider') return this.soaring(ctx);
    const { airfield } = ctx.world;
    const p = ctx.vehicle.position;
    const d = Math.hypot(p.x - airfield.center.x, p.z - airfield.center.z);
    ctx.top('🕊 Freiflug', d > 600 ? 'Der Pfeil zeigt zum Flugplatz' : 'Flugplatz Unterwössen', d > 600 ? airfield.center : undefined);
  }

  /** Segelflug: Thermik zeigen und prüfen, ob der Platz noch erreichbar ist */
  private soaring(ctx: ModeCtx) {
    const { launch, airfield, airmass } = ctx.world;
    const vehicle = ctx.vehicle;
    if (launch.towing) {
      ctx.top(launch.kind === 'winch' ? '🪝 Windenstart' : '🛩 Flugzeugschlepp', launch.statusText());
      return;
    }
    const d = Math.hypot(vehicle.position.x - airfield.center.x, vehicle.position.z - airfield.center.z);
    const height = vehicle.position.y - airfield.center.y - 120; // mit Sicherheitshöhe für die Platzrunde
    const reach = height * 25 - d; // Gleitzahl 25 mit Reserve
    const reachText = vehicle.onGround ? '' : reach > 0 ? ` · Flugplatz erreichbar (${fmt1(d / 1000)} km)` : ' · ⚠ Flugplatz zu weit – Landefeld suchen!';
    const thermal = airmass.thermalFactor > 0.05 && !vehicle.onGround ? airmass.nearestThermal(vehicle.position) : null;
    const big = `🦅 ${Math.round(vehicle.position.y - airfield.center.y)} m`;
    const small = `${thermal ? 'Der Pfeil zeigt zur nächsten Thermik' : 'Der Pfeil zeigt zum Flugplatz'}${reachText}`;
    ctx.top(big, small, vehicle.onGround ? undefined : thermal && reach > -1500 ? thermal : airfield.center);
  }

  /** Segler gelandet: Hinweis für den nächsten Start */
  landed(ctx: ModeCtx) {
    if (ctx.stats.kind === 'glider') ctx.msgs.set('hint', 'Leertaste: neuer Start an der Winde oder im Schlepp');
  }

  crashLines() {
    return null;
  }
}
