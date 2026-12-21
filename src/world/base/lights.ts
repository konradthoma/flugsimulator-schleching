/**
 * Licht auf der feindlichen Basis an einem Ort: wann es angeht, wie weit es reicht und
 * wann man darin gesehen wird. Genutzt von Basis (Aufbau), Wachen (Wahrnehmung) und Lageplan.
 */

/** Ab diesem „Dunkel“-Wert des Himmels sind Flutlicht, Taschenlampen und Scheinwerfer an */
export const LIGHTS_ON = 0.15;

/** Mondlicht: so hell ist es überall (0..1) */
export const MOONLIGHT = 0.08;

/** Suchscheinwerfer der Türme */
export const BEAM = {
  /** Radius des Lichtkegels am Boden (m) */
  radius: 6,
  /** Schwenkbereich um den Turm: Abstand base ± amp (m) */
  sweepBase: 50,
  sweepAmp: 28,
  /** So schnell schwenkt ein Scheinwerfer einem Verdacht hinterher (m/s) – wer rennt, entkommt */
  follow: 5,
} as const;
/** Weiteste Stelle, die ein Scheinwerfer beim Absuchen trifft (m), für den Lageplan */
export const BEAM_REACH = BEAM.sweepBase + BEAM.sweepAmp + 2;

/** Taschenlampe: Reichweite (m) und halber Öffnungswinkel (rad) – genau so groß wie der sichtbare Lichtkegel */
export const TORCH_RANGE = 22;
export const TORCH_ANGLE = 0.27;

/** Flutlicht: wer darin steht, wird von jeder Wache mit freier Sicht gesehen */
export const FLOOD = {
  /** ab dieser Helligkeit ist man „im Licht“ (○) */
  lit: 0.35,
  /** ab dieser Helligkeit ist man im Halbdunkel (◐): Wachen bemerken einen langsam */
  dim: 0.12,
  /** so weit sehen Wachen jemanden im Flutlicht (m) */
  range: 45,
} as const;

/** Im Dunkeln sieht eine Wache einen nur aus nächster Nähe (m) */
export const DARK_SIGHT = 3;

/** Nach einem Alarm: so lange (s) nicht gesehen, dann beruhigen sich die Wachen wieder */
export const ALARM_FADE = 60;

/** Helligkeit → Stufe des Licht-Auges */
export type LightLevel = 'dark' | 'dim' | 'lit';
export function lightLevel(brightness: number): LightLevel {
  return brightness >= FLOOD.lit ? 'lit' : brightness >= FLOOD.dim ? 'dim' : 'dark';
}
