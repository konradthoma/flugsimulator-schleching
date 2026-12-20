import * as THREE from 'three';

const cache = new Map<string, THREE.CanvasTexture>();

/**
 * Runde Verlaufs-Textur (Leuchtpunkt, Schatten, Glut). Gleiche Verläufe werden geteilt –
 * die Texturen werden nie freigegeben, also darf man sie nicht einzeln verändern.
 */
export function radialTexture(stops: [number, string][], size = 64): THREE.CanvasTexture {
  const key = size + stops.map(([o, c]) => `${o}:${c}`).join('|');
  let tex = cache.get(key);
  if (tex) return tex;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const r = size / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  for (const [o, c] of stops) grad.addColorStop(o, c);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  tex = new THREE.CanvasTexture(canvas);
  cache.set(key, tex);
  return tex;
}

/** Runder, weicher Lichtpunkt */
export const glowTexture = (inner = 'rgba(255,255,255,1)', mid = 'rgba(255,255,255,0.35)') =>
  radialTexture([
    [0, inner],
    [0.25, mid],
    [1, 'rgba(255,255,255,0)'],
  ]);
