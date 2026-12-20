import { getVehicle, UPGRADES, VEHICLES, VehicleStats } from '../vehicles';
import { formatTime } from '../util/format';
import { GameMode, resetSave, SaveData, ScoreEntry, Settings, writeSave } from '../game/save';
import type { Mission } from '../game/missions';
import { TIMES, WEATHER, weatherInfo, WeatherKind, formatClock } from '../world/weather';
import type { LaunchKind } from '../game/launch';

const ICON: Record<string, string> = { plane: '✈', heli: '🚁', glider: '🦅', person: '🪂' };

const maxSpeed = Math.max(...VEHICLES.map((v) => v.maxSpeed));

const SETTING_LABELS: [keyof Settings, string][] = [
  ['traffic', '✈ Andere Flugzeuge (ausweichen!)'],
  ['beacons', '🔦 Lichtsäulen über den Münzen'],
  ['pointer', '➤ Wegweiser-Pfeil'],
  ['sound', '🔔 Töne'],
  ['engine', '🔊 Motorgeräusch'],
  ['wind', '🌬 Böiger Wind (schwerer)'],
];

const MODES: { id: GameMode; title: string }[] = [
  { id: 'coins', title: '🪙 Münzen sammeln' },
  { id: 'race', title: '⏱ Ringrennen' },
  { id: 'missions', title: '🎯 Missionen' },
  { id: 'free', title: '🕊 Freiflug' },
  { id: 'volcano', title: '🌋 Vulkan Hochplatte' },
];

type Tab = 'play' | 'hangar' | 'records' | 'settings';

export type StartHandler = (vehicle: VehicleStats, mode: GameMode, mission: Mission | null) => void;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Hauptmenü mit Spielmodus, Hangar (Shop), Bestenliste und Einstellungen. */
export class PlaneMenu {
  private root: HTMLDivElement;
  private body: HTMLDivElement;
  private startBtn: HTMLButtonElement;
  private tab: Tab = 'play';
  private onStart: StartHandler = () => {};
  private confirmReset = false;
  private flash = '';
  visible = false;

  constructor(
    private save: SaveData,
    private missions: Mission[],
    private onSettingsChange: () => void,
  ) {
    this.root = document.createElement('div');
    this.root.id = 'menu';
    this.root.hidden = true;
    this.root.innerHTML = `
      <h1>Flugsimulator Schleching</h1>
      <p class="coins">🪙 <b id="menu-coins">0</b> Punkte</p>
      <nav class="tabs">
        <button data-tab="play">Spielen</button>
        <button data-tab="hangar">Hangar</button>
        <button data-tab="records">Rekorde</button>
        <button data-tab="settings">Einstellungen</button>
      </nav>
      <div class="menu-body"></div>
      <button class="start">Los geht's! ✈</button>`;
    document.body.appendChild(this.root);
    this.body = this.root.querySelector('.menu-body')!;
    this.startBtn = this.root.querySelector('.start')!;

    this.root.addEventListener('click', (e) => this.handleClick(e));
    this.root.addEventListener('change', (e) => {
      const box = e.target as HTMLInputElement;
      if (box.dataset.setting) {
        this.save.settings[box.dataset.setting as keyof Settings] = box.checked;
        this.onSettingsChange();
      } else if (box.dataset.clock !== undefined) {
        this.save.clockRuns = box.checked;
        this.onSettingsChange();
      } else if (box.dataset.upgrade) {
        this.save.upgrades[box.dataset.upgrade] = box.checked;
        writeSave(this.save);
      }
    });
    window.addEventListener('keydown', (e) => {
      if (!this.visible) return;
      const owned = this.ownedVehicles();
      const i = owned.findIndex((v) => v.id === this.save.plane);
      if (e.code === 'ArrowLeft') this.save.plane = owned[(i + owned.length - 1) % owned.length].id;
      else if (e.code === 'ArrowRight') this.save.plane = owned[(i + 1) % owned.length].id;
      else if (e.code === 'Enter') {
        e.preventDefault();
        this.start();
        return;
      } else return;
      e.preventDefault();
      this.render();
    });
  }

  show(onStart: StartHandler) {
    this.onStart = onStart;
    this.root.hidden = false;
    this.visible = true;
    this.flash = '';
    this.render();
  }

  private ownedVehicles() {
    return VEHICLES.filter((v) => this.save.owned.includes(v.id));
  }

  private get mission(): Mission {
    return this.missions.find((m) => m.id === this.save.mission) ?? this.missions[0];
  }

  /** Warum man (noch) nicht starten kann – oder null */
  private blocker(): string | null {
    const v = getVehicle(this.save.plane);
    if (!this.save.owned.includes(v.id)) return 'Erst im Hangar kaufen';
    if (this.save.mode === 'missions' && this.mission.anyVehicle) return null;
    if (this.save.mode === 'missions' && this.mission.heliOnly && v.kind !== 'heli') return 'Dafür brauchst du einen Hubschrauber 🚁';
    if (this.save.mode === 'missions' && this.mission.waterBomber && !(v.kind === 'heli' || (v.kind === 'plane' && v.amphibian))) return 'Dafür brauchst du den Pelikan oder einen Hubschrauber 🚒';
    return null;
  }

  private handleClick(e: Event) {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tab],[data-mode],[data-mission],[data-vehicle],[data-buy],[data-buy-upgrade],[data-action],[data-weather],[data-hour],[data-launch]');
    if (!el || !this.root.contains(el)) return;
    const d = el.dataset;
    if (d.tab) this.tab = d.tab as Tab;
    else if (d.mode) this.save.mode = d.mode as GameMode;
    else if (d.mission) this.save.mission = d.mission;
    else if (d.vehicle) this.save.plane = d.vehicle;
    else if (d.weather) {
      this.save.weather = d.weather as WeatherKind;
      this.onSettingsChange();
    } else if (d.hour) {
      this.save.hour = Number(d.hour);
      this.onSettingsChange();
    } else if (d.launch) this.save.launch = d.launch as LaunchKind;
    else if (d.buy) this.buyVehicle(d.buy);
    else if (d.buyUpgrade) this.buyUpgrade(d.buyUpgrade);
    else if (d.action === 'start') return this.start();
    else if (d.action === 'reset') {
      if (!this.confirmReset) this.confirmReset = true;
      else {
        Object.assign(this.save, resetSave());
        this.confirmReset = false;
        this.onSettingsChange();
        this.flash = 'Spielstand gelöscht.';
      }
    }
    if (d.action !== 'reset') this.confirmReset = false;
    writeSave(this.save);
    this.render();
  }

  private buyVehicle(id: string) {
    const v = getVehicle(id);
    if (this.save.owned.includes(id) || this.save.coins < v.price || (v.kind === 'plane' && v.unlockMission)) return;
    this.save.coins -= v.price;
    this.save.owned.push(id);
    this.save.plane = id;
    this.flash = `🎉 ${v.name} gehört jetzt dir!`;
  }

  private buyUpgrade(id: string) {
    const u = UPGRADES.find((x) => x.id === id);
    if (!u || id in this.save.upgrades || this.save.coins < u.price) return;
    this.save.coins -= u.price;
    this.save.upgrades[id] = true;
    this.flash = `🎉 ${u.name} gekauft!`;
  }

  private start() {
    if (this.blocker()) return;
    this.root.hidden = true;
    // erst im nächsten Bild als geschlossen melden, damit die Leertaste nicht gleich "Neustart" auslöst
    requestAnimationFrame(() => (this.visible = false));
    this.onStart(getVehicle(this.save.plane), this.save.mode, this.save.mode === 'missions' ? this.mission : null);
  }

  private render() {
    const s = this.save;
    if (!s.owned.includes(s.plane)) s.plane = 'piccolo';
    this.root.querySelector('#menu-coins')!.textContent = String(s.coins);
    this.root.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.classList.toggle('selected', b.dataset.tab === this.tab));
    const scroll = this.root.scrollTop;
    this.body.innerHTML =
      (this.flash ? `<p class="flash">${esc(this.flash)}</p>` : '') +
      { play: () => this.renderPlay(), hangar: () => this.renderHangar(), records: () => this.renderRecords(), settings: () => this.renderSettings() }[this.tab]();
    this.root.scrollTop = scroll;
    const blocker = this.blocker();
    this.startBtn.dataset.action = 'start';
    this.startBtn.disabled = !!blocker;
    const jump = s.mode === 'missions' && this.mission.anyVehicle;
    this.startBtn.textContent = blocker ?? (jump ? `Los geht's – Absprung! 🪂` : `Los geht's mit ${getVehicle(s.plane).name}! ${ICON[getVehicle(s.plane).kind]}`);
  }

  private renderPlay(): string {
    const s = this.save;
    const v = getVehicle(s.plane);
    const best = s.bestTimes[v.id];
    const missionsDone = this.missions.filter((m) => m.id in s.missions).length;
    const sub: Record<GameMode, string> = {
      coins: `Bester Flug: ${s.bestFlight} Punkte`,
      race: best ? `Bestzeit: ${formatTime(best)}` : 'Noch keine Zeit',
      missions: `${missionsDone} von ${this.missions.length} geschafft`,
      free: 'Starte vom Flugplatz',
      volcano: s.bestVolcano ? `Rekord: ${s.bestVolcano} Punkte` : 'Die Hochplatte bricht aus!',
    };
    let html = `<h2>Was willst du spielen?</h2><div class="modes">${MODES.map(
      (m) => `<button class="mode${m.id === s.mode ? ' selected' : ''}" data-mode="${m.id}"><b>${m.title}</b><small>${sub[m.id]}</small></button>`,
    ).join('')}</div>`;

    if (s.mode === 'missions') {
      html += `<h2>Wähle eine Mission</h2><div class="missions">${this.missions
        .map((m) => {
          const done = s.missions[m.id];
          const reward = done !== undefined ? `+${Math.max(5, Math.round(m.reward / 4))} 🪙 (nochmal)` : `+${m.reward} 🪙`;
          return `<button class="mission${m.id === s.mission ? ' selected' : ''}" data-mission="${m.id}">
            <b>${m.name}${done !== undefined ? ' ✅' : ''}</b>
            <small>${esc(m.description)}</small>
            <span class="tags">${m.heliOnly ? '<i>🚁 nur Hubschrauber</i>' : ''}${m.waterBomber ? '<i>🚒 Pelikan oder 🚁</i>' : ''}${m.anyVehicle ? '<i>🪂 Fallschirm, zu Fuß und MiG-29</i>' : ''}<i>${reward}</i>${done !== undefined ? `<i>Bestzeit ${formatTime(done)}</i>` : ''}</span>
          </button>`;
        })
        .join('')}</div>`;
    }

    const provided = s.mode === 'missions' && this.mission.anyVehicle;
    if (provided) {
      html += `<p class="hint">🪂 Für diese Mission brauchst du kein eigenes Fluggerät: Du springst aus einer Hercules ab und fliegst mit der erbeuteten MiG-29 zurück.<br />
        🌆 Die Mission spielt immer in der Abenddämmerung (Uhrzeit unten gilt hier nicht). Die Wachen sehen dich nur in ihren Lichtkegeln, hören dich aber, wenn du nicht schleichst.<br />
        ${document.body.classList.contains('touch') ? 'Steuerung: Joystick in die Richtung schieben, in die du laufen willst (wenig = schleichen, ganz = gehen), 🏃 halten = rennen, 🧎 = ducken. Grüner Knopf = Aktion; am Schirm kurz vor dem Boden halten = abfangen.' : 'Steuerung: Pfeiltasten laufen und lenken, W/S Tempo, Shift schleichen, E Aktion (springen, Schirm öffnen, einsteigen); am Schirm ↓ oder E halten = abfangen.'}</p>`;
    } else {
      html += `<h2>Dein Fluggerät</h2><div class="cards">${this.ownedVehicles()
        .map((x) => this.vehicleCard(x, x.id === v.id, false))
        .join('')}</div>`;
    }
    if (v.kind === 'glider' && !provided) {
      const launches: { id: LaunchKind; title: string; text: string }[] = [
        { id: 'winch', title: '🪝 Windenstart', text: 'Die Winde zieht dich in 30 Sekunden auf ca. 350 m. Nach dem Abheben steil hochziehen!' },
        { id: 'aerotow', title: '🛩 Flugzeugschlepp', text: 'Ein Motorflugzeug schleppt dich am Seil auf 650 m. Bleib genau dahinter.' },
      ];
      html += `<h2>Wie startest du?</h2><div class="chips launch">${launches
        .map((l) => `<button class="chip${s.launch === l.id ? ' selected' : ''}" data-launch="${l.id}">${l.title}<small>${l.text}</small></button>`)
        .join('')}</div>`;
    }
    const locked = VEHICLES.length - s.owned.length;
    if (locked > 0) html += `<p class="hint"><button class="link" data-tab="hangar">🔒 ${locked} weitere im Hangar – mit Punkten freischalten</button></p>`;

    const hints: Record<GameMode, string> = {
      coins: 'Sammle Münzen: gold = 1 Punkt, blau = 5 Punkte. Alle Münzen geschafft = 50 Bonuspunkte.',
      race: 'Flieg durch alle Ringe in der richtigen Reihenfolge. Die Zeit startet am grünen Ring und stoppt am weißen Zielring.',
      missions: 'Für jede Mission gibt es Punkte – beim ersten Mal die volle Belohnung.',
      free:
        v.kind === 'glider'
          ? 'Segelflug: Starte vom Flugplatz und such dir Aufwind – unter Quellwolken, über sonnigen Hängen oder am Hang, gegen den der Wind bläst. Das Vario piept, wenn es steigt.'
          : 'Kein Ziel, keine Zeit: einfach fliegen. Du startest auf dem Flugplatz bei Schleching.',
      volcano:
        'Die Hochplatte ist ein Vulkan geworden! Je näher du am Krater fliegst, desto schneller gibt es Punkte. Weich den Lavabomben aus, flieg nicht zu lange durch die Asche und nicht zu tief über die Lava.',
    };
    html += `<p class="hint">${hints[s.mode]}</p>`;
    html += this.renderWeather();
    return html;
  }

  private renderWeather(): string {
    const s = this.save;
    const w = weatherInfo(s.weather);
    const nearest = TIMES.reduce((a, b) => (Math.abs(b.hour - s.hour) < Math.abs(a.hour - s.hour) ? b : a));
    return `<h2>Wetter und Tageszeit</h2>
      <div class="chips">${WEATHER.map((x) => `<button class="chip${x.id === s.weather ? ' selected' : ''}" data-weather="${x.id}">${x.title}</button>`).join('')}</div>
      <p class="hint">${esc(w.hint)}</p>
      <div class="chips">${TIMES.map((t) => `<button class="chip${t === nearest ? ' selected' : ''}" data-hour="${t.hour}">${t.title}<small>${formatClock(t.hour)} Uhr</small></button>`).join('')}</div>
      <label class="clock-run"><input type="checkbox" data-clock ${s.clockRuns ? 'checked' : ''}/> 🕐 Uhr läuft weiter (1 Stunde pro Minute)</label>`;
  }

  private vehicleCard(v: VehicleStats, selected: boolean, shop: boolean): string {
    const owned = this.save.owned.includes(v.id);
    let action = '';
    if (shop) {
      if (owned) action = `<span class="owned">✅ Gehört dir</span>`;
      else if (v.kind === 'plane' && v.unlockMission) action = `<span class="price">🎖 Belohnung für die Mission „Operation Nachtfalke“</span>`;
      else if (this.save.coins >= v.price) action = `<span class="buy" data-buy="${v.id}">Kaufen für ${v.price} 🪙</span>`;
      else action = `<span class="price">🔒 ${v.price} 🪙 <small>(dir fehlen ${v.price - this.save.coins})</small></span>`;
    }
    const attr = shop ? (owned ? `data-vehicle="${v.id}"` : '') : `data-vehicle="${v.id}"`;
    return `<div role="button" tabindex="0" class="card${selected ? ' selected' : ''}${!owned ? ' locked' : ''}" ${attr}>
      <b>${ICON[v.kind]} ${v.name}</b>
      <small>${esc(v.description)}</small>
      <span class="stat">Tempo<i style="width:${Math.round((v.maxSpeed / maxSpeed) * 100)}%"></i></span>
      <span class="stat">Wendigkeit<i style="width:${Math.round(v.agility * 100)}%"></i></span>
      <span class="speed">bis ${Math.round(v.maxSpeed * 3.6)} km/h</span>
      ${action}
    </div>`;
  }

  private renderHangar(): string {
    const s = this.save;
    return `<h2>Fluggeräte</h2>
      <div class="cards">${VEHICLES.map((v) => this.vehicleCard(v, v.id === s.plane, true)).join('')}</div>
      <h2>Extras</h2>
      <div class="cards">${UPGRADES.map((u) => {
        const owned = u.id in s.upgrades;
        const action = owned
          ? `<label class="toggle"><input type="checkbox" data-upgrade="${u.id}" ${s.upgrades[u.id] ? 'checked' : ''}/> eingeschaltet</label>`
          : s.coins >= u.price
            ? `<span class="buy" data-buy-upgrade="${u.id}">Kaufen für ${u.price} 🪙</span>`
            : `<span class="price">🔒 ${u.price} 🪙 <small>(dir fehlen ${u.price - s.coins})</small></span>`;
        return `<div class="card upgrade${owned ? '' : ' locked'}"><b>${u.name}</b><small>${esc(u.description)}</small>${action}</div>`;
      }).join('')}</div>
      <p class="hint">Punkte bekommst du für Münzen, Ringrennen und Missionen.</p>`;
  }

  private renderRecords(): string {
    const s = this.save;
    const table = (title: string, list: ScoreEntry[], fmt: (v: number) => string) =>
      `<h2>${title}</h2>${
        list.length
          ? `<table class="scores">${list.map((e, i) => `<tr><td>${['🥇', '🥈', '🥉', '4.', '5.'][i]}</td><td>${fmt(e.value)}</td><td>${esc(e.vehicle)}</td><td>${esc(e.date)}</td></tr>`).join('')}</table>`
          : '<p class="hint">Noch keine Einträge – flieg los!</p>'
      }`;
    const missionRows = this.missions
      .map((m) => `<tr><td>${m.name}</td><td>${m.id in s.missions ? formatTime(s.missions[m.id]) : '–'}</td></tr>`)
      .join('');
    return (
      table('🪙 Meiste Münzen in einem Flug', s.highscores.coins, (v) => `${v} Punkte`) +
      table('⏱ Schnellste Ringrennen', s.highscores.race, formatTime) +
      table('🌋 Bester Flug am Vulkan', s.highscores.volcano, (v) => `${v} Punkte`) +
      `<h2>🎯 Missionen</h2><table class="scores">${missionRows}</table>`
    );
  }

  private renderSettings(): string {
    const s = this.save;
    return `<h2>Einstellungen</h2>
      <div class="settings">${SETTING_LABELS.map(
        ([key, label]) => `<label><input type="checkbox" data-setting="${key}" ${s.settings[key] ? 'checked' : ''}/> ${label}</label>`,
      ).join('')}</div>
      <h2>Spielstand</h2>
      <p><button class="danger" data-action="reset">${this.confirmReset ? 'Wirklich alles löschen? Nochmal tippen' : 'Spielstand zurücksetzen'}</button></p>
      <h2>Kartendaten</h2>
      <p class="hint">Gelände, Gewässer, Wald, Straßen und Gebäude: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap-Mitwirkende</a> (ODbL). Höhen: AWS Terrain Tiles (Copernicus, SRTM, data.gv.at u. a.).</p>`;
  }
}
