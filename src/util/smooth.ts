/**
 * Wert weich an ein Ziel heranführen (unabhängig von der Bildrate nur näherungsweise,
 * genau so wie bisher überall von Hand geschrieben): x + (ziel − x) · min(1, dt · rate)
 */
export const approach = (x: number, target: number, rate: number, dt: number) => x + (target - x) * Math.min(1, dt * rate);
