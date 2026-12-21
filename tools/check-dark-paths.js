// Prüft im Browser (nur mit Dev-Server, `npm run dev`), ob es von jedem Zaunloch einen dunklen Weg
// zur MiG gibt. In der Konsole:
//   const D = await import('/tools/check-dark-paths.js'); D.check()
// Sucht auf einem 4-m-Raster (u/v) den Weg mit möglichst wenig Licht (A*), Gebäude und Zaun sperren.
// Bedingung (Plan 7.2): kein Meter im Flutlicht, höchstens 15 m im Halbdunkel.
// Scheinwerfer zählen nicht (sie wandern), nur die festen Flutlichter.

const CELL = 4;
const LIT = 0.35;
const DIM = 0.12;
const MAX_DIM = 15;

export function check() {
  const base = window.game.infil.base;
  const f = base.layout().fence;
  const u0 = f.u0 - 20;
  const v0 = f.v0 - 20;
  const nu = Math.ceil((f.u1 + 20 - u0) / CELL);
  const nv = Math.ceil((f.v1 + 20 - v0) / CELL);
  const results = [];
  const holeBefore = base.holeIndex;
  for (let hole = 0; hole < base.holeCount; hole++) {
    base.setHole(hole);
    const L = base.layout();
    // Sperren und Helligkeit je Zelle
    const blocked = new Uint8Array(nu * nv);
    const light = new Float32Array(nu * nv);
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        const u = u0 + (i + 0.5) * CELL;
        const v = v0 + (j + 0.5) * CELL;
        const k = i * nv + j;
        for (const b of base.boxes) {
          if (b.off) continue;
          if (u > b.u0 - 0.6 && u < b.u1 + 0.6 && v > b.v0 - 0.6 && v < b.v1 + 0.6) {
            blocked[k] = 1;
            break;
          }
        }
        const p = base.world(u, v);
        light[k] = base.litAt(p.x, p.z);
      }
    }
    const cellOf = (u, v) => [Math.floor((u - u0) / CELL), Math.floor((v - v0) / CELL)];
    // Start: vor dem Loch draußen; Ziel: an der MiG
    const outside = L.holeSide === 'v0' ? [L.hole.u, L.hole.v - 10] : [L.hole.u - 10, L.hole.v];
    const [si, sj] = cellOf(outside[0], outside[1]);
    const [gi, gj] = cellOf(L.mig.u, L.mig.v + 8);
    // Zellen im offenen Loch frei (der Zaun daneben ist dünner als eine Zelle)
    for (let i = 0; i < nu; i++)
      for (let j = 0; j < nv; j++) {
        const u = u0 + (i + 0.5) * CELL;
        const v = v0 + (j + 0.5) * CELL;
        const along = L.holeSide === 'v0' ? u - L.hole.u : v - L.hole.v;
        const across = L.holeSide === 'v0' ? v - L.hole.v : u - L.hole.u;
        if (Math.abs(along) < 3 && Math.abs(across) < 4) blocked[i * nv + j] = 0;
      }
    blocked[si * nv + sj] = 0;
    blocked[gi * nv + gj] = 0;
    const cost = (k) => (light[k] >= LIT ? 2000 : light[k] >= DIM ? 40 : 1);
    const path = astar(nu, nv, blocked, cost, si * nv + sj, gi * nv + gj);
    if (!path) {
      results.push({ hole, ok: false, reason: 'kein Weg' });
      continue;
    }
    let dim = 0;
    let lit = 0;
    let len = 0;
    for (let n = 1; n < path.length; n++) {
      const a = path[n - 1];
      const b = path[n];
      const step = Math.hypot(Math.floor(a / nv) - Math.floor(b / nv), (a % nv) - (b % nv)) * CELL;
      len += step;
      if (light[b] >= LIT) lit += step;
      else if (light[b] >= DIM) dim += step;
    }
    const uv = (k) => [Math.round(u0 + (Math.floor(k / nv) + 0.5) * CELL), Math.round(v0 + ((k % nv) + 0.5) * CELL)];
    results.push({ hole, ok: lit === 0 && dim <= MAX_DIM, length: Math.round(len), dim: Math.round(dim), lit: Math.round(lit), from: uv(path[0]).join('/'), via: uv(path[path.length >> 1]).join('/') });
  }
  base.setHole(holeBefore);
  console.table(results);
  return results;
}

/** A* auf dem Raster mit 8 Nachbarn */
function astar(nu, nv, blocked, cost, start, goal) {
  const n = nu * nv;
  const g = new Float64Array(n).fill(Infinity);
  const from = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const gi = Math.floor(goal / nv);
  const gj = goal % nv;
  const h = (k) => Math.hypot(Math.floor(k / nv) - gi, (k % nv) - gj);
  const heap = [];
  const push = (k, f) => {
    heap.push([f, k]);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top[1];
  };
  g[start] = 0;
  push(start, h(start));
  while (heap.length) {
    const k = pop();
    if (k === goal) {
      const path = [];
      for (let c = goal; c !== -1; c = from[c]) path.push(c);
      return path.reverse();
    }
    if (closed[k]) continue;
    closed[k] = 1;
    const i = Math.floor(k / nv);
    const j = k % nv;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        if (!a && !b) continue;
        const ii = i + a;
        const jj = j + b;
        if (ii < 0 || jj < 0 || ii >= nu || jj >= nv) continue;
        const kk = ii * nv + jj;
        if (blocked[kk] || closed[kk]) continue;
        // diagonal nicht durch Ecken schneiden
        if (a && b && (blocked[ii * nv + j] || blocked[i * nv + jj])) continue;
        const d = (a && b ? Math.SQRT2 : 1) * cost(kk);
        if (g[k] + d < g[kk]) {
          g[kk] = g[k] + d;
          from[kk] = k;
          push(kk, g[kk] + h(kk));
        }
      }
  }
  return null;
}
