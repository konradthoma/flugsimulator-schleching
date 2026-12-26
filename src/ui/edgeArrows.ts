import * as THREE from 'three';

/** Ein Ziel, auf das ein Pfeil am Bildrand zeigt, solange es nicht im Bild ist */
export interface EdgeItem {
  x: number;
  y: number;
  z: number;
  /** CSS-Klasse (Farbe) */
  kind: string;
  text: string;
  /** kleiner = wichtiger; bei gleichem Rang gewinnt das nächste */
  rank: number;
}

interface Shown {
  dx: number;
  dy: number;
  d: number;
  item: EdgeItem;
}

/** Höchstens so viele Pfeile gleichzeitig */
const MAX = 4;

/** Pfeile am Bildrand zu Zielen außerhalb des Bildes (Wachen, Drohnen, UFOs) */
export class EdgeArrows {
  private edges: { el: HTMLDivElement; key: string; x: number; y: number }[] = [];
  private tmp = new THREE.Vector3();
  private ndc = new THREE.Vector3();
  private shown: Shown[] = [];

  /**
   * range: weiter entfernte Ziele weglassen (m, waagerecht). null = alle ausblenden.
   * flying: Abstand zur Instrumententafel und zur Anzeige oben halten (zu Fuß gibt es die Tafel nicht).
   */
  update(list: readonly EdgeItem[] | null, camera: THREE.Camera, player: THREE.Vector3, range = Infinity, flying = false) {
    const shown = this.shown;
    shown.length = 0;
    if (list) {
      const v = this.tmp;
      for (const a of list) {
        const d = Math.hypot(a.x - player.x, a.z - player.z);
        if (d > range) continue;
        // in Kamera-Koordinaten: x rechts, y oben, z nach hinten
        v.set(a.x, a.y, a.z).applyMatrix4(camera.matrixWorldInverse);
        if (v.z < 0) {
          const p = this.ndc.copy(v).applyMatrix4(camera.projectionMatrix);
          if (Math.abs(p.x) < 0.94 && Math.abs(p.y) < 0.9) continue; // im Bild
        }
        // Richtung wie auf einem Radar von oben: oben = vorn, unten = hinter dir, Seiten = links/rechts.
        // Im Flug zeigt der Pfeil zu Zielen vor dir dorthin, wo sie neben dem Bild liegen.
        if (flying && v.z < 0) shown.push({ dx: this.ndc.x * window.innerWidth, dy: -this.ndc.y * window.innerHeight, d, item: a });
        else shown.push({ dx: v.x, dy: v.z, d, item: a });
      }
      shown.sort((a, b) => a.item.rank - b.item.rank || a.d - b.d);
    }
    const w = window.innerWidth;
    const h = window.innerHeight;
    const touch = document.body.classList.contains('touch');
    for (let i = 0; i < MAX; i++) {
      let e = this.edges[i];
      const a = shown[i];
      if (!a) {
        if (e && !e.el.hidden) e.el.hidden = true;
        continue;
      }
      if (!e) {
        const el = document.createElement('div');
        el.className = 'ops-edge';
        el.innerHTML = '<i></i><b></b>';
        document.body.appendChild(el);
        e = this.edges[i] = { el, key: '', x: 0, y: 0 };
      }
      let { dx, dy } = a;
      if (Math.abs(dx) < 1e-3 && Math.abs(dy) < 1e-3) dx = 1;
      const len = Math.hypot(dx, dy);
      dx /= len;
      dy /= len;
      // Ränder frei lassen: oben die Anzeigen, unten am Handy Joystick und Knöpfe
      const mx = w / 2 - (!flying || w < 600 ? 34 : w < 1000 ? 250 : 340);
      const top = h / 2 - (!flying ? Math.min(96, h * 0.22) : w < 600 ? h * 0.3 : Math.min(170, h * 0.35));
      const bottom = h / 2 - (touch ? Math.min(250, h * 0.3) : 110);
      const t = Math.min(mx / Math.max(Math.abs(dx), 1e-6), (dy < 0 ? top : bottom) / Math.max(Math.abs(dy), 1e-6));
      const x = Math.round(w / 2 + dx * t);
      const y = Math.round(h / 2 + dy * t);
      const ang = Math.round((Math.atan2(dy, dx) * 180) / Math.PI);
      // im Flug keine Pfeile übereinander: der wichtigere bleibt
      e.x = x;
      e.y = y;
      if (flying && this.edges.slice(0, i).some((o) => !o.el.hidden && Math.hypot(o.x - x, o.y - y) < 40)) {
        e.el.hidden = true;
        continue;
      }
      const { kind, text } = a.item;
      const key = `${kind}|${text}|${x}|${y}|${ang}`;
      if (key !== e.key) {
        e.key = key;
        e.el.className = `ops-edge ${kind}`;
        e.el.style.transform = `translate(${x}px, ${y}px)`;
        (e.el.firstChild as HTMLElement).style.transform = `rotate(${ang}deg)`;
        (e.el.lastChild as HTMLElement).textContent = text;
      }
      if (e.el.hidden) e.el.hidden = false;
    }
  }
}
