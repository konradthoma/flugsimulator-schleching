// Leistungsmessung im Browser (nur mit Dev-Server, `npm run dev`), in der Konsole:
//   const B = await import('/tools/bench-perf.js')
//   await B.startFree('Falke'); await B.run()   → Bauzeiten Gelände/Bäume, Simulations- und Bildzeit
//   B.saveViews() … Code ändern, neu laden … B.compareViews()   → Gelände-Bilder vorher/nachher vergleichen
// Die Prüfsummen zeigen, ob Gelände und Wald nach einer Änderung noch genau gleich gebaut werden.
const fnv = (arr) => {
  const b = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
  let h = 2166136261;
  for (let i = 0; i < b.length; i++) {
    h ^= b[i];
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
};
const fnvText = (s) => fnv(new TextEncoder().encode(s));

export async function startFree(vehicle = 'Falke') {
  document.querySelector('#menu [data-mode="free"]').click();
  await new Promise((r) => setTimeout(r, 200));
  [...document.querySelectorAll('#menu .card')].find((c) => c.textContent.includes(vehicle))?.click();
  await new Promise((r) => setTimeout(r, 200));
  document.querySelector('#menu .start').click();
  await new Promise((r) => setTimeout(r, 2500));
  return window.game.state;
}

export function terrain() {
  const tr = window.game.world.terrainRenderer;
  const chunks = [[-1000, -1000], [0, 0], [-3000, 2000], [2000, -4000], [5000, 1000], [-6000, -2000]].map(([x0, z0]) => ({ x0, z0, level: -1 }));
  const out = [];
  for (let level = 0; level < 5; level++) {
    let hp = '', hc = '', hi = '', ms = 0;
    for (let rep = 0; rep < 2; rep++) {
      const t0 = performance.now();
      for (const c of chunks) {
        const geo = tr.buildGeometry(c, level);
        if (rep === 1) {
          hp += fnv(geo.attributes.position.array);
          hc += fnv(geo.attributes.color.array);
          hi += fnv(Uint32Array.from(geo.index.array));
        }
        geo.dispose();
      }
      if (rep === 1) ms = performance.now() - t0;
    }
    out.push({ level, ms: +(ms / chunks.length).toFixed(2), pos: fnvText(hp), col: fnvText(hc), idx: fnvText(hi) });
  }
  return out;
}

export function trees() {
  const sc = window.game.world.scenery;
  const tiles = [];
  for (let j = -3; j < 0; j++) for (let i = -2; i < 2; i++) tiles.push({ i, j, buildings: [], lines: [] });
  let th = '', ms = 0, n = 0;
  for (let rep = 0; rep < 2; rep++) {
    const t0 = performance.now();
    for (const tile of tiles) {
      const grp = sc.buildTrees(tile);
      if (rep === 1)
        grp.children.forEach((m) => {
          n += m.count;
          th += fnv(m.instanceMatrix.array.subarray(0, m.count * 16)) + fnv(m.instanceColor.array.subarray(0, m.count * 3));
        });
      grp.children.forEach((m) => m.dispose());
    }
    if (rep === 1) ms = performance.now() - t0;
  }
  return { ms: +(ms / tiles.length).toFixed(2), n, hash: fnvText(th) };
}

/** Bild in fester Größe zeichnen und Prüfsumme der Pixel bilden */
export function image(w = 640, h = 400) {
  const g = window.game;
  const r = g.renderer;
  const rt = new g.THREE.WebGLRenderTarget(w, h);
  r.setRenderTarget(rt);
  r.render(g.scene, g.camera);
  const px = new Uint8Array(w * h * 4);
  r.readRenderTargetPixels(rt, 0, 0, w, h, px);
  r.setRenderTarget(null);
  rt.dispose();
  return { hash: fnv(px), px };
}

export async function run() {
  const g = window.game;
  const out = { terrain: terrain(), trees: trees() };
  if (g.state === 'flying') {
    const s = g.session;
    const t0 = performance.now();
    for (let i = 0; i < 600; i++) s.simulate(1 / 60);
    out.simMs = +((performance.now() - t0) / 600).toFixed(3);
    const f0 = performance.now();
    for (let i = 0; i < 60; i++) s.frame();
    out.frameMs = +((performance.now() - f0) / 60).toFixed(2);
  }
  return JSON.stringify(out);
}

/**
 * Gelände aus festen Blickwinkeln zeichnen, alles andere ausgeblendet.
 * Gibt Prüfsummen und die Pixel zurück (zum Vergleich vorher/nachher).
 */
export function views() {
  const g = window.game, w = g.world, cam = g.camera;
  const keep = new Set([w.terrainRenderer.group]);
  const hidden = [];
  for (const o of g.scene.children) {
    if (o.isLight || keep.has(o) || !o.visible) continue;
    o.visible = false;
    hidden.push(o);
  }
  const shots = [
    [0, 900, 2500, 0, 600, 0],
    [-3000, 1400, 4000, -2000, 700, 0],
    [4000, 2200, -3000, 1000, 1200, -6000],
  ];
  g.hour = 13;
  const fog = g.scene.fog;
  g.scene.fog = null; // Nebel gleitet mit der Kamera nach und macht Bilder sonst ungleich
  const saved = cam.position.clone();
  const res = [];
  const pixels = [];
  for (const [x, y, z, lx, ly, lz] of shots) {
    cam.position.set(x, y, z);
    cam.lookAt(lx, ly, lz);
    cam.updateMatrixWorld();
    w.terrainRenderer.buildAll(cam.position);
    const { hash, px } = image(320, 200);
    res.push(hash);
    pixels.push(px);
  }
  hidden.forEach((o) => (o.visible = true));
  g.scene.fog = fog;
  cam.position.copy(saved);
  window.__views = pixels;
  return res;
}

/** Unterschied zweier Pixelreihen: Anteil abweichender Pixel und größte Abweichung */
export function diff(a, b) {
  let n = 0, max = 0;
  for (let i = 0; i < a.length; i += 4) {
    const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
    if (d > 0) n++;
    if (d > max) max = d;
  }
  return { share: +((n / (a.length / 4)) * 100).toFixed(3) + ' %', max };
}

/** Pixel der Ansichten speichern bzw. mit gespeicherten vergleichen */
const b64 = (px) => btoa(Array.from(px, (c) => String.fromCharCode(c)).join(''));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export function saveViews() {
  const hashes = views();
  localStorage.setItem('bench-views', JSON.stringify(window.__views.map(b64)));
  return hashes;
}
export function compareViews() {
  const hashes = views();
  const old = JSON.parse(localStorage.getItem('bench-views') || '[]').map(unb64);
  return { hashes, diffs: window.__views.map((px, i) => (old[i] ? diff(old[i], px) : null)) };
}
