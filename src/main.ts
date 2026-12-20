import * as THREE from 'three';
import { Terrain, TerrainRenderer } from './world/terrain';
import { createSky } from './world/sky';
import { Scenery } from './world/scenery';
import { createMajorFeatures } from './world/mapfeatures';
import { Airfield } from './world/airfield';
import { geoToWorld } from './world/places';
import { Explosion, Shadow, Wind } from './world/effects';
import { Volcano } from './world/volcano';
import { AirMass } from './world/airmass';
import { NightLights } from './world/nightlights';
import { formatClock, weatherInfo } from './world/weather';
import { createPhysics, getVehicle, VehicleStats, withTurbo } from './vehicles';
import { paintGold, VehicleModel, VehiclePhysics } from './vehicles/vehicle';
import { HeliPhysics } from './physics/heliPhysics';
import { GliderPhysics } from './physics/gliderPhysics';
import { Launch, LaunchEvent } from './game/launch';
import { FireMission } from './game/firefight';
import { Infiltration, MISSION_HOUR, OpsState } from './game/infiltration';
import { OpsHud } from './ui/opsHud';
import { PersonPhysics } from './physics/personPhysics';
import { animatePerson, HIP, PERSON } from './vehicles/person';
import { Cockpit } from './ui/cockpit';
import { CoinField } from './game/coins';
import { Race } from './game/race';
import { Traffic } from './game/traffic';
import { Mission, Missions } from './game/missions';
import { addHighscore, formatTime, GameMode, loadSave, writeSave } from './game/save';
import { Sound } from './game/sound';
import { Input } from './input';
import { Hud } from './ui/hud';
import { Messages } from './ui/messages';
import { TouchControls } from './ui/touch';
import { PlaneMenu } from './ui/menu';

// ---------- Grundaufbau ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
document.getElementById('app')!.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.5, 40000);
/** Im Cockpit verdeckt das Instrumentenbrett den unteren Teil: Blickmitte nach oben schieben */
let panelHeight = 0;
function updateProjection() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (panelHeight > 0) {
    camera.setViewOffset(w, h + panelHeight, 0, panelHeight, w, h);
    camera.aspect = w / (h + panelHeight);
  } else {
    camera.clearViewOffset();
    camera.aspect = w / h;
  }
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (panelHeight > 0) panelHeight = cockpit.panelHeight;
  updateProjection();
});

const START = new THREE.Vector3(0, 0, 3000); // südlich von Schleching, Blick nach Norden

const sky = createSky(scene);
const terrain = await Terrain.load('schleching');
const terrainRenderer = new TerrainRenderer(terrain);
terrainRenderer.buildAll(START);
scene.add(terrainRenderer.group);
const airfield = new Airfield(terrain);
scene.add(airfield.group);
const missions = new Missions(terrain, airfield);
scene.add(missions.group, missions.decor);
const infil = new Infiltration(terrain, airfield);
scene.add(infil.group);
const keepFree = (x: number, z: number) => airfield.blocks(x, z) || missions.blocks(x, z) || infil.base.blocks(x, z);
scene.add(createMajorFeatures(terrain, keepFree));
// Auf Handy und Tablet: Häuser und Bäume nicht ganz so weit zeigen
const lowDetail = window.matchMedia('(pointer: coarse)').matches;
const scenery = await Scenery.load(terrain, 'schleching', keepFree, lowDetail);
scenery.buildAll(START);
scene.add(scenery.group);
const coins = new CoinField(terrain);
scene.add(coins.group);
const race = new Race(terrain);
scene.add(race.group);
const traffic = new Traffic(terrain);
scene.add(traffic.group);
const shadow = new Shadow();
scene.add(shadow.mesh);
const explosion = new Explosion();
scene.add(explosion.group);
const wind = new Wind();
const volcano = new Volcano(terrain);
scene.add(volcano.group, volcano.lightObject);
volcano.onBlast = (d) => sound.rumble(THREE.MathUtils.clamp(1 - d / 12000, 0, 1));
const airmass = new AirMass(terrain);
scene.add(airmass.group);
// Über dem Lavasee steigt heiße Luft: kräftiger Aufwind
airmass.extraLift = (x, y, z) => {
  if (!volcano.visible) return 0;
  const c = volcano.crater;
  if (y > c.y + 2200) return 0;
  const r2 = (x - c.x) ** 2 + (z - c.z) ** 2;
  return 6.5 * Math.exp(-r2 / (500 * 500));
};
const nightLights = new NightLights(terrain, airfield);
scene.add(nightLights.group);
const launch = new Launch(terrain, airfield);
scene.add(launch.group);
const fire = new FireMission(terrain);
scene.add(fire.group);
missions.list.push(fire.mission);
missions.list.push(infil.mission);

// ---------- Orte ----------
// Echte Orte, Inseln und Gipfel aus OpenStreetMap; angezeigt wird der nächstgelegene
const PLACE_RADIUS: Record<string, number> = { town: 1500, village: 1000, hamlet: 350, island: 600, islet: 250, peak: 700 };
const PLACES = [
  { name: 'Flugplatz Unterwössen', pos: new THREE.Vector2(airfield.center.x, airfield.center.z), radius: 500 },
  ...(terrain.features.places ?? []).map((p) => ({
    name: p.kind === 'peak' && p.ele ? `${p.name} (${p.ele} m)` : p.name,
    pos: new THREE.Vector2(p.x, p.z),
    radius: PLACE_RADIUS[p.kind] ?? 500,
  })),
];
if (!terrain.features.places) PLACES.push({ name: 'Schleching', pos: geoToWorld(terrain, 47.7225, 12.3936), radius: 1200 });

function placeName(x: number, z: number): string {
  const here = new THREE.Vector2(x, z);
  if (PLACES[0].pos.distanceTo(here) < PLACES[0].radius) return PLACES[0].name;
  let best = '';
  let bestScore = 1;
  for (const p of PLACES) {
    const score = p.pos.distanceTo(here) / p.radius;
    if (score < bestScore) {
      bestScore = score;
      best = p.name;
    }
  }
  return best || terrain.lakeName(x, z);
}

// ---------- Spielzustand ----------
const save = loadSave();
const input = new Input();
const touch = new TouchControls();
const sound = new Sound();
const hud = new Hud();
/** Meldung in der Bildmitte: Ergebnis, Pause, Gebietsgrenze, Kurzmeldung, Hinweis */
const msgs = new Messages((t) => hud.setMessage(t));
const menu = new PlaneMenu(save, missions.list, applySettings);
const cockpit = new Cockpit(touch.enabled);
/** Uhrzeit im Spiel (Stunden) */
let hour = save.hour;
let skyTimer = 0;
/** Abwurfknopf gedrückt (wird in der Simulation verbraucht) */
let dropRequest = false;
/** Aktionstaste gedrückt (springen, Schirm öffnen, einsteigen) */
let actionRequest = false;
/** Einsatz-Anzeigen (Operation Nachtfalke) */
const ops = new OpsHud();
let opsState: OpsState | null = null;
/** Handy: Blickrichtung beim Antippen des Joysticks (zu Fuß) */
let stickRef = 0;
let stickTouchSeen = -1;
/** Tatsächliche Geschwindigkeit (mit Wind) und Steigen */
const velocity = new THREE.Vector3();
let climb = 0;
let turnRate = 0;
let lastHeading = 0;
let slipEstimate = 0;
let wingRest = 0;
hud.show();

type State = 'menu' | 'flying' | 'crashed' | 'finished';
let state: State = 'menu';
let mode: GameMode = save.mode;
let mission: Mission | null = null;
let cameraMode: 'chase' | 'cockpit' = 'chase';
let invertPitch = false;
let assist = true;
let paused = false;
let pauseShown = false;
let hintShown = false;
/** Zeitraffer: 1 = normal, 1.5, 2 oder 3 = schneller */
let timeScale = [1, 1.5, 2, 3].includes(save.timeScale) ? save.timeScale : 1;

function showTimeScale() {
  hud.setTimeScale(timeScale);
  touch.setSpeedLabel(`${String(timeScale).replace('.', ',')}×`);
}
let outsideTime = 0;
let flightScore = 0;
/** Punkte am Vulkan (mit Nachkommastellen; angezeigt wird ganzzahlig) */
let volcanoPoints = 0;
let volcanoWarning: string | null = null;
let wasOnGround = false;

let stats: VehicleStats = getVehicle(save.plane);
let vehicle: VehiclePhysics = createPhysics(stats);
let model: VehicleModel = stats.build();
scene.add(model.model);

/** Fluggerät wechseln (mit Extras aus dem Hangar, außer bei gestellten Fluggeräten). */
function setVehicle(base: VehicleStats, extras = true) {
  scene.remove(model.model);
  stats = extras && save.upgrades.turbo ? withTurbo(base) : base;
  vehicle = createPhysics(stats);
  if (vehicle instanceof HeliPhysics) vehicle.autoCenter = !touch.enabled;
  model = base.build();
  if (extras && save.upgrades.gold) paintGold(model.model);
  scene.add(model.model);
  hud.setVehicleKind(stats.kind, isFireMission() && canFightFire(), isInfil());
  touch.setVehicleKind(stats.kind);
  if (stats.kind !== 'person') {
    cockpit.setKind(stats.kind);
    nightLights.attach(model.model, stats.size);
  }
}

/** Läuft gerade die Mission „Operation Nachtfalke“? */
function isInfil() {
  return mode === 'missions' && mission?.id === infil.mission.id;
}

function isFireMission() {
  return mode === 'missions' && mission?.id === fire.mission.id;
}

/** Kann dieses Fluggerät Löschwasser tragen? */
function canFightFire() {
  return stats.kind === 'heli' || (stats.kind === 'plane' && !!stats.amphibian);
}

/** Wetter und Uhrzeit an Himmel und Luft weitergeben */
function setConditions(respawn: boolean) {
  const w = weatherInfo(save.weather);
  sky.setConditions(w, hour);
  if (respawn) airmass.setConditions(w, hour, vehicle.position);
  else airmass.refresh(w, hour);
}

/** Einstellungen aus dem Menü übernehmen. */
function applySettings() {
  const s = save.settings;
  traffic.visible = s.traffic;
  coins.beaconsVisible = s.beacons;
  sound.enabled = s.sound;
  sound.engineEnabled = s.engine;
  hour = save.hour;
  // nach „Spielstand löschen“ auch Zeitraffer neu übernehmen
  timeScale = [1, 1.5, 2, 3].includes(save.timeScale) ? save.timeScale : 1;
  showTimeScale();
  setConditions(true);
  if (!s.pointer) hud.setCoinPointer(null);
  writeSave(save);
}

function openMenu() {
  if (state === 'flying') recordFlight();
  state = 'menu';
  // laufende Missionen anhalten, damit hinter dem Menü nichts weiterläuft
  fire.stop();
  infil.stop();
  paused = false;
  msgs.clearAll();
  hud.setWarning(null);
  menu.show((chosen, chosenMode, chosenMission) => {
    mode = chosenMode;
    mission = chosenMission;
    save.plane = chosen.id;
    save.mode = chosenMode;
    writeSave(save);
    setVehicle(chosen);
    startFlight();
  });
}

/** Vulkan ein- oder ausschalten (mit Aschehimmel, ohne Bäume auf der Lava) */
function setVolcano(on: boolean): boolean {
  if (on) volcano.reset();
  if (volcano.visible === on) return false;
  volcano.visible = on;
  sky.setAsh(on);
  scenery.setTreeFilter(on ? (x, z) => volcano.isLava(x, z) : null);
  return true;
}

function startFlight() {
  if (state === 'flying') recordFlight();
  flightRecorded = false;
  launch.stop();
  // Operation Nachtfalke: man beginnt immer als Springer in der Hercules
  if (isInfil()) setVehicle(PERSON, false);
  else if (stats.kind === 'person' || (stats.kind === 'plane' && stats.unlockMission && !save.owned.includes(stats.id))) setVehicle(getVehicle(save.plane));
  coins.group.visible = mode === 'coins';
  race.group.visible = mode === 'race';
  const volcanoChanged = setVolcano(mode === 'volcano');
  const airSpeed = stats.kind === 'plane' ? stats.stallSpeed * 1.8 : stats.kind === 'glider' ? 26 : 15;
  hour = isInfil() ? MISSION_HOUR : save.hour;
  const onGroundAt = (p: THREE.Vector3, heading: number) =>
    vehicle.reset(new THREE.Vector3(p.x, terrain.heightAt(p.x, p.z), p.z), heading, 0, true);

  /** Segelflugzeug: am Anfang der Bahn an Winde oder Schleppflugzeug hängen */
  const gliderStart = () => {
    onGroundAt(airfield.threshold, airfield.heading);
    setConditions(true);
    launch.begin(save.launch, vehicle as GliderPhysics, airmass.nearestThermal(airfield.center, 6000));
  };
  // Steuerungshilfe passend zu Fluggerät und Mission (Löschwasser nur in der Löschmission)
  hud.setVehicleKind(stats.kind, isFireMission() && canFightFire(), isInfil());
  if (isFireMission()) fire.begin(stats.kind === 'heli');
  else fire.stop();
  if (!isInfil()) infil.stop();

  if (isInfil()) {
    missions.stop();
    setConditions(true);
    infil.begin(vehicle as PersonPhysics);
  } else if (mode === 'missions' && mission) {
    missions.begin(mission);
    const st = mission.start;
    if (st.onGround && stats.kind === 'glider') gliderStart();
    else if (st.onGround) onGroundAt(st.position, st.heading);
    else vehicle.reset(st.position, st.heading, airSpeed);
  } else {
    missions.stop();
    if (mode === 'race') {
      race.reset();
      vehicle.reset(race.startPosition, race.startHeading, airSpeed);
    } else if (mode === 'free') {
      if (stats.kind === 'heli') onGroundAt(airfield.helipad, airfield.heading);
      else if (stats.kind === 'glider') gliderStart();
      else onGroundAt(airfield.threshold, airfield.heading);
    } else if (mode === 'volcano') {
      // In der Luft über dem Achental, mit Blick auf den Vulkan
      const c = volcano.crater;
      const away = new THREE.Vector3(airfield.center.x - c.x, 0, airfield.center.z - c.z).normalize();
      const p = c.clone().addScaledVector(away, 5200);
      p.y = Math.max(terrain.heightAt(p.x, p.z) + 400, c.y + 150);
      vehicle.reset(p, Math.atan2(away.x, away.z), airSpeed);
      volcanoPoints = 0;
    } else {
      const y = Math.max(terrain.heightAt(START.x, START.z) + 450, 1100);
      vehicle.reset(new THREE.Vector3(START.x, y, START.z), 0, airSpeed);
      coins.reset();
    }
  }
  if (!launch.towing) setConditions(true);
  flightScore = 0;
  dropRequest = false;
  actionRequest = false;
  wingRest = 0;
  lastHeading = vehicle.headingDeg;
  state = 'flying';
  paused = false;
  outsideTime = 0;
  wasOnGround = vehicle.onGround;
  model.model.visible = cameraMode === 'chase';
  hintShown = vehicle.onGround && !launch.towing && !isInfil();
  msgs.clearAll();
  if (hintShown) msgs.set('hint', startHint());
  hud.setWarning(null);
  syncModel(0);
  snapCamera();
  if (volcanoChanged) scenery.buildAll(camera.position);
}

function startHint() {
  if (stats.kind === 'glider') return 'Leertaste: neuer Start an der Winde oder im Schlepp';
  if (stats.kind === 'heli') return touch.enabled ? 'Schieb den Rotor-Regler über die Mitte zum Abheben' : 'Halte W zum Abheben';
  if (stats.kind === 'person') return '';
  return touch.enabled ? 'Gas ganz hoch, dann ab ca. ' + Math.round(stats.stallSpeed * 3.6) + ' km/h Knüppel zu dir ziehen' : `W = Gas geben, ab ca. ${Math.round(stats.stallSpeed * 3.6)} km/h mit ↓ abheben`;
}

const againText = () => (touch.enabled ? 'Tippe auf ↻ für einen neuen Flug · ✈ für das Menü' : 'Leertaste: neuer Flug · M: Menü');

/**
 * Punkte eines Münz- oder Vulkanflugs in Rekord und Bestenliste eintragen – genau einmal pro Flug,
 * egal ob er mit Absturz, Neustart, Menü oder an der Gebietsgrenze endet.
 */
let flightRecorded = false;
function recordFlight(): { record: boolean; place: number } {
  if (flightRecorded || (mode !== 'coins' && mode !== 'volcano')) return { record: false, place: 0 };
  flightRecorded = true;
  let record = false;
  let place = 0;
  if (mode === 'volcano') {
    record = flightScore > save.bestVolcano;
    if (record) save.bestVolcano = flightScore;
    if (flightScore > 0) place = addHighscore(save.highscores.volcano, flightScore, stats.name, false);
  } else {
    record = flightScore > save.bestFlight;
    if (record) save.bestFlight = flightScore;
    if (flightScore > 0) place = addHighscore(save.highscores.coins, flightScore, stats.name, false);
  }
  writeSave(save);
  return { record, place };
}

function crash(reason: string) {
  const wasFinished = state === 'finished';
  state = 'crashed';
  hud.setWarning(null);
  if (stats.kind === 'person') {
    // ein Springer explodiert nicht
    sound.fail();
  } else {
    model.model.visible = false;
    explosion.trigger(vehicle.position);
    sound.crash();
  }
  if (mode === 'race' || mode === 'missions') {
    msgs.set('result', `💥 ${reason}\n${wasFinished ? '' : mode === 'race' ? 'Rennen nicht geschafft' : 'Mission nicht geschafft'}\n${againText()}`);
    return;
  }
  if (mode === 'free') {
    msgs.set('result', `💥 ${reason}\n${againText()}`);
    return;
  }
  const { record, place } = recordFlight();
  if (mode === 'volcano') {
    const placeLine = place > 0 && !record ? ` · Platz ${place} in der Bestenliste` : '';
    msgs.set('result', `💥 ${reason}\n🌋 ${flightScore} Punkte am Vulkan${record ? ' – neuer Rekord! 🏆' : placeLine}\n${againText()}`);
    return;
  }
  const points = `${flightScore} ${flightScore === 1 ? 'Punkt' : 'Punkte'} in diesem Flug${record ? ' – neuer Rekord! 🏆' : ''}`;
  msgs.set('result', `💥 ${reason}\n${points}\n${againText()}`);
}

// ---------- Kamera ----------
const camPos = new THREE.Vector3();
const camLook = new THREE.Vector3();
const fwd = new THREE.Vector3();
const tmp = new THREE.Vector3();

function chaseTarget(out: THREE.Vector3) {
  vehicle.getCameraForward(fwd);
  const dist = vehicle.cameraDistance ?? stats.cameraDistance;
  out.copy(vehicle.position).addScaledVector(fwd, -dist);
  out.y += dist * 0.3;
  return out;
}

function snapCamera() {
  chaseTarget(camPos);
  camPos.y = Math.max(camPos.y, terrain.surfaceAt(camPos.x, camPos.z) + 3);
  camera.position.copy(camPos);
  camLook.copy(vehicle.position);
  camera.lookAt(camLook);
}

function updateCamera(dt: number) {
  const cockpitOn = cameraMode === 'cockpit' && state !== 'crashed' && state !== 'menu' && stats.kind !== 'person';
  if (cockpitOn !== panelHeight > 0) {
    cockpit.setVisible(cockpitOn);
    panelHeight = cockpitOn ? cockpit.panelHeight : 0;
    updateProjection();
  } else if (cockpitOn && cockpit.panelHeight !== panelHeight) {
    // Brett hat eine neue Höhe (Drehen des Handys, anderes Fluggerät): Kamera anpassen
    panelHeight = cockpit.panelHeight;
    updateProjection();
  }
  if (cockpitOn) {
    const offset =
      stats.kind === 'plane' && stats.cockpit
        ? tmp.set(...stats.cockpit)
        : stats.kind === 'heli'
        ? tmp.set(0, 0.5, -1.4)
        : stats.kind === 'glider'
          ? tmp.set(0, 0.55, -1.5)
          : stats.id === 'pelikan'
            ? tmp.set(0, 1.35, -4.1)
            : tmp.set(0, 1.0, -0.6);
    camera.position.copy(vehicle.position).add(offset.applyQuaternion(vehicle.quaternion));
    camera.quaternion.copy(vehicle.quaternion);
    return;
  }
  const k = 1 - Math.exp(-dt * 4);
  chaseTarget(tmp);
  camPos.lerp(tmp, k);
  const minY = terrain.surfaceAt(camPos.x, camPos.z) + 3;
  if (camPos.y < minY) camPos.y = minY;
  camera.position.copy(camPos);
  vehicle.getCameraForward(fwd);
  camLook.lerp(tmp.copy(vehicle.position).addScaledVector(fwd, 15), 1 - Math.exp(-dt * 8));
  camera.up.set(0, 1, 0);
  camera.lookAt(camLook);
}

/** Winkel zu einem Ziel relativ zur Flugrichtung (0 = geradeaus, 90 = rechts). */
function relativeBearing(target: THREE.Vector3) {
  const bearing = THREE.MathUtils.radToDeg(Math.atan2(target.x - vehicle.position.x, -(target.z - vehicle.position.z)));
  return ((bearing - vehicle.headingDeg + 540) % 360) - 180;
}

function pointTo(target: THREE.Vector3 | undefined) {
  if (!target || !save.settings.pointer) return hud.setCoinPointer(null);
  const dist = Math.hypot(target.x - vehicle.position.x, target.z - vehicle.position.z);
  hud.setCoinPointer(relativeBearing(target), dist, target.y - vehicle.position.y);
}

// ---------- Münzen ----------
const prevPos = new THREE.Vector3();

function handleCoins() {
  const radius = (16 + vehicle.speed * 0.03) * (save.upgrades.magnet ? 1.8 : 1);
  const hits = coins.collect(prevPos, vehicle.position, radius);
  if (hits.length > 0) {
    const points = hits.reduce((sum, c) => sum + c.value, 0);
    flightScore += points;
    save.coins += points;
    if (hits.some((c) => c.value > 1)) sound.bigCoin();
    else sound.coin();
    hud.popup(`+${points}`);

    if (coins.remaining === 0) {
      const bonus = 50;
      flightScore += bonus;
      save.coins += bonus;
      sound.allCollected();
      msgs.set('flash', `🎉 Alle Münzen gesammelt!\n+${bonus} Bonuspunkte`, 4000);
    }
    writeSave(save);
  }
  hud.setTopInfo(`🪙 ${flightScore}`, `Gesamt ${save.coins} · noch ${coins.remaining} Münzen`);
  pointTo(coins.nearest(vehicle.position)?.position);
}

// ---------- Ringrennen ----------
const RACE_REWARD = 10;
const RECORD_REWARD = 20;

function handleRace(dt: number) {
  const event = race.update(dt, prevPos, vehicle.position);
  if (event?.type === 'start') {
    sound.coin();
    hud.popup('Los! ⏱');
  } else if (event?.type === 'ring') {
    sound.coin();
    hud.popup(`${event.index + 1}/${race.total}`);
  } else if (event?.type === 'finish') {
    const best = save.bestTimes[stats.id];
    const record = !best || event.time < best;
    const reward = RACE_REWARD + (record ? RECORD_REWARD : 0);
    if (record) save.bestTimes[stats.id] = event.time;
    const place = addHighscore(save.highscores.race, event.time, stats.name, true);
    save.coins += reward;
    writeSave(save);
    sound.allCollected();
    state = 'finished';
    const bestLine = record ? 'Neue Bestzeit! 🏆' : `Bestzeit: ${formatTime(best!)}`;
    const placeLine = place > 0 ? ` · Platz ${place} in der Bestenliste` : '';
    msgs.set('result', `🏁 Ziel! ${formatTime(event.time)}\n${bestLine}${placeLine}\n+${reward} Punkte\n${againText()}`);
  }

  const best = save.bestTimes[stats.id];
  const timeText = race.running || race.finished ? formatTime(race.elapsed) : '0:00.0';
  const ringText = race.finished ? 'Geschafft!' : race.nextIndex === 0 ? 'Flieg durch den grünen Startring' : `Ring ${race.nextIndex + 1} von ${race.total}`;
  hud.setTopInfo(`⏱ ${timeText}`, `${ringText}${best ? ` · Bestzeit ${formatTime(best)}` : ''}`);
  pointTo(race.nextRing?.center);
}

// ---------- Missionen ----------
function handleMission(dt: number, agl: number) {
  const m = mission;
  if (!m) return;
  if (m.id === infil.mission.id) return handleInfil(dt, agl, m);
  const isFire = m.id === fire.mission.id;
  const event = isFire
    ? fire.update(dt, vehicle.position, velocity, vehicle.onGround, agl, dropRequest && state === 'flying', airmass.wind)
    : state === 'flying'
      ? missions.update(dt, prevPos, vehicle, agl)
      : null;
  dropRequest = false;
  // nach dem Ende (geschafft oder gescheitert) zählt kein neues Ereignis mehr
  if (state !== 'flying') {
    /* nur noch Anzeige */
  } else if (event?.type === 'step') {
    sound.success();
    hud.popup(event.text);
  } else if (event?.type === 'done') {
    missionDone(m, event.time);
  } else if (event?.type === 'fail') {
    state = 'finished';
    sound.fail();
    msgs.set('result', `❌ ${event.reason}\nMission nicht geschafft\n${againText()}`);
  }
  const done = state === 'finished';
  if (isFire) {
    const scooper = stats.kind === 'plane';
    hud.setTopInfo(`🔥 ${fire.burning} ${fire.burning === 1 ? 'Brandherd' : 'Brandherde'}`, done ? `${m.name} · ${formatTime(fire.elapsed)}` : `${formatTime(fire.elapsed)} · ${fire.statusText(agl, scooper)}`);
    pointTo(done ? undefined : fire.target);
    return;
  }
  hud.setTopInfo(`🎯 ${formatTime(missions.elapsed)}`, done ? m.name : missions.statusText(agl));
  pointTo(done ? undefined : missions.target);
}

// ---------- Operation Nachtfalke ----------
function flashMessage(text: string, ms = 4000) {
  msgs.set('flash', text, ms);
}

function handleInfil(dt: number, agl: number, m: Mission) {
  const action = actionRequest;
  actionRequest = false;
  const ev = state === 'flying' ? infil.update(dt, vehicle, action, sky.night) : null;
  if (ev?.type === 'jet') {
    // Einsteigen geschafft: ab jetzt fliegt man die MiG-29
    setVehicle(getVehicle('mig29'), false);
    vehicle.reset(infil.base.migSpot.clone(), infil.base.heading, 0, true);
    wasOnGround = true;
    model.model.visible = cameraMode === 'chase';
    syncModel(0);
    snapCamera();
    sound.success();
    flashMessage('Im Cockpit! Die Triebwerke laufen an …', 3000);
  } else if (ev?.type === 'info') {
    flashMessage(ev.text);
  } else if (ev?.type === 'noticed') {
    sound.notice();
  } else if (ev?.type === 'alarm') {
    sound.fail();
    flashMessage('🚨 Alarm! Du wurdest entdeckt – lauf und versteck dich!', 3500);
  } else if (ev?.type === 'done') {
    const unlocked = !save.owned.includes('mig29');
    if (unlocked) save.owned.push('mig29');
    missionDone(m, ev.time, unlocked ? '\n🎖 Die MiG-29 gehört jetzt dir – im Hangar und zum Fliegen!' : '');
  } else if (ev?.type === 'fail') {
    state = 'finished';
    sound.fail();
    msgs.set('result', `❌ ${ev.reason}\nMission nicht geschafft\n${againText()}`);
  }
  const done = state === 'finished';
  const big = infil.alarm && infil.active ? `🚨 ${formatTime(infil.elapsed)}` : `🪂 ${formatTime(infil.elapsed)}`;
  const personAgl = stats.kind === 'person' ? agl - HIP : agl;
  const st = infil.ops(vehicle, personAgl);
  hud.setTopInfo(big, done ? m.name : `🎯 ${st.objective}`);
  opsState = done || !infil.active ? null : st;
  const sneaking = infil.active && ['canopy', 'foot', 'boarding', 'startup'].includes(infil.phase);
  hud.setStealth(sneaking ? infil.suspicion : null, infil.alarm);
  pointTo(done ? undefined : infil.target(vehicle.position));
}

/** Mission geschafft: Punkte, Bestzeit und Meldung */
function missionDone(m: Mission, time: number, extra = '') {
  const first = !(m.id in save.missions);
  const reward = first ? m.reward : Math.max(5, Math.round(m.reward / 4));
  const best = save.missions[m.id];
  const record = best === undefined || time < best;
  if (record) save.missions[m.id] = time;
  save.coins += reward;
  writeSave(save);
  sound.allCollected();
  state = 'finished';
  msgs.set('result', 
    `🎯 ${m.name} geschafft!\nZeit ${formatTime(time)}${record && !first ? ' – neue Bestzeit! 🏆' : ''}\n+${reward} Punkte${first ? ' (erstes Mal!)' : ''}${extra}\n${againText()}`,
  );
}

// ---------- Segelflug ----------
function handleLaunchEvent(ev: LaunchEvent | null) {
  if (!ev) return;
  if (ev.type === 'broken') {
    sound.fail();
    msgs.set('flash', `⚠ ${ev.text}`, 4500);
  } else {
    sound.success();
    hud.popup(ev.text.length > 24 ? 'Ausgeklinkt ✂' : ev.text);
    if (ev.text.length > 24) {
      msgs.set('flash', ev.text, 3500);
    }
  }
}

/** Freiflug mit dem Segelflugzeug: Thermik zeigen und prüfen, ob der Platz noch erreichbar ist */
function handleSoaring() {
  if (launch.towing) {
    hud.setTopInfo(launch.kind === 'winch' ? '🪝 Windenstart' : '🛩 Flugzeugschlepp', launch.statusText());
    pointTo(undefined);
    return;
  }
  const d = Math.hypot(vehicle.position.x - airfield.center.x, vehicle.position.z - airfield.center.z);
  const height = vehicle.position.y - airfield.center.y - 120; // mit Sicherheitshöhe für die Platzrunde
  const reach = height * 25 - d; // Gleitzahl 25 mit Reserve
  const reachText = vehicle.onGround ? '' : reach > 0 ? ` · Flugplatz erreichbar (${(d / 1000).toFixed(1).replace('.', ',')} km)` : ' · ⚠ Flugplatz zu weit – Landefeld suchen!';
  const thermal = airmass.thermalFactor > 0.05 && !vehicle.onGround ? airmass.nearestThermal(vehicle.position) : null;
  hud.setTopInfo(`🦅 ${Math.round(vehicle.position.y - airfield.center.y)} m`, `${thermal ? 'Der Pfeil zeigt zur nächsten Thermik' : 'Der Pfeil zeigt zum Flugplatz'}${reachText}`);
  if (vehicle.onGround) return pointTo(undefined);
  pointTo(thermal && reach > -1500 ? thermal : airfield.center);
}

// ---------- Vulkan ----------
function handleVolcano(dt: number, agl: number) {
  const d = volcano.distanceTo(vehicle.position);
  const factor = d < 1200 ? 5 : d < 2200 ? 3 : d < 3500 ? 2 : d < 5000 ? 1 : 0;
  // Auf dem Boden gibt es nichts – man muss schon fliegen
  if (!vehicle.onGround) volcanoPoints += dt * factor * (0.5 + volcano.intensity * 0.5);
  const whole = Math.floor(volcanoPoints);
  if (whole > flightScore) {
    save.coins += whole - flightScore;
    if (Math.floor(whole / 25) > Math.floor(flightScore / 25)) {
      sound.coin();
      writeSave(save);
    }
    flightScore = whole;
  }
  const near = factor === 5 ? 'ganz nah dran!' : factor === 0 ? 'zu weit weg – flieg näher ran' : `${(d / 1000).toFixed(1).replace('.', ',')} km vom Krater`;
  hud.setTopInfo(`🌋 ${flightScore}`, `×${factor} · ${near}${save.bestVolcano ? ` · Rekord ${save.bestVolcano}` : ''}`);
  pointTo(d > 3500 ? volcano.crater : undefined);

  const hazard = volcano.hazard(prevPos, vehicle.position, stats.size, agl, dt);
  volcanoWarning = hazard?.kind === 'warn' ? hazard.text : null;
  if (hazard?.kind === 'crash') crash(hazard.reason);
}

// ---------- Verkehr ----------
function handleTraffic() {
  if (traffic.collides(prevPos, vehicle.position)) {
    crash('Zusammenstoß mit einem anderen Flugzeug!');
    return;
  }
  const threat = traffic.nearbyThreat(vehicle.position);
  if (!threat) return hud.setWarning(null);
  const rel = relativeBearing(threat.position);
  const where = Math.abs(rel) < 35 ? 'vor dir' : Math.abs(rel) > 145 ? 'hinter dir' : rel > 0 ? 'rechts' : 'links';
  const dy = threat.position.y - vehicle.position.y;
  const height = dy > 30 ? ', über dir' : dy < -30 ? ', unter dir' : ', auf deiner Höhe';
  hud.setWarning(`⚠ Flugzeug ${where}${height} – ${Math.round(threat.distance)} m`);
}

// ---------- Modell ----------
function syncModel(dt: number) {
  model.model.position.copy(vehicle.position);
  model.model.quaternion.copy(vehicle.quaternion);
  // Segelflugzeug im Stand: ein Flügel liegt auf dem Boden
  if (stats.kind === 'glider') {
    wingRest += ((vehicle.onGround && vehicle.speed < 4 ? 0.09 : 0) - wingRest) * Math.min(1, dt * 2);
    if (wingRest > 0.001) model.model.rotateZ(wingRest);
  }
  if (model.propeller) model.propeller.rotation.z += dt * (20 + vehicle.throttle * 60);
  for (const p of model.propellers ?? []) p.rotation.z += dt * (20 + vehicle.throttle * 60);
  if (model.flame) model.flame.scale.set(1, 1, 0.2 + vehicle.throttle * (0.9 + Math.random() * 0.25));
  for (const f of model.flames ?? []) {
    const spool = isInfil() && infil.phase === 'startup' ? infil.spool * 0.25 : 1;
    f.scale.set(1, 1, (0.15 + vehicle.throttle * (0.9 + Math.random() * 0.25)) * spool);
  }
  if (vehicle instanceof PersonPhysics) {
    animatePerson(model, {
      mode: vehicle.mode,
      step: vehicle.step,
      speed: vehicle.speed,
      gait: vehicle.gait,
      crouch: vehicle.crouched,
      canopyOpen: vehicle.canopyOpen,
      brake: vehicle.brake,
    });
  }
  if (model.rotor) model.rotor.rotation.y -= dt * (vehicle.onGround && vehicle.throttle < 0.4 ? 9 + vehicle.throttle * 30 : 26);
  if (model.tailRotor) model.tailRotor.rotation.x += dt * 45;
}

// ---------- Spielschleife ----------
const clock = new THREE.Clock();
setVehicle(stats);
vehicle.reset(new THREE.Vector3(START.x, 1100, START.z), 0, 0);
snapCamera();
applySettings();
showTimeScale();
openMenu();

// Zum Landen zählt auch der Wasserspiegel (dort gibt es dann aber einen Absturz)
const groundAt = (x: number, z: number) => terrain.surfaceAt(x, z);
const slopeAt = (x: number, z: number) => (terrain.isLake(x, z) ? 0 : terrain.slopeAt(x, z, 8));

document.addEventListener('visibilitychange', () => {
  // Punkte sichern, falls die Seite geschlossen wird (am Vulkan wird sonst nur alle 25 Punkte gespeichert)
  if (document.hidden && state !== 'menu') writeSave(save);
  if (document.hidden && state === 'flying') paused = true;
});

/** Ein Simulationsschritt (dt in Spielzeit). */
function simulate(dt: number) {
  const clampAxis = (v: number) => Math.max(-1, Math.min(1, v));
  prevPos.copy(vehicle.position);
  wind.update(dt, save.settings.wind || weatherInfo(save.weather).precipitation !== 'none');
  const controls = {
    throttle: input.axis('KeyS', 'KeyW'),
    pitch: clampAxis(input.axis('ArrowUp', 'ArrowDown') + touch.pitch) * (invertPitch && stats.kind !== 'heli' && stats.kind !== 'person' ? -1 : 1),
    roll: clampAxis(input.axis('ArrowLeft', 'ArrowRight') + touch.roll),
    yaw: input.axis('KeyA', 'KeyD'),
    assist,
  };
  if (vehicle instanceof PersonPhysics) {
    vehicle.sneakKey = input.isDown('ShiftLeft') || input.isDown('ShiftRight') || touch.duck;
    vehicle.runKey = touch.runHeld;
    // Handy zu Fuß: Joystick zeigt die Laufrichtung (bezogen auf die Blickrichtung beim Antippen)
    if (touch.enabled && vehicle.mode === 'foot') {
      if (touch.stickTouch !== stickTouchSeen) {
        stickTouchSeen = touch.stickTouch;
        stickRef = vehicle.heading;
      }
      if (touch.stickActive) {
        const sx = touch.roll;
        const sy = touch.pitch;
        const amount = Math.min(1, Math.hypot(sx, sy));
        // vorne = (-sin, -cos), rechts = (cos, -sin)
        const dx = -Math.sin(stickRef) * -sy + Math.cos(stickRef) * sx;
        const dz = -Math.cos(stickRef) * -sy - Math.sin(stickRef) * sx;
        const len = Math.hypot(dx, dz) || 1;
        vehicle.steer = { x: dx / len, z: dz / len, amount };
      } else vehicle.steer = null; // Joystick losgelassen: Tastatur (z. B. am iPad) geht weiter
    } else vehicle.steer = null;
    // am Schirm: Aktionsknopf bzw. E halten = abfangen
    if (vehicle.mode === 'canopy' && (touch.actionHeld || input.isDown('KeyE'))) controls.pitch = Math.max(controls.pitch, 1);
  }
  // Beim Einsteigen und Anlassen der MiG gibt es noch keinen Schub
  if (isInfil() && infil.throttleLocked && stats.kind === 'plane') {
    controls.throttle = 0;
    vehicle.throttle = 0;
  }
  // Schieben schätzen (für die Kugel im Wendezeiger); der Segler rechnet es selbst
  slipEstimate += ((vehicle.onGround || stats.kind === 'heli' ? 0 : controls.roll * 0.5 - controls.yaw * 0.7) * (assist ? 0.3 : 1) - slipEstimate) * Math.min(1, dt * 3);

  const p = vehicle.position;
  const air = state === 'flying' || state === 'finished' ? airmass.verticalAt(p.x, p.y, p.z) : 0;
  if (vehicle instanceof GliderPhysics) {
    const aglNow = p.y - terrain.surfaceAt(p.x, p.z);
    handleLaunchEvent(launch.update(dt, vehicle, controls, aglNow));
    vehicle.airVertical = air;
  }
  const reason = vehicle.update(dt, controls, groundAt, slopeAt);
  if (!vehicle.onGround) {
    // Wind versetzt das Fluggerät; der Hubschrauber mit Flughilfe hält von selbst dagegen
    const heliHold = stats.kind === 'heli' && assist;
    if (!heliHold) vehicle.position.addScaledVector(airmass.wind, dt);
    vehicle.position.addScaledVector(wind.velocity, dt);
    // Thermik und Hangwind heben auch Motorflugzeuge etwas an
    if (stats.kind !== 'glider' && stats.kind !== 'person') vehicle.position.y += air * (stats.kind === 'heli' ? (heliHold ? 0.15 : 0.4) : 0.6) * dt;
  }
  const amphibian = stats.kind === 'plane' && !!stats.amphibian;
  if (isInfil()) infil.updateAircraft(dt);
  if (reason) crash(reason);
  else if (stats.kind === 'person' && vehicle.onGround && terrain.isWater(vehicle.position.x, vehicle.position.z)) crash('Im Wasser gelandet – mit dem ganzen Gepäck geht das nicht!');
  else if (vehicle.onGround && !amphibian && terrain.isWater(vehicle.position.x, vehicle.position.z)) crash('Im Wasser gelandet – dafür bräuchte man ein Wasserflugzeug!');
  else if (vehicle.onGround && amphibian && terrain.isWater(vehicle.position.x, vehicle.position.z) && !terrain.isLake(vehicle.position.x, vehicle.position.z)) crash('Im Fluss gelandet – zu schmal für den Pelikan!');

  // tatsächliche Bewegung (mit Wind) für Instrumente und Löschwasser
  velocity.subVectors(vehicle.position, prevPos).divideScalar(Math.max(dt, 1e-4));
  climb = vehicle.onGround ? 0 : velocity.y;
  const dh = ((vehicle.headingDeg - lastHeading + 540) % 360) - 180;
  lastHeading = vehicle.headingDeg;
  turnRate += (dh / Math.max(dt, 1e-4) - turnRate) * Math.min(1, dt * 4);

  const ground = terrain.surfaceAt(vehicle.position.x, vehicle.position.z);
  const agl = vehicle.position.y - ground;

  if ((state as State) !== 'crashed') {
    if (hintShown && !vehicle.onGround) {
      hintShown = false;
      msgs.clear('hint');
    }
    // Landung erkannt
    if (vehicle.onGround && !wasOnGround && state === 'flying' && stats.kind !== 'person') {
      sound.success();
      const onWater = terrain.isLake(vehicle.position.x, vehicle.position.z);
      const away = Math.hypot(vehicle.position.x - airfield.center.x, vehicle.position.z - airfield.center.z) > 700;
      hud.popup(onWater ? 'Gewassert ✓' : stats.kind === 'glider' && away ? 'Außenlandung ✓' : 'Gelandet ✓');
      if (stats.kind === 'glider' && mode === 'free') msgs.set('hint', startHint());
    }
    wasOnGround = vehicle.onGround;

    if (mode === 'coins') handleCoins();
    else if (mode === 'race') handleRace(dt);
    else if (mode === 'missions') handleMission(dt, agl);
    else if (mode === 'volcano') handleVolcano(dt, agl);
    else if (stats.kind === 'glider') handleSoaring();
    else {
      const d = Math.hypot(vehicle.position.x - airfield.center.x, vehicle.position.z - airfield.center.z);
      hud.setTopInfo('🕊 Freiflug', d > 600 ? 'Der Pfeil zeigt zum Flugplatz' : 'Flugplatz Unterwössen');
      pointTo(d > 600 ? airfield.center : undefined);
    }
    if ((state as State) !== 'crashed') handleTraffic();
    // Warnung des Vulkans hat Vorrang vor dem Verkehr
    if (mode === 'volcano' && (state as State) !== 'crashed' && volcanoWarning) hud.setWarning(volcanoWarning);
  }

  // Gebietsgrenze
  const margin = terrain.outsideDistance(vehicle.position.x, vehicle.position.z);
  if (state === 'flying' && !(isInfil() && infil.phase === 'aboard')) {
    if (margin > 500) {
      outsideTime += dt;
      msgs.set('boundary', `Du verlässt das Gebiet – kehre um!\n${Math.ceil(10 - outsideTime)}`);
      if (outsideTime > 10) startFlight();
    } else if (outsideTime > 0) {
      outsideTime = 0;
      msgs.clear('boundary');
    }
  }

  syncModel(dt);
  shadow.update(vehicle.position.x, vehicle.position.z, ground, agl, stats.size, (state as State) !== 'crashed');

  const nearVolcano = volcano.visible && volcano.distanceTo(vehicle.position) < 1500;
  hud.setPlace(nearVolcano ? '🌋 Vulkan Hochplatte' : placeName(vehicle.position.x, vehicle.position.z));
  hud.update({
    speed: vehicle.speed,
    altitude: vehicle.position.y,
    aboveGround: stats.kind === 'person' ? agl - 1 : agl,
    heading: vehicle.headingDeg,
    throttle: vehicle.throttle,
    stalled: vehicle.stalled,
    verticalSpeed: stats.kind === 'glider' ? vehicle.verticalSpeed : climb,
    onGround: vehicle.onGround,
  });
}

function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);

  if (state !== 'menu' && !menu.visible) {
    if (input.wasPressed('KeyC') || touch.wasPressed('camera')) {
      cameraMode = cameraMode === 'chase' ? 'cockpit' : 'chase';
      model.model.visible = cameraMode === 'chase' && state !== 'crashed';
      if (cameraMode === 'chase') snapCamera();
    }
    if (input.wasPressed('KeyK')) hud.toggleControls();
    if (input.wasPressed('KeyI')) invertPitch = !invertPitch;
    if (input.wasPressed('KeyH') || touch.wasPressed('assist')) {
      assist = !assist;
      flashMessage(
        assist
          ? '🛟 Flughilfe AN\nrichtet das Flugzeug von selbst gerade aus, wenn du loslässt'
          : '🛟 Flughilfe AUS\ndu steuerst alles selbst',
        2500,
      );
    }
    if (input.wasPressed('KeyP') || input.wasPressed('Escape') || touch.wasPressed('pause')) paused = !paused;
    if (input.wasPressed('KeyT') || touch.wasPressed('speed')) {
      const options = [1, 1.5, 2, 3];
      timeScale = options[(options.indexOf(timeScale) + 1) % options.length];
      save.timeScale = timeScale;
      writeSave(save);
      showTimeScale();
      hud.popup(`⏩ ${String(timeScale).replace('.', ',')}×`);
    }
    if ((input.wasPressed('KeyR') || touch.wasPressed('release')) && vehicle instanceof GliderPhysics) handleLaunchEvent(launch.release(vehicle));
    if (input.wasPressed('KeyB') || touch.wasPressed('drop')) dropRequest = true;
    if (input.wasPressed('KeyE') || input.wasPressed('Enter') || touch.wasPressed('action')) actionRequest = true;
    if (input.wasPressed('KeyL')) ops.toggleMap();
    if (input.wasPressed('Space') || touch.wasPressed('restart')) startFlight();
    if (input.wasPressed('KeyM') || touch.wasPressed('menu')) openMenu();
  }
  hud.setOptions(invertPitch, assist);
  touch.setAssist(assist);
  const pauseText = '⏸ Pause\n' + (touch.enabled ? 'Tippe auf ⏸ zum Weiterfliegen' : 'P zum Weiterfliegen');
  if (paused && state !== 'menu') {
    if (!pauseShown) msgs.set('pause', pauseText);
    pauseShown = true;
  } else if (pauseShown) {
    msgs.clear('pause');
    pauseShown = false;
  }

  const active = (state === 'flying' || state === 'finished') && !paused;
  if (active) {
    const newThrottle = touch.takeThrottle();
    if (newThrottle !== null) vehicle.throttle = newThrottle;
    // Zeitraffer: mehrere kleine Schritte statt einem großen (damit nichts durchrutscht)
    const steps = Math.ceil(timeScale);
    for (let i = 0; i < steps && (state === 'flying' || state === 'finished'); i++) simulate((dt * timeScale) / steps);
  }
  // Tastendrücke gelten nur für dieses Bild (sonst wirken sie z. B. nach der Pause oder im nächsten Flug nach)
  dropRequest = false;
  actionRequest = false;

  const flying = active && state !== 'crashed';
  if (vehicle instanceof PersonPhysics) {
    // in der Hercules brummen die Propeller, im Fall rauscht der Wind
    const m = vehicle.mode;
    sound.engine('prop', 0.9, 70, flying && m === 'aboard');
    sound.airflow(m === 'freefall' ? vehicle.speed * 1.3 : vehicle.speed * 2, flying && (m === 'freefall' || m === 'canopy'));
    sound.vario(null);
  } else if (stats.kind === 'glider') {
    // kein Motor: Fahrtwind, Vario und im Schlepp das Schleppflugzeug vor einem
    const tug = launch.tugThrottle > 0 && launch.phase !== 'idle' ? THREE.MathUtils.clamp(1 - launch.tugDistance / 900, 0, 1) : 0;
    sound.engine('prop', tug, 30, flying && tug > 0.05);
    sound.airflow(vehicle.speed, flying);
    sound.vario(flying && !vehicle.onGround ? vehicle.verticalSpeed : null);
  } else {
    const engineKind = stats.kind === 'heli' ? 'heli' : model.flame || model.flames ? 'jet' : 'prop';
    const starting = isInfil() && infil.phase === 'startup';
    sound.engine(engineKind, starting ? infil.spool * 0.3 : vehicle.throttle, vehicle.speed, flying && (!starting || infil.spool > 0.05));
    sound.airflow(0, false);
    sound.vario(null);
  }
  touch.showExtra('release', stats.kind === 'glider' && launch.towing && state === 'flying');
  touch.showExtra('drop', mode === 'missions' && mission?.id === fire.mission.id && state === 'flying');
  document.body.classList.toggle('person-hud', stats.kind === 'person' && state !== 'menu');
  const opsOn = isInfil() && state !== 'menu' && opsState !== null;
  ops.update(
    opsOn ? opsState : null,
    touch.enabled,
    opsOn
      ? {
          base: infil.base,
          player: vehicle.position,
          heading: THREE.MathUtils.degToRad(-vehicle.headingDeg),
          home: airfield.center,
          goal: infil.phase === 'jet' ? 'home' : infil.base.inside(vehicle.position.x, vehicle.position.z) || ['boarding', 'startup'].includes(infil.phase) ? 'mig' : 'hole',
          routes: infil.guards.routesLocal(),
        }
      : null,
  );
  touch.setPersonMode(stats.kind === 'person' ? (vehicle instanceof PersonPhysics && vehicle.mode === 'foot' && state === 'flying' ? 'foot' : 'air') : null);
  touch.setAction(
    isInfil() && state === 'flying' && !paused
      ? infil.actionLabel(vehicle.position, vehicle.position.y - terrain.heightAt(vehicle.position.x, vehicle.position.z) - HIP)
      : null,
  );
  sound.siren(isInfil() && infil.alarm && infil.active && state === 'flying' && !paused);
  if (!isInfil() || state === 'menu') hud.setStealth(null, false);

  if (!paused) {
    // Uhr läuft (1 Stunde pro Minute)
    if (save.clockRuns && active && !isInfil()) hour = (hour + (dt * timeScale) / 60) % 24;
    skyTimer += dt;
    if (skyTimer > 1) {
      skyTimer = 0;
      if (save.clockRuns && !isInfil()) setConditions(false);
    }
    airmass.update(dt * timeScale, vehicle.position, sky.cloudColor);
    if (mode === 'coins') coins.update(dt * timeScale);
    traffic.update(dt * timeScale);
    explosion.update(dt * timeScale);
    if (volcano.visible) volcano.update(dt * timeScale, vehicle.position);
  }
  updateCamera(dt);
  if (volcano.shake > 0.02 && !paused) {
    const s = volcano.shake;
    camera.position.x += (Math.random() - 0.5) * s;
    camera.position.y += (Math.random() - 0.5) * s;
    camera.position.z += (Math.random() - 0.5) * s;
  }
  terrainRenderer.update(camera.position);
  scenery.update(camera.position);
  sky.update(dt * (paused ? 0 : timeScale), camera.position, tmp.copy(airmass.wind).add(wind.velocity));
  nightLights.update(dt, sky.night);
  infil.base.setNight(sky.night);
  airfield.setWind(airmass.wind);
  const w = weatherInfo(save.weather);
  const windSpeed = Math.hypot(airmass.wind.x, airmass.wind.z);
  const from = (THREE.MathUtils.radToDeg(Math.atan2(-airmass.wind.x, airmass.wind.z)) + 360) % 360;
  const DIRS = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];
  hud.setWeatherLine(`🕐 ${formatClock(hour)} · ${w.title} · 🌬 ${Math.round(windSpeed)} m/s aus ${DIRS[Math.round(from / 45) % 8]}`);
  if (panelHeight > 0) {
    tmp.set(0, 0, -1).applyQuaternion(vehicle.quaternion);
    const pitch = Math.asin(THREE.MathUtils.clamp(tmp.y, -1, 1));
    tmp.set(1, 0, 0).applyQuaternion(vehicle.quaternion);
    const bank = -Math.asin(THREE.MathUtils.clamp(tmp.y, -1, 1));
    cockpit.update(
      {
        kind: stats.kind,
        speed: vehicle.speed,
        maxSpeed: stats.maxSpeed,
        stallSpeed: stats.kind === 'heli' || stats.kind === 'person' ? 0 : stats.stallSpeed,
        altitude: vehicle.position.y,
        agl: vehicle.position.y - terrain.surfaceAt(vehicle.position.x, vehicle.position.z),
        verticalSpeed: stats.kind === 'glider' ? vehicle.verticalSpeed : climb,
        heading: vehicle.headingDeg,
        pitch,
        bank,
        slip: vehicle.slip ?? slipEstimate,
        throttle: vehicle.throttle,
        turnRate,
        onGround: vehicle.onGround,
        stalled: vehicle.stalled,
        tank: fire.active && mode === 'missions' ? fire.tank : null,
        clock: formatClock(hour),
        night: sky.night,
      },
      dt,
    );
  }
  renderer.render(scene, camera);
  touch.showThrottle(vehicle.throttle);
  input.endFrame();
  touch.endFrame();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Zum Testen in der Browser-Konsole
(window as unknown as Record<string, unknown>).game = {
  camera, scene, terrain, scenery, coins, race, traffic, save, airfield, missions, volcano, airmass, launch, fire, sky, cockpit, infil,
  /** Simulation vorspulen (zum Testen): Sekunden Spielzeit in 1/60-s-Schritten */
  advance(seconds: number, keys: string[] = []) {
    for (const k of keys) window.dispatchEvent(new KeyboardEvent('keydown', { code: k }));
    for (let t = 0; t < seconds && (state === 'flying' || state === 'finished'); t += 1 / 60) {
      simulate(1 / 60);
      actionRequest = false;
      airmass.update(1 / 60, vehicle.position, sky.cloudColor);
      traffic.update(1 / 60);
    }
    for (const k of keys) window.dispatchEvent(new KeyboardEvent('keyup', { code: k }));
    paused = false;
    snapCamera();
    return state;
  },
  /** Aktionstaste auslösen (zum Testen) */
  action() { actionRequest = true; },
  get hour() { return hour; },
  set hour(h: number) { hour = h; setConditions(false); },
  get vehicle() { return vehicle; },
  get model() { return model; },
  get state() { return state; },
  get stats() { return stats; },
};
