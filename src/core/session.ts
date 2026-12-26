import * as THREE from 'three';
import type { World } from './world';
import { START } from './world';
import { View } from './view';
import { ControlReader } from './controls';
import { CameraRig } from '../camera/cameraRig';
import { mixEngine } from '../audio/engineMix';
import { formatClock, weatherInfo, WeatherInfo } from '../world/weather';
import { createPhysics, getVehicle, VehicleStats, withTurbo } from '../vehicles';
import { paintGold, VehicleModel, VehiclePhysics } from '../vehicles/vehicle';
import { animatePerson } from '../vehicles/person';
import { HeliPhysics } from '../physics/heliPhysics';
import { GliderPhysics } from '../physics/gliderPhysics';
import { PersonPhysics } from '../physics/personPhysics';
import type { LaunchEvent } from '../game/launch';
import type { Mission } from '../game/missions';
import { flushSave, loadSave, writeSave, SaveData } from '../game/save';
import { Sound } from '../game/sound';
import { Input } from '../input';
import { Hud } from '../ui/hud';
import { Messages } from '../ui/messages';
import { TouchControls } from '../ui/touch';
import { PlaneMenu } from '../ui/menu';
import { Cockpit } from '../ui/cockpit';
import { OpsHud } from '../ui/opsHud';
import { CombatHud } from '../ui/combatHud';
import { compass8, wrapDeg, bearingDeg, windFromDeg } from '../util/geo';
import { fmtFactor, formatTime } from '../util/format';
import { approach } from '../util/smooth';
import type { FlightState, GameMode, ModeCtx } from '../modes/mode';
import { CoinsMode } from '../modes/coins';
import { RaceMode } from '../modes/race';
import { FreeMode } from '../modes/free';
import { VolcanoMode } from '../modes/volcano';
import { StepMissionMode } from '../modes/stepMission';
import { FireMode } from '../modes/fire';
import { NachtfalkeMode } from '../modes/nachtfalke';
import { LaserTrialMode } from '../modes/laserTrial';
import { InvasionMode } from '../modes/invasion';

const TIME_SCALES = [1, 1.5, 2, 3];
/** So lange nach dem Ende startet die Leertaste noch nicht neu, wenn sie vorher die Feuertaste war (s) */
const RESTART_DELAY = 1.2;

/**
 * Der laufende Flug: Zustand (Menü, Flug, Absturz, geschafft), Start und Ende,
 * Simulationsschritt, Eingaben, Kamera und Anzeigen. Die Regeln der einzelnen
 * Spielarten stehen in src/modes/.
 */
export class Session implements ModeCtx {
  readonly save: SaveData = loadSave();
  readonly input = new Input();
  readonly touch = new TouchControls();
  readonly sound = new Sound();
  readonly hud = new Hud();
  /** Meldung in der Bildmitte: Ergebnis, Pause, Gebietsgrenze, Kurzmeldung, Hinweis */
  readonly msgs = new Messages((t) => this.hud.setMessage(t));
  readonly ops = new OpsHud();
  readonly combat = new CombatHud();
  get camera() {
    return this.view.camera;
  }
  readonly cockpit = new Cockpit(this.touch.enabled);
  readonly menu: PlaneMenu;
  readonly controls = new ControlReader(this.input, this.touch);
  readonly rig: CameraRig;

  state: FlightState = 'menu';
  paused = false;
  mission: Mission | null = null;
  stats: VehicleStats;
  vehicle: VehiclePhysics;
  model: VehicleModel;
  /** Uhrzeit im Spiel (Stunden) */
  hour: number;
  /** Wetter im Spiel: aus dem Menü oder von der Spielart vorgegeben */
  private weather: WeatherInfo;
  /** Zeitraffer: 1 = normal, 1.5, 2 oder 3 = schneller */
  timeScale: number;
  airSpeed = 0;
  readonly velocity = new THREE.Vector3();
  readonly prevPos = new THREE.Vector3();

  private readonly modes: GameMode[];
  private mode: GameMode;
  private cameraMode: 'chase' | 'cockpit' = 'chase';
  private pauseShown = false;
  private hintShown = false;
  private dropRequest = false;
  private actionRequest = false;
  private sceneryDirty = false;
  private skyTimer = 0;
  private outsideTime = 0;
  /** Zeit seit dem Ende des Flugs (geschafft, gescheitert, abgestürzt) */
  private endedFor = 0;
  private wasOnGround = false;
  /** Instrumente: Steigen, Wendezeiger, Kugel */
  private climb = 0;
  private turnRate = 0;
  private lastHeading = 0;
  private slipEstimate = 0;
  /** Segelflugzeug im Stand: ein Flügel liegt auf dem Boden */
  private wingRest = 0;
  private clock = new THREE.Clock();
  private tmp = new THREE.Vector3();
  // Zum Landen zählt auch der Wasserspiegel (dort gibt es dann aber einen Absturz)
  private groundAt = (x: number, z: number) => this.world.terrain.surfaceAt(x, z);
  private slopeAt = (x: number, z: number) => (this.world.terrain.isLake(x, z) ? 0 : this.world.terrain.slopeAt(x, z, 8));

  constructor(readonly world: World, readonly view: View) {
    const save = this.save;
    this.hour = save.hour;
    this.weather = weatherInfo(save.weather);
    this.timeScale = TIME_SCALES.includes(save.timeScale) ? save.timeScale : 1;
    this.menu = new PlaneMenu(save, world.missions.list, () => this.applySettings());
    this.rig = new CameraRig(view.camera, world.terrain);
    view.panelSource = () => this.cockpit.panelHeight;
    world.volcano.onBlast = (d) => this.sound.rumble(THREE.MathUtils.clamp(1 - d / 12000, 0, 1));
    this.modes = [new CoinsMode(this), new RaceMode(), new FreeMode(), new VolcanoMode(), new StepMissionMode(), new FireMode(this), new NachtfalkeMode(this), new LaserTrialMode(this), new InvasionMode(this)];
    this.mode = this.modeFor(save.mode, null);

    this.stats = getVehicle(save.plane);
    this.vehicle = createPhysics(this.stats);
    this.model = this.stats.build();
    world.scene.add(this.model.model);
    this.hud.show();

    this.setVehicle(this.stats);
    this.vehicle.reset(new THREE.Vector3(START.x, 1100, START.z), 0, 0);
    this.rig.snap(this.vehicle, this.stats);
    this.applySettings();
    this.showTimeScale();
    this.openMenu();

    document.addEventListener('visibilitychange', () => {
      // Punkte sichern, falls die Seite geschlossen wird (am Vulkan wird sonst nur alle 25 Punkte gespeichert)
      if (document.hidden) {
        if (this.state !== 'menu') writeSave(this.save);
        flushSave();
      }
      if (document.hidden && this.state === 'flying') this.paused = true;
    });
  }

  // ---------- Spielart ----------

  private modeFor(id: SaveData['mode'], mission: Mission | null): GameMode {
    const { fire, infil, laserRange, invasion } = this.world;
    // Missionen mit eigenen Regeln; alle übrigen laufen über StepMissionMode
    const special: Record<string, GameMode['id']> = {
      [fire.mission.id]: 'fire',
      [infil.mission.id]: 'nachtfalke',
      [laserRange.mission.id]: 'laserTrial',
      [invasion.mission.id]: 'invasion',
    };
    const key = id === 'missions' ? (special[mission?.id ?? ''] ?? 'mission') : id;
    return this.modes.find((m) => m.id === key)!;
  }

  // ---------- Was Spielarten anstoßen dürfen (ModeCtx) ----------

  takeDrop() {
    const d = this.dropRequest;
    this.dropRequest = false;
    return d;
  }

  get fireHeld() {
    return this.input.isDown('Space') || this.input.isDown('KeyF') || this.touch.actionHeld;
  }

  takeAction() {
    const a = this.actionRequest;
    this.actionRequest = false;
    return a;
  }

  top(big: string, small: string, target?: THREE.Vector3) {
    this.hud.setTopInfo(big, small);
    this.pointTo(target);
  }

  finish() {
    this.state = 'finished';
  }

  againText() {
    return this.touch.enabled ? 'Tippe auf ↻ für einen neuen Flug · ✈ für das Menü' : 'Leertaste: neuer Flug · M: Menü';
  }

  missionDone(m: Mission, time: number, extra = '') {
    const save = this.save;
    const first = !(m.id in save.missions);
    const reward = first ? m.reward : Math.max(5, Math.round(m.reward / 4));
    const best = save.missions[m.id];
    const record = best === undefined || time < best;
    if (record) save.missions[m.id] = time;
    save.coins += reward;
    writeSave(save);
    this.sound.allCollected();
    this.state = 'finished';
    this.msgs.set(
      'result',
      `🎯 ${m.name} geschafft!\nZeit ${formatTime(time)}${record && !first ? ' – neue Bestzeit! 🏆' : ''}\n+${reward} Punkte${first ? ' (erstes Mal!)' : ''}${extra}\n${this.againText()}`,
    );
  }

  missionFail(reason: string) {
    this.state = 'finished';
    this.sound.fail();
    this.msgs.set('result', `❌ ${reason}\nMission nicht geschafft\n${this.againText()}`);
  }

  placeOnGround(p: THREE.Vector3, heading: number) {
    this.vehicle.reset(new THREE.Vector3(p.x, this.world.terrain.heightAt(p.x, p.z), p.z), heading, 0, true);
  }

  gliderStart() {
    const { airfield, launch, airmass } = this.world;
    this.placeOnGround(airfield.threshold, airfield.heading);
    this.setConditions(true);
    launch.begin(this.save.launch, this.vehicle as GliderPhysics, airmass.nearestThermal(airfield.center, 6000));
  }

  swapVehicle(stats: VehicleStats, pos: THREE.Vector3, heading: number) {
    this.setVehicle(stats, false);
    this.vehicle.reset(pos, heading, 0, true);
    this.wasOnGround = true;
    this.model.model.visible = this.cameraMode === 'chase';
    this.syncModel(0);
    this.rig.snap(this.vehicle, this.stats);
  }

  rebuildScenery() {
    this.sceneryDirty = true;
  }

  // ---------- Fluggerät, Wetter, Einstellungen ----------

  /** Fluggerät wechseln (mit Extras aus dem Hangar, außer bei gestellten Fluggeräten). */
  private setVehicle(base: VehicleStats, extras = true) {
    const { scene, nightLights } = this.world;
    scene.remove(this.model.model);
    this.stats = extras && this.save.upgrades.turbo ? withTurbo(base) : base;
    this.vehicle = createPhysics(this.stats);
    if (this.vehicle instanceof HeliPhysics) this.vehicle.autoCenter = !this.touch.enabled;
    this.model = base.build();
    if (extras && this.save.upgrades.gold) paintGold(this.model.model);
    scene.add(this.model.model);
    this.showVehicleHelp();
    this.touch.setVehicleKind(this.stats.kind);
    if (this.stats.kind !== 'person') {
      this.cockpit.setKind(this.stats.kind, this.stats.kind === 'plane' && !!this.stats.laserMuzzle);
      nightLights.attach(this.model.model, this.stats.size);
    }
  }

  /** Steuerungshilfe passend zu Fluggerät und Spielart (Löschwasser nur in der Löschmission) */
  private showVehicleHelp() {
    this.hud.setVehicleKind(this.stats.kind, this.mode.canDrop?.(this.stats) ?? false, !!this.mode.ops, !!this.mode.fires);
  }

  /** Wetter und Uhrzeit an Himmel und Luft weitergeben */
  private setConditions(respawn: boolean) {
    const w = this.weather;
    this.world.sky.setConditions(w, this.hour);
    if (respawn) this.world.airmass.setConditions(w, this.hour, this.vehicle.position);
    else this.world.airmass.refresh(w, this.hour);
  }

  private showTimeScale() {
    this.hud.setTimeScale(this.timeScale);
    this.touch.setSpeedLabel(fmtFactor(this.timeScale));
  }

  /** Einstellungen aus dem Menü übernehmen. */
  private applySettings() {
    const s = this.save.settings;
    const { traffic, coins } = this.world;
    traffic.visible = s.traffic;
    coins.beaconsVisible = s.beacons;
    this.sound.enabled = s.sound;
    this.sound.engineEnabled = s.engine;
    this.hour = this.save.hour;
    this.weather = weatherInfo(this.save.weather);
    // nach „Spielstand löschen“ auch Zeitraffer neu übernehmen
    this.timeScale = TIME_SCALES.includes(this.save.timeScale) ? this.save.timeScale : 1;
    this.showTimeScale();
    this.setConditions(true);
    if (!s.pointer) this.hud.setCoinPointer(null);
    writeSave(this.save);
  }

  // ---------- Start, Menü, Absturz ----------

  openMenu() {
    if (this.state === 'flying') this.mode.recordFlight?.(this);
    this.state = 'menu';
    // laufende Missionen anhalten, damit hinter dem Menü nichts weiterläuft
    for (const m of this.modes) m.leave?.(this);
    this.paused = false;
    this.world.traffic.visible = this.save.settings.traffic;
    this.msgs.clearAll();
    this.hud.setWarning(null);
    this.menu.show((chosen, chosenMode, chosenMission) => {
      this.mission = chosenMission;
      this.save.plane = chosen.id;
      this.save.mode = chosenMode;
      writeSave(this.save);
      this.mode = this.modeFor(chosenMode, chosenMission);
      this.setVehicle(chosen);
      this.startFlight();
    });
  }

  startFlight() {
    if (this.state === 'flying') this.mode.recordFlight?.(this);
    const { launch } = this.world;
    launch.stop();
    const mode = this.mode;
    // Teile der anderen Spielarten ausblenden und anhalten
    for (const m of this.modes) if (m !== mode) m.end?.(this);
    const forced = mode.forcedVehicle?.();
    const stats = this.stats;
    if (forced) this.setVehicle(forced, false);
    else if (stats.kind === 'person' || (stats.kind === 'plane' && stats.unlockMission && !this.save.owned.includes(stats.id))) this.setVehicle(getVehicle(this.save.plane));
    this.airSpeed = this.stats.kind === 'plane' ? this.stats.stallSpeed * 1.8 : this.stats.kind === 'glider' ? 26 : 15;
    this.hour = mode.fixedHour ?? this.save.hour;
    this.weather = weatherInfo(mode.fixedWeather ?? this.save.weather);
    this.world.traffic.visible = this.save.settings.traffic && !mode.noTraffic;
    this.showVehicleHelp();
    mode.begin(this);
    if (!launch.towing) this.setConditions(true);
    this.dropRequest = false;
    this.actionRequest = false;
    this.wingRest = 0;
    this.lastHeading = this.vehicle.headingDeg;
    this.state = 'flying';
    this.paused = false;
    this.outsideTime = 0;
    this.wasOnGround = this.vehicle.onGround;
    this.model.model.visible = this.cameraMode === 'chase';
    this.hintShown = this.vehicle.onGround && !launch.towing && !mode.noStartHint;
    this.msgs.clearAll();
    if (this.hintShown) this.msgs.set('hint', this.startHint());
    this.hud.setWarning(null);
    this.syncModel(0);
    this.rig.snap(this.vehicle, this.stats);
    if (this.sceneryDirty) {
      this.sceneryDirty = false;
      this.world.scenery.buildAll(this.view.camera.position);
    }
  }

  private startHint() {
    const { stats, touch } = this;
    if (stats.kind === 'glider') return 'Leertaste: neuer Start an der Winde oder im Schlepp';
    if (stats.kind === 'heli') return touch.enabled ? 'Schieb den Rotor-Regler über die Mitte zum Abheben' : 'Halte W zum Abheben';
    if (stats.kind === 'person') return '';
    const kmh = Math.round(stats.stallSpeed * 3.6);
    return touch.enabled ? `Gas ganz hoch, dann ab ca. ${kmh} km/h Knüppel zu dir ziehen` : `W = Gas geben, ab ca. ${kmh} km/h mit ↓ abheben`;
  }

  crash(reason: string) {
    const wasFinished = this.state === 'finished';
    this.state = 'crashed';
    this.hud.setWarning(null);
    if (this.stats.kind === 'person') {
      // ein Springer explodiert nicht
      this.sound.fail();
    } else {
      this.model.model.visible = false;
      this.world.explosion.trigger(this.vehicle.position);
      this.sound.crash();
    }
    const lines = this.mode.crashLines(this, wasFinished);
    this.msgs.set('result', `💥 ${reason}\n${lines === null ? '' : lines + '\n'}${this.againText()}`);
  }

  // ---------- Zielpfeil und Verkehr ----------

  /** Winkel zu einem Ziel relativ zur Flugrichtung (0 = geradeaus, 90 = rechts). */
  private relativeBearing(target: THREE.Vector3) {
    const p = this.vehicle.position;
    return wrapDeg(bearingDeg(target.x - p.x, target.z - p.z) - this.vehicle.headingDeg);
  }

  private pointTo(target: THREE.Vector3 | undefined) {
    if (!target || !this.save.settings.pointer) return this.hud.setCoinPointer(null);
    const p = this.vehicle.position;
    const dist = Math.hypot(target.x - p.x, target.z - p.z);
    this.hud.setCoinPointer(this.relativeBearing(target), dist, target.y - p.y);
  }

  /** Zusammenstoß prüfen und Warntext vor nahem Verkehr liefern (null = keine Gefahr) */
  private handleTraffic(): string | null {
    const { traffic } = this.world;
    if (traffic.collides(this.prevPos, this.vehicle.position)) {
      this.crash('Zusammenstoß mit einem anderen Flugzeug!');
      return null;
    }
    const threat = traffic.nearbyThreat(this.vehicle.position);
    if (!threat) return null;
    const rel = this.relativeBearing(threat.position);
    const where = Math.abs(rel) < 35 ? 'vor dir' : Math.abs(rel) > 145 ? 'hinter dir' : rel > 0 ? 'rechts' : 'links';
    const dy = threat.position.y - this.vehicle.position.y;
    const height = dy > 30 ? ', über dir' : dy < -30 ? ', unter dir' : ', auf deiner Höhe';
    return `⚠ Flugzeug ${where}${height} – ${Math.round(threat.distance)} m`;
  }

  // ---------- Segelflug-Start ----------

  private handleLaunchEvent(ev: LaunchEvent | null) {
    if (!ev) return;
    if (ev.type === 'broken') {
      this.sound.fail();
      this.msgs.set('flash', `⚠ ${ev.text}`, 4500);
    } else {
      this.sound.success();
      this.hud.popup(ev.text.length > 24 ? 'Ausgeklinkt ✂' : ev.text);
      if (ev.text.length > 24) this.msgs.set('flash', ev.text, 3500);
    }
  }

  // ---------- Modell ----------

  private syncModel(dt: number) {
    const { model, vehicle, stats } = this;
    model.model.position.copy(vehicle.position);
    model.model.quaternion.copy(vehicle.quaternion);
    if (stats.kind === 'glider') {
      this.wingRest = approach(this.wingRest, vehicle.onGround && vehicle.speed < 4 ? 0.09 : 0, 2, dt);
      if (this.wingRest > 0.001) model.model.rotateZ(this.wingRest);
    }
    const spin = dt * (20 + vehicle.throttle * 60);
    if (model.propeller) model.propeller.rotation.z += spin;
    for (const p of model.propellers ?? []) p.rotation.z += spin;
    if (model.flame) model.flame.scale.set(1, 1, 0.2 + vehicle.throttle * (0.9 + Math.random() * 0.25));
    const spool = this.mode.spool?.() ?? null;
    for (const f of model.flames ?? []) {
      f.scale.set(1, 1, (0.15 + vehicle.throttle * (0.9 + Math.random() * 0.25)) * (spool !== null ? spool * 0.25 : 1));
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
    // Einziehfahrwerk: in der Luft weg, kurz über dem Boden wieder da
    if (stats.kind === 'plane' && model.parts?.gear) model.parts.gear.visible = vehicle.onGround || this.agl < 40;
    if (model.rotor) model.rotor.rotation.y -= dt * (vehicle.onGround && vehicle.throttle < 0.4 ? 9 + vehicle.throttle * 30 : 26);
    if (model.tailRotor) model.tailRotor.rotation.x += dt * 45;
  }

  // ---------- Simulation ----------

  /** Ein Simulationsschritt (dt in Spielzeit). */
  simulate(dt: number) {
    const { terrain, airmass, wind, launch, airfield, shadow } = this.world;
    const save = this.save;
    const mode = this.mode;
    this.prevPos.copy(this.vehicle.position);
    wind.update(dt, save.settings.wind || this.weather.precipitation !== 'none');
    const controls = this.controls.read(this.vehicle, this.stats);
    // Beim Einsteigen und Anlassen der MiG gibt es noch keinen Schub
    if (mode.throttleLocked?.(this)) {
      controls.throttle = 0;
      this.vehicle.throttle = 0;
    }
    const { stats } = this;
    // Schieben schätzen (für die Kugel im Wendezeiger); der Segler rechnet es selbst
    const slipTarget = (this.vehicle.onGround || stats.kind === 'heli' ? 0 : controls.roll * 0.5 - controls.yaw * 0.7) * (controls.assist ? 0.3 : 1);
    this.slipEstimate = approach(this.slipEstimate, slipTarget, 3, dt);

    const p = this.vehicle.position;
    const air = this.state === 'flying' || this.state === 'finished' ? airmass.verticalAt(p.x, p.y, p.z) : 0;
    if (this.vehicle instanceof GliderPhysics) {
      const aglNow = p.y - terrain.surfaceAt(p.x, p.z);
      this.handleLaunchEvent(launch.update(dt, this.vehicle, controls, aglNow));
      this.vehicle.airVertical = air;
    }
    const reason = this.vehicle.update(dt, controls, this.groundAt, this.slopeAt);
    const vehicle = this.vehicle;
    if (!vehicle.onGround) {
      // Wind versetzt das Fluggerät; der Hubschrauber mit Flughilfe hält von selbst dagegen
      const heliHold = stats.kind === 'heli' && controls.assist;
      if (!heliHold) vehicle.position.addScaledVector(airmass.wind, dt);
      vehicle.position.addScaledVector(wind.velocity, dt);
      // Thermik und Hangwind heben auch Motorflugzeuge etwas an
      if (stats.kind !== 'glider' && stats.kind !== 'person') vehicle.position.y += air * (stats.kind === 'heli' ? (heliHold ? 0.15 : 0.4) : 0.6) * dt;
    }
    const amphibian = stats.kind === 'plane' && !!stats.amphibian;
    mode.afterPhysics?.(this, dt);
    const vp = vehicle.position;
    if (reason) this.crash(reason);
    else if (this.world.castle.collides(this.prevPos, vp)) this.crash('Gegen Schloss Herrenchiemsee geflogen!');
    else if (stats.kind === 'person' && vehicle.onGround && terrain.isWater(vp.x, vp.z)) this.crash('Im Wasser gelandet – mit dem ganzen Gepäck geht das nicht!');
    else if (vehicle.onGround && !amphibian && terrain.isWater(vp.x, vp.z)) this.crash('Im Wasser gelandet – dafür bräuchte man ein Wasserflugzeug!');
    else if (vehicle.onGround && amphibian && terrain.isWater(vp.x, vp.z) && !terrain.isLake(vp.x, vp.z)) this.crash('Im Fluss gelandet – zu schmal für den Pelikan!');

    // Das Fluggerät kann gewechselt haben (Einsteigen in die MiG): ab hier immer das aktuelle nehmen
    // tatsächliche Bewegung (mit Wind) für Instrumente und Löschwasser
    this.velocity.subVectors(this.vehicle.position, this.prevPos).divideScalar(Math.max(dt, 1e-4));
    this.climb = this.vehicle.onGround ? 0 : this.velocity.y;
    const dh = wrapDeg(this.vehicle.headingDeg - this.lastHeading);
    this.lastHeading = this.vehicle.headingDeg;
    this.turnRate = approach(this.turnRate, dh / Math.max(dt, 1e-4), 4, dt);

    const ground = terrain.surfaceAt(this.vehicle.position.x, this.vehicle.position.z);
    const agl = this.vehicle.position.y - ground;

    if (this.state !== 'crashed') {
      if (this.hintShown && !this.vehicle.onGround) {
        this.hintShown = false;
        this.msgs.clear('hint');
      }
      // Landung erkannt
      if (this.vehicle.onGround && !this.wasOnGround && this.state === 'flying' && this.stats.kind !== 'person') {
        this.sound.success();
        const lp = this.vehicle.position;
        const onWater = terrain.isLake(lp.x, lp.z);
        const away = Math.hypot(lp.x - airfield.center.x, lp.z - airfield.center.z) > 700;
        this.hud.popup(onWater ? 'Gewassert ✓' : this.stats.kind === 'glider' && away ? 'Außenlandung ✓' : 'Gelandet ✓');
        mode.landed?.(this);
      }
      this.wasOnGround = this.vehicle.onGround;

      mode.update(this, dt, agl);
      if ((this.state as FlightState) !== 'crashed') {
        const traffic = this.handleTraffic();
        // Warnung des Vulkans hat Vorrang vor dem Verkehr
        if ((this.state as FlightState) !== 'crashed') this.hud.setWarning(mode.warning?.() || traffic);
      }
    }

    // Gebietsgrenze
    const pos = this.vehicle.position;
    const margin = terrain.outsideDistance(pos.x, pos.z);
    if (this.state === 'flying' && !mode.boundaryExempt?.()) {
      if (margin > 500) {
        this.outsideTime += dt;
        this.msgs.set('boundary', `Du verlässt das Gebiet – kehre um!\n${Math.ceil(10 - this.outsideTime)}`);
        if (this.outsideTime > 10) this.startFlight();
      } else if (this.outsideTime > 0) {
        this.outsideTime = 0;
        this.msgs.clear('boundary');
      }
    }

    this.syncModel(dt);
    const v = this.vehicle;
    shadow.update(v.position.x, v.position.z, ground, agl, this.stats.size, (this.state as FlightState) !== 'crashed');
    this.agl = agl;
  }

  /** Höhe über Grund aus dem letzten Simulationsschritt */
  private agl = 0;

  /** Fluganzeige: einmal pro Bild statt in jedem Simulationsschritt */
  private updateHud() {
    const { volcano, places } = this.world;
    const v = this.vehicle;
    const nearVolcano = volcano.visible && volcano.distanceTo(v.position) < 1500;
    this.hud.setPlace(nearVolcano ? '🌋 Vulkan Hochplatte' : places.at(v.position.x, v.position.z));
    this.hud.update({
      speed: v.speed,
      altitude: v.position.y,
      aboveGround: this.stats.kind === 'person' ? this.agl - 1 : this.agl,
      heading: v.headingDeg,
      throttle: v.throttle,
      stalled: v.stalled,
      verticalSpeed: this.stats.kind === 'glider' ? v.verticalSpeed : this.climb,
      onGround: v.onGround,
    });
  }

  // ---------- Bildschleife ----------

  /** Tasten und Knöpfe, die nicht steuern (Kamera, Pause, Zeitraffer …) */
  private handleKeys() {
    const { input, touch, save } = this;
    if (input.wasPressed('KeyC') || touch.wasPressed('camera')) {
      this.cameraMode = this.cameraMode === 'chase' ? 'cockpit' : 'chase';
      this.model.model.visible = this.cameraMode === 'chase' && this.state !== 'crashed';
      if (this.cameraMode === 'chase') this.rig.snap(this.vehicle, this.stats);
    }
    if (input.wasPressed('KeyK')) this.hud.toggleControls();
    if (input.wasPressed('KeyI')) this.controls.invertPitch = !this.controls.invertPitch;
    if (input.wasPressed('KeyH') || touch.wasPressed('assist')) {
      const assist = (this.controls.assist = !this.controls.assist);
      this.msgs.set('flash', assist ? '🛟 Flughilfe AN\nrichtet das Flugzeug von selbst gerade aus, wenn du loslässt' : '🛟 Flughilfe AUS\ndu steuerst alles selbst', 2500);
    }
    if (input.wasPressed('KeyP') || input.wasPressed('Escape') || touch.wasPressed('pause')) this.paused = !this.paused;
    if (input.wasPressed('KeyT') || touch.wasPressed('speed')) {
      this.timeScale = TIME_SCALES[(TIME_SCALES.indexOf(this.timeScale) + 1) % TIME_SCALES.length];
      save.timeScale = this.timeScale;
      writeSave(save);
      this.showTimeScale();
      this.hud.popup(`⏩ ${fmtFactor(this.timeScale)}`);
    }
    if ((input.wasPressed('KeyR') || touch.wasPressed('release')) && this.vehicle instanceof GliderPhysics) this.handleLaunchEvent(this.world.launch.release(this.vehicle));
    if (input.wasPressed('KeyB') || touch.wasPressed('drop')) this.dropRequest = true;
    if (input.wasPressed('KeyE') || input.wasPressed('Enter') || touch.wasPressed('action')) this.actionRequest = true;
    if (input.wasPressed('KeyL')) this.ops.toggleMap();
    const spaceRestarts = !this.mode.fires || (this.state !== 'flying' && this.endedFor > RESTART_DELAY);
    if ((input.wasPressed('Space') && spaceRestarts) || touch.wasPressed('restart')) this.startFlight();
    if (input.wasPressed('KeyM') || touch.wasPressed('menu')) this.openMenu();
  }

  private updatePause() {
    const pauseText = '⏸ Pause\n' + (this.touch.enabled ? 'Tippe auf ⏸ zum Weiterfliegen' : 'P zum Weiterfliegen');
    if (this.paused && this.state !== 'menu') {
      if (!this.pauseShown) this.msgs.set('pause', pauseText);
      this.pauseShown = true;
    } else if (this.pauseShown) {
      this.msgs.clear('pause');
      this.pauseShown = false;
    }
  }

  private updateCamera(dt: number) {
    const { view, cockpit } = this;
    const cockpitOn = this.cameraMode === 'cockpit' && this.state !== 'crashed' && this.state !== 'menu' && this.stats.kind !== 'person';
    if (cockpit.visible !== cockpitOn) cockpit.setVisible(cockpitOn);
    // Brett kann seine Höhe ändern (Drehen des Handys, anderes Fluggerät): Kamera anpassen
    view.setPanel(cockpitOn ? cockpit.panelHeight : 0);
    if (cockpitOn) this.rig.cockpit(this.vehicle, this.stats);
    else this.rig.chase(this.vehicle, this.stats, dt);
  }

  private updateCockpit(dt: number) {
    const { vehicle, stats, tmp } = this;
    tmp.set(0, 0, -1).applyQuaternion(vehicle.quaternion);
    const pitch = Math.asin(THREE.MathUtils.clamp(tmp.y, -1, 1));
    tmp.set(1, 0, 0).applyQuaternion(vehicle.quaternion);
    const bank = -Math.asin(THREE.MathUtils.clamp(tmp.y, -1, 1));
    this.cockpit.update(
      {
        kind: stats.kind,
        speed: vehicle.speed,
        maxSpeed: stats.maxSpeed,
        stallSpeed: stats.kind === 'heli' || stats.kind === 'person' ? 0 : stats.stallSpeed,
        altitude: vehicle.position.y,
        agl: vehicle.position.y - this.world.terrain.surfaceAt(vehicle.position.x, vehicle.position.z),
        verticalSpeed: stats.kind === 'glider' ? vehicle.verticalSpeed : this.climb,
        heading: vehicle.headingDeg,
        pitch,
        bank,
        slip: vehicle.slip ?? this.slipEstimate,
        throttle: vehicle.throttle,
        turnRate: this.turnRate,
        onGround: vehicle.onGround,
        stalled: vehicle.stalled,
        tank: this.mode.tank?.() ?? null,
        clock: formatClock(this.hour),
        night: this.world.sky.night,
      },
      dt,
    );
  }

  frame() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const w = this.world;
    const { touch, hud, save } = this;

    this.endedFor = this.state === 'flying' ? 0 : this.endedFor + dt;
    if (this.state !== 'menu' && !this.menu.visible) this.handleKeys();
    hud.setOptions(this.controls.invertPitch, this.controls.assist);
    touch.setAssist(this.controls.assist);
    this.updatePause();

    const active = (this.state === 'flying' || this.state === 'finished') && !this.paused;
    if (active) {
      const newThrottle = touch.takeThrottle();
      if (newThrottle !== null) this.vehicle.throttle = newThrottle;
      // Zeitraffer: mehrere kleine Schritte statt einem großen (damit nichts durchrutscht)
      const steps = Math.ceil(this.timeScale);
      let ran = 0;
      for (let i = 0; i < steps && (this.state === 'flying' || this.state === 'finished'); i++, ran++) this.simulate((dt * this.timeScale) / steps);
      if (ran) this.updateHud();
    }
    // Tastendrücke gelten nur für dieses Bild (sonst wirken sie z. B. nach der Pause oder im nächsten Flug nach)
    this.dropRequest = false;
    this.actionRequest = false;

    const flying = active && this.state !== 'crashed';
    mixEngine(this.sound, this.vehicle, this.stats, this.model, w.launch, flying, this.mode.spool?.() ?? null);
    touch.showExtra('release', this.stats.kind === 'glider' && w.launch.towing && this.state === 'flying');
    touch.showExtra('drop', !!this.mode.canDrop && this.state === 'flying');
    document.body.classList.toggle('person-hud', this.stats.kind === 'person' && this.state !== 'menu');
    touch.setPersonMode(this.stats.kind === 'person' ? (this.vehicle instanceof PersonPhysics && this.vehicle.mode === 'foot' && this.state === 'flying' ? 'foot' : 'air') : null);
    if (this.mode.frame) this.mode.frame(this);
    else {
      // keine Einsatz-Anzeigen
      this.ops.update(null, touch.enabled, null);
      touch.setAction(null);
      this.sound.siren(false);
      hud.setStealth(null, false);
    }

    const scaled = dt * this.timeScale;
    if (!this.paused) {
      // Uhr läuft (1 Stunde pro Minute); bei fester Uhrzeit (Einsatz) steht sie
      const clockRuns = save.clockRuns && this.mode.fixedHour === undefined;
      if (clockRuns && active) this.hour = (this.hour + scaled / 60) % 24;
      this.skyTimer += dt;
      if (this.skyTimer > 1) {
        this.skyTimer = 0;
        if (clockRuns) this.setConditions(false);
      }
      w.airmass.update(scaled, this.vehicle.position, w.sky.cloudColor);
      this.mode.tick?.(scaled);
      w.traffic.update(scaled);
      w.explosion.update(scaled);
      if (w.volcano.visible) w.volcano.update(scaled, this.vehicle.position);
    }
    this.updateCamera(dt);
    if (w.volcano.shake > 0.02 && !this.paused) this.rig.shake(w.volcano.shake);
    this.mode.overlay?.(this);
    const camera = this.view.camera;
    w.terrainRenderer.update(camera.position);
    w.scenery.update(camera.position);
    w.sky.update(dt * (this.paused ? 0 : this.timeScale), camera.position, this.tmp.copy(w.airmass.wind).add(w.wind.velocity));
    w.nightLights.update(dt, w.sky.night);
    w.infil.base.setNight(w.sky.night);
    w.castle.setNight(w.sky.night);
    w.alarm.update(this.paused ? 0 : scaled, camera.position);
    w.airfield.setWind(w.airmass.wind);
    const weather = this.weather;
    const windSpeed = Math.hypot(w.airmass.wind.x, w.airmass.wind.z);
    const from = windFromDeg(w.airmass.wind.x, w.airmass.wind.z);
    hud.setWeatherLine(`🕐 ${formatClock(this.hour)} · ${weather.title} · 🌬 ${Math.round(windSpeed)} m/s aus ${compass8(from)}`);
    if (this.view.panelHeight > 0) this.updateCockpit(dt);
    this.view.render(w.scene);
    touch.showThrottle(this.vehicle.throttle);
    this.input.endFrame();
    touch.endFrame();
  }

  /** Zum Testen: Simulation vorspulen (Sekunden Spielzeit in 1/60-s-Schritten) */
  advance(seconds: number, keys: string[] = []) {
    for (const k of keys) window.dispatchEvent(new KeyboardEvent('keydown', { code: k }));
    for (let t = 0; t < seconds && (this.state === 'flying' || this.state === 'finished'); t += 1 / 60) {
      this.simulate(1 / 60);
      this.actionRequest = false;
      this.world.airmass.update(1 / 60, this.vehicle.position, this.world.sky.cloudColor);
      this.world.traffic.update(1 / 60);
    }
    this.updateHud();
    for (const k of keys) window.dispatchEvent(new KeyboardEvent('keyup', { code: k }));
    this.paused = false;
    this.rig.snap(this.vehicle, this.stats);
    return this.state;
  }

  /** Zum Testen: Aktionstaste auslösen */
  action() {
    this.actionRequest = true;
  }

  setHour(h: number) {
    this.hour = h;
    this.setConditions(false);
  }
}
