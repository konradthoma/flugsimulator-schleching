import * as THREE from 'three';
import type { OpsState } from '../game/infiltration';
import type { GuardAlert } from '../game/guards';
import type { EnemyBase } from '../world/enemybase';
import { BEAM_REACH } from '../world/base/lights';

/**
 * Einsatz-Anzeigen für „Operation Nachtfalke“, wie in einem Spiel statt in Sätzen:
 * Höhenmesser mit Skala, Sprunglicht, Gangart, Fortschrittsbalken, Tastenhinweis und Lageplan.
 */
export class OpsHud {
  private alt: HTMLDivElement;
  private altVal: HTMLElement;
  private altFill: HTMLElement;
  private altVs: HTMLElement;
  private row: HTMLDivElement;
  private lamp: HTMLDivElement;
  private gait: HTMLDivElement;
  private progress: HTMLDivElement;
  private prompt: HTMLDivElement;
  private mapBtn: HTMLButtonElement;
  private mapBox: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private edges: { el: HTMLDivElement; key: string }[] = [];
  private edgeTmp = new THREE.Vector3();
  private edgeNdc = new THREE.Vector3();
  private edgeList: { x: number; z: number; kind: GuardAlert; d: number }[] = [];
  private mapOpen = false;
  private toggleRequest = false;
  private last = '';

  constructor() {
    const hud = document.getElementById('hud')!;
    this.alt = document.createElement('div');
    this.alt.id = 'ops-alt';
    this.alt.hidden = true;
    this.alt.innerHTML = `
      <div class="cap">HÖHE</div>
      <div class="val"><b>0</b><small>m</small></div>
      <div class="tape"><i class="fill"></i>
        <i class="mark" style="bottom:${scale(220) * 100}%"><span>🪂</span></i>
        <i class="mark flare" style="bottom:${scale(12) * 100}%"><span>⏬</span></i>
      </div>
      <div class="vs">0</div>
      <div class="tag">ABFANGEN</div>`;
    hud.appendChild(this.alt);
    this.altVal = this.alt.querySelector('.val b')!;
    this.altFill = this.alt.querySelector('.fill')!;
    this.altVs = this.alt.querySelector('.vs')!;

    // unter der Zeit oben: Sprunglicht, Gangart, Fortschritt
    this.row = document.createElement('div');
    this.row.id = 'ops-row';
    this.row.innerHTML = `
      <div class="lamp" hidden><i></i><span class="lbl">SPRUNG</span><span class="km"></span></div>
      <div class="gait" hidden><span data-g="sneak">🐾</span><span data-g="walk">🚶</span><span data-g="run">🏃</span><span data-g="crouch" class="crouch">🧎</span></div>
      <div class="progress" hidden><span></span><b><i></i></b></div>`;
    document.getElementById('stealth')!.after(this.row);
    this.lamp = this.row.querySelector('.lamp')!;
    this.gait = this.row.querySelector('.gait')!;
    this.progress = this.row.querySelector('.progress')!;

    this.prompt = document.createElement('div');
    this.prompt.id = 'ops-prompt';
    this.prompt.hidden = true;
    hud.appendChild(this.prompt);

    // Lageplan: Knopf (Handy und Computer) und Karte
    this.mapBtn = document.createElement('button');
    this.mapBtn.id = 'ops-map-btn';
    this.mapBtn.innerHTML = '🗺<small>Lageplan</small>';
    this.mapBtn.hidden = true;
    this.mapBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.toggleRequest = true;
    });
    document.body.appendChild(this.mapBtn);
    this.mapBox = document.createElement('div');
    this.mapBox.id = 'ops-map';
    this.mapBox.hidden = true;
    this.mapBox.innerHTML = `<div class="head"><b>🗺 Lageplan</b><span>${'ontouchstart' in window ? 'Tippen zum Schließen' : 'L oder Klick zum Schließen'}</span></div><canvas></canvas>
      <div class="legend"><span><i class="me"></i>Du</span><span><i class="goal"></i>Ziel</span><span><i class="hole"></i>Loch im Zaun</span><span><i class="flood"></i>Flutlicht</span><span><i class="beam"></i>Scheinwerfer</span><span><i class="route"></i>Streifenweg</span></div>`;
    this.mapBox.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.toggleRequest = true;
    });
    document.body.appendChild(this.mapBox);
    this.canvas = this.mapBox.querySelector('canvas')!;
  }

  /**
   * Pfeile am Bildrand zu Wachen mit Hinweis (?, !?, !), die gerade nicht im Bild sind.
   * null = alle ausblenden.
   */
  setAlerts(list: readonly { pos: THREE.Vector3; kind: GuardAlert }[] | null, camera: THREE.Camera, player: THREE.Vector3) {
    const shown = this.edgeList;
    shown.length = 0;
    if (list) {
      const v = this.edgeTmp;
      for (const a of list) {
        const d = Math.hypot(a.pos.x - player.x, a.pos.z - player.z);
        if (d > EDGE_RANGE) continue;
        // in Kamera-Koordinaten: x rechts, y oben, z nach hinten
        v.set(a.pos.x, a.pos.y + 2.2, a.pos.z).applyMatrix4(camera.matrixWorldInverse);
        if (v.z < 0) {
          const p = this.edgeNdc.copy(v).applyMatrix4(camera.projectionMatrix);
          if (Math.abs(p.x) < 0.94 && Math.abs(p.y) < 0.9) continue; // im Bild: das Symbol über der Wache reicht
        }
        shown.push({ x: v.x, z: v.z, kind: a.kind, d });
      }
      // wichtigste zuerst: verfolgt, sucht, misstrauisch; dann die nächsten
      shown.sort((a, b) => EDGE_RANK[a.kind] - EDGE_RANK[b.kind] || a.d - b.d);
    }
    const w = window.innerWidth;
    const h = window.innerHeight;
    const touch = document.body.classList.contains('touch');
    for (let i = 0; i < EDGE_MAX; i++) {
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
        e = this.edges[i] = { el, key: '' };
      }
      // Richtung wie auf einem Radar von oben: oben = vorn, unten = hinter dir, Seiten = links/rechts
      let dx = a.x;
      let dy = a.z;
      if (Math.abs(dx) < 1e-3 && Math.abs(dy) < 1e-3) dx = 1;
      const len = Math.hypot(dx, dy);
      dx /= len;
      dy /= len;
      // Ränder frei lassen: oben die Anzeigen, unten am Handy Joystick und Knöpfe
      const mx = w / 2 - 34;
      const top = h / 2 - Math.min(96, h * 0.22);
      const bottom = h / 2 - (touch ? Math.min(250, h * 0.3) : 110);
      const t = Math.min(mx / Math.max(Math.abs(dx), 1e-6), (dy < 0 ? top : bottom) / Math.max(Math.abs(dy), 1e-6));
      const x = Math.round(w / 2 + dx * t);
      const y = Math.round(h / 2 + dy * t);
      const ang = Math.round((Math.atan2(dy, dx) * 180) / Math.PI);
      const key = `${a.kind}|${x}|${y}|${ang}`;
      if (key !== e.key) {
        e.key = key;
        e.el.className = `ops-edge ${a.kind}`;
        e.el.style.transform = `translate(${x}px, ${y}px)`;
        (e.el.firstChild as HTMLElement).style.transform = `rotate(${ang}deg)`;
        (e.el.lastChild as HTMLElement).textContent = EDGE_TEXT[a.kind];
      }
      if (e.el.hidden) e.el.hidden = false;
    }
  }

  /** Lageplan auf- oder zuklappen (Taste L) */
  toggleMap() {
    this.toggleRequest = true;
  }

  /** Lageplan gerade offen? */
  get mapShown() {
    return this.mapOpen;
  }

  /** null = nicht in der Mission: alles ausblenden */
  update(st: OpsState | null, touch: boolean, map: MapInfo | null) {
    if (this.toggleRequest) {
      this.toggleRequest = false;
      if (st) this.mapOpen = !this.mapOpen;
    }
    if (!st) {
      this.mapOpen = false;
      for (const el of [this.alt, this.lamp, this.gait, this.progress, this.prompt, this.mapBtn, this.mapBox]) el.hidden = true;
      return;
    }
    const air = st.phase === 'aboard' || st.phase === 'freefall' || st.phase === 'canopy';
    this.alt.hidden = !air;
    if (air) {
      this.altVal.textContent = String(Math.max(0, Math.round(st.agl)));
      this.altFill.style.height = `${scale(st.agl) * 100}%`;
      const vs = st.phase === 'aboard' ? 0 : st.vs;
      this.altVs.textContent = `${vs < -0.2 ? '▼' : vs > 0.2 ? '▲' : ''} ${Math.abs(vs).toFixed(1).replace('.', ',')} m/s`;
      this.alt.classList.toggle('low', st.phase === 'freefall' && st.agl < 350);
      this.alt.classList.toggle('flare', st.flare);
    }
    this.lamp.hidden = st.light === null;
    if (st.light) {
      this.lamp.className = `lamp ${st.light}`;
      this.lamp.querySelector('.km')!.textContent = st.light === 'turn' ? 'Neuer Anflug' : `Basis ${st.baseKm.toFixed(1).replace('.', ',')} km`;
    }
    const foot = st.phase === 'foot';
    this.gait.hidden = !foot;
    if (foot) {
      const key = `${st.gait}|${st.crouch}`;
      if (key !== this.last) {
        this.last = key;
        this.gait.querySelectorAll<HTMLElement>('span').forEach((s) => {
          const g = s.dataset.g;
          s.classList.toggle('on', g === 'crouch' ? st.crouch : st.gait === g);
        });
      }
    }
    this.progress.hidden = !st.progress;
    if (st.progress) {
      this.progress.querySelector('span')!.textContent = st.progress.label;
      this.progress.querySelector<HTMLElement>('i')!.style.width = `${Math.round(st.progress.value * 100)}%`;
    }
    // Tastenhinweis nur am Computer (am Handy gibt es den beschrifteten Knopf)
    const showPrompt = !touch && !!st.prompt;
    this.prompt.hidden = !showPrompt;
    if (showPrompt) {
      const html = `<kbd>${st.prompt!.key}</kbd> ${st.prompt!.text}`;
      if (this.prompt.dataset.html !== html) {
        this.prompt.dataset.html = html;
        this.prompt.innerHTML = html;
      }
    }
    this.mapBtn.hidden = false;
    this.mapBtn.classList.toggle('on', this.mapOpen);
    this.mapBox.hidden = !this.mapOpen;
    if (this.mapOpen && map) this.drawMap(map);
  }

  private drawMap(m: MapInfo) {
    const c = this.canvas;
    const rect = c.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(10, Math.round(rect.width * dpr));
    const h = Math.max(10, Math.round(rect.height * dpr));
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, w, h);
    const b = m.base;
    const player = b.local(m.player.x, m.player.z);
    const far = Math.abs(player.u) > 1800 || player.v > 1400 || player.v < -1000;
    if (far) this.drawOverview(g, w, h, m);
    else this.drawBase(g, w, h, m, player);
  }

  /** Plan der Basis in u/v; im Hochformat gedreht, damit die Bahn senkrecht steht */
  private drawBase(g: CanvasRenderingContext2D, w: number, h: number, m: MapInfo, player: { u: number; v: number }) {
    const L = m.base.layout();
    const f = L.fence;
    const pad = 60;
    const u0 = f.u0 - pad;
    const u1 = f.u1 + pad;
    const v0 = f.v0 - pad;
    const v1 = f.v1 + pad;
    const rotate = h > w;
    const spanX = rotate ? v1 - v0 : u1 - u0;
    const spanY = rotate ? u1 - u0 : v1 - v0;
    const k = Math.min(w / spanX, h / spanY);
    const ox = (w - spanX * k) / 2;
    const oy = (h - spanY * k) / 2;
    // u/v -> Bildpunkt (im Hochformat: Bahn von unten nach oben, Startrichtung nach oben)
    const P = (u: number, v: number): [number, number] =>
      rotate ? [ox + (v1 - v) * k, oy + (u1 - u) * k] : [ox + (u - u0) * k, oy + (v - v0) * k];
    const rectUV = (a0: number, a1: number, b0: number, b1: number) => {
      const [x0, y0] = P(a0, b0);
      const [x1, y1] = P(a1, b1);
      g.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    };
    const px = Math.min(2, window.devicePixelRatio || 1);
    // Gelände und Flächen
    g.fillStyle = '#1d2a1c';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#2a3a26';
    rectUV(f.u0, f.u1, f.v0, f.v1);
    g.fillStyle = '#4b5052';
    for (const [a0, a1, b0, b1] of L.paved) rectUV(a0, a1, b0, b1);
    g.fillStyle = '#5d6264';
    rectUV(-L.runway.length / 2, L.runway.length / 2, -L.runway.width / 2, L.runway.width / 2);
    // Gebäude
    g.fillStyle = '#8d8a80';
    for (const bx of L.buildings) rectUV(bx.u0, bx.u1, bx.v0, bx.v1);
    // Flutlicht: hell in der Mitte, zum Rand dunkler (dort ist man nur im Halbdunkel)
    for (const fl of L.floods) {
      const [x, y] = P(fl.u, fl.v);
      const r = fl.r * k;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(255,236,170,0.75)');
      grad.addColorStop(0.8, 'rgba(255,236,170,0.4)');
      grad.addColorStop(1, 'rgba(255,236,170,0.05)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    // Scheinwerfer-Bereiche
    for (const t of L.towers) {
      const [x, y] = P(t.u, t.v);
      g.fillStyle = 'rgba(255,230,140,0.16)';
      g.strokeStyle = 'rgba(255,230,140,0.55)';
      g.setLineDash([4 * px, 3 * px]);
      g.lineWidth = px;
      g.beginPath();
      g.arc(x, y, BEAM_REACH * k, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = '#ffd84a';
      g.fillRect(x - 3 * px, y - 3 * px, 6 * px, 6 * px);
    }
    // Streifenwege
    g.strokeStyle = 'rgba(255,110,90,0.75)';
    g.lineWidth = 1.5 * px;
    g.setLineDash([3 * px, 4 * px]);
    for (const r of m.routes) {
      if (r.length < 2) continue;
      g.beginPath();
      r.forEach((p, i) => {
        const [x, y] = P(p.u, p.v);
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      });
      if (r.length > 2) g.closePath();
      g.stroke();
    }
    g.setLineDash([]);
    g.fillStyle = 'rgba(255,110,90,0.9)';
    for (const r of m.routes) {
      if (r.length !== 1) continue;
      const [x, y] = P(r[0].u, r[0].v);
      g.beginPath();
      g.arc(x, y, 3.5 * px, 0, Math.PI * 2);
      g.fill();
    }
    // Zaun mit Tor und offenem Loch
    g.strokeStyle = '#c9cdd2';
    g.lineWidth = 2 * px;
    g.beginPath();
    const line = (a: [number, number], b: [number, number]) => {
      const [x0, y0] = P(a[0], a[1]);
      const [x1, y1] = P(b[0], b[1]);
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
    };
    const hw = 3;
    if (L.holeSide === 'v0') {
      line([f.u0, f.v0], [L.hole.u - hw, f.v0]);
      line([L.hole.u + hw, f.v0], [f.u1, f.v0]);
      line([f.u0, f.v0], [f.u0, f.v1]);
    } else {
      line([f.u0, f.v0], [f.u1, f.v0]);
      line([f.u0, f.v0], [f.u0, L.hole.v - hw]);
      line([f.u0, L.hole.v + hw], [f.u0, f.v1]);
    }
    line([f.u1, f.v0], [f.u1, f.v1]);
    line([f.u1, f.v1], [L.gate.to, f.v1]);
    line([L.gate.from, f.v1], [f.u0, f.v1]);
    g.stroke();
    const label = (text: string, u: number, v: number, color: string, size = 12) => {
      const [x, y] = P(u, v);
      g.font = `700 ${size * px}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(0,0,0,0.7)';
      g.strokeText(text, x, y);
      g.fillStyle = color;
      g.fillText(text, x, y);
    };
    const gateMid = (L.gate.from + L.gate.to) / 2;
    label('Tor', gateMid, f.v1 + 22, '#c9cdd2', 11);
    // Loch im Zaun: auffällig markiert
    {
      const [x, y] = P(L.hole.u, L.hole.v);
      g.strokeStyle = '#ffd84a';
      g.lineWidth = 2.5 * px;
      g.beginPath();
      g.arc(x, y, 9 * px, 0, Math.PI * 2);
      g.stroke();
      const out = L.holeSide === 'v0' ? [L.hole.u, L.hole.v - (rotate ? 45 : 32)] : [L.hole.u - 45, L.hole.v];
      label('Loch', out[0], out[1], '#ffd84a', 13);
    }
    // MiG-29
    {
      const [x, y] = P(L.mig.u, L.mig.v);
      g.fillStyle = m.goal === 'mig' ? '#3ddc5a' : '#9ad7a6';
      g.beginPath();
      g.arc(x, y, 7 * px, 0, Math.PI * 2);
      g.fill();
      if (rotate) label('✈ MiG-29', L.mig.u, L.mig.v + 60, '#3ddc5a', 13);
      else label('✈ MiG-29', L.mig.u, L.mig.v + 30, '#3ddc5a', 13);
    }
    // Ziel-Ring
    const goal = m.goal === 'hole' ? L.hole : m.goal === 'mig' ? L.mig : null;
    if (goal) {
      const [x, y] = P(goal.u, goal.v);
      const pulse = 12 + 4 * Math.sin(performance.now() / 200);
      g.strokeStyle = '#3ddc5a';
      g.lineWidth = 2 * px;
      g.beginPath();
      g.arc(x, y, pulse * px, 0, Math.PI * 2);
      g.stroke();
    }
    // Spieler: Pfeil in Blickrichtung (außerhalb am Rand)
    const fwd = { x: -Math.sin(m.heading), z: -Math.cos(m.heading) };
    const du = fwd.x * m.base.dir.x + fwd.z * m.base.dir.z;
    const dv = fwd.x * m.base.side.x + fwd.z * m.base.side.z;
    const [sx, sy] = P(player.u, player.v);
    const [tx, ty] = P(player.u + du, player.v + dv);
    const ang = Math.atan2(ty - sy, tx - sx);
    const cx = THREE.MathUtils.clamp(sx, 14 * px, w - 14 * px);
    const cy = THREE.MathUtils.clamp(sy, 14 * px, h - 14 * px);
    g.save();
    g.translate(cx, cy);
    g.rotate(ang);
    g.fillStyle = '#4fc3ff';
    g.strokeStyle = '#fff';
    g.lineWidth = 1.5 * px;
    g.beginPath();
    g.moveTo(9 * px, 0);
    g.lineTo(-6 * px, 6 * px);
    g.lineTo(-3 * px, 0);
    g.lineTo(-6 * px, -6 * px);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
    // Norden
    const nu = -m.base.dir.z;
    const nv = -m.base.side.z;
    const [ax, ay] = P(0, 0);
    const [bx, by] = P(nu, nv);
    const na = Math.atan2(by - ay, bx - ax);
    const nx = w - 22 * px;
    const ny = 22 * px;
    g.save();
    g.translate(nx, ny);
    g.rotate(na + Math.PI / 2);
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(0, -12 * px);
    g.lineTo(5 * px, 4 * px);
    g.lineTo(-5 * px, 4 * px);
    g.closePath();
    g.fill();
    g.restore();
    g.font = `700 ${11 * Math.min(2, px)}px system-ui`;
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.fillText('N', nx, ny + 18 * px);
  }

  /** Übersicht im Heimflug: Basis, Heimatflugplatz und eigene Position (Norden oben) */
  private drawOverview(g: CanvasRenderingContext2D, w: number, h: number, m: MapInfo) {
    const pts = [m.base.center, m.home, m.player];
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (const p of pts) {
      x0 = Math.min(x0, p.x);
      x1 = Math.max(x1, p.x);
      z0 = Math.min(z0, p.z);
      z1 = Math.max(z1, p.z);
    }
    const pad = 2500;
    x0 -= pad;
    x1 += pad;
    z0 -= pad;
    z1 += pad;
    const k = Math.min(w / (x1 - x0), h / (z1 - z0));
    const ox = (w - (x1 - x0) * k) / 2;
    const oy = (h - (z1 - z0) * k) / 2;
    const P = (x: number, z: number): [number, number] => [ox + (x - x0) * k, oy + (z - z0) * k];
    const px = Math.min(2, window.devicePixelRatio || 1);
    g.fillStyle = '#1d2a1c';
    g.fillRect(0, 0, w, h);
    const mark = (p: THREE.Vector3, color: string, text: string) => {
      const [x, y] = P(p.x, p.z);
      g.fillStyle = color;
      g.beginPath();
      g.arc(x, y, 7 * px, 0, Math.PI * 2);
      g.fill();
      g.font = `700 ${13 * px}px system-ui`;
      g.textAlign = 'center';
      g.fillText(text, x, y - 14 * px);
    };
    const [hx, hy] = P(m.home.x, m.home.z);
    const [px0, py0] = P(m.player.x, m.player.z);
    g.strokeStyle = 'rgba(61,220,90,0.7)';
    g.setLineDash([6 * px, 6 * px]);
    g.lineWidth = 2 * px;
    g.beginPath();
    g.moveTo(px0, py0);
    g.lineTo(hx, hy);
    g.stroke();
    g.setLineDash([]);
    mark(m.base.center, '#ff6e5a', 'Feindbasis');
    mark(m.home, '#3ddc5a', 'Unterwössen');
    g.save();
    g.translate(px0, py0);
    g.rotate(Math.atan2(-Math.cos(m.heading), -Math.sin(m.heading)));
    g.fillStyle = '#4fc3ff';
    g.beginPath();
    g.moveTo(10 * px, 0);
    g.lineTo(-7 * px, 7 * px);
    g.lineTo(-7 * px, -7 * px);
    g.closePath();
    g.fill();
    g.restore();
    g.font = `700 ${11 * px}px system-ui`;
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.fillText('▲ N', w - 24 * px, 20 * px);
  }
}

export interface MapInfo {
  base: EnemyBase;
  player: THREE.Vector3;
  heading: number;
  home: THREE.Vector3;
  goal: 'hole' | 'mig' | 'home' | null;
  /** Streifenwege (u/v); ein Punkt = Posten */
  routes: { u: number; v: number }[][];
}

/** Pfeile am Bildrand: höchstens so viele, bis zu dieser Entfernung (m) */
const EDGE_MAX = 4;
const EDGE_RANGE = 160;
const EDGE_RANK: Record<GuardAlert, number> = { x: 0, s: 1, q: 2 };
const EDGE_TEXT: Record<GuardAlert, string> = { x: '!', s: '!?', q: '?' };

/** Skala des Höhenmessers: Wurzel, damit 12 m und 1 500 m beide lesbar sind */
function scale(agl: number) {
  return THREE.MathUtils.clamp(Math.sqrt(Math.max(0, agl) / 1500), 0, 1);
}
