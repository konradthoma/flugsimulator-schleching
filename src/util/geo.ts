/**
 * Richtungen im Spiel: x = Osten, z = Süden.
 * Ein Kurs (heading, Bogenmaß) zeigt nach vorne = (-sin h, 0, -cos h); 0 = Norden.
 */

/** Kurs, der in Richtung (dx, dz) zeigt */
export const headingOf = (dx: number, dz: number) => Math.atan2(-dx, -dz);

/** Winkel auf -π … π bringen */
export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Kleinster Winkel von b nach a (Bogenmaß, -π … π) */
export const angleDiff = (a: number, b: number) => wrapAngle(a - b);

/** Kompasskurs in Grad (0 = Norden, 90 = Osten) zu einem Punkt */
export const bearingDeg = (dx: number, dz: number) => (Math.atan2(dx, -dz) * 180) / Math.PI;

/** Gradzahl auf -180 … 180 bringen */
export const wrapDeg = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

const COMPASS = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];
/** Himmelsrichtung (8 Stufen) zu einer Gradzahl */
export const compass8 = (deg: number) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

/** Aus welcher Richtung (Grad) kommt ein Wind mit dieser Bewegung? */
export const windFromDeg = (wx: number, wz: number) => ((Math.atan2(-wx, wz) * 180) / Math.PI + 360) % 360;

/** Abstand² vom Punkt (px,pz) zur Strecke (ax,az)–(bx,bz) */
export function segmentPointDist2(ax: number, az: number, bx: number, bz: number, px: number, pz: number) {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2)) : 0;
  const ex = ax + dx * t - px;
  const ez = az + dz * t - pz;
  return ex * ex + ez * ez;
}
