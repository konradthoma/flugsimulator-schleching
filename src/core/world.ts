import * as THREE from 'three';
import { Terrain, TerrainRenderer } from '../world/terrain';
import { createSky } from '../world/sky';
import { Scenery } from '../world/scenery';
import { createMajorFeatures } from '../world/mapfeatures';
import { Airfield } from '../world/airfield';
import { AlarmLights } from '../world/alarmLights';
import { Castle } from '../world/castle';
import { Explosion, Shadow, Wind } from '../world/effects';
import { Volcano } from '../world/volcano';
import { AirMass } from '../world/airmass';
import { NightLights } from '../world/nightlights';
import { PlaceNames } from '../world/placeNames';
import { Launch } from '../game/launch';
import { FireMission } from '../game/firefight';
import { Infiltration } from '../game/infiltration';
import { CoinField } from '../game/coins';
import { Race } from '../game/race';
import { Laser } from '../game/laser';
import { LaserRange } from '../game/laserRange';
import { Invasion } from '../game/invasion';
import { Traffic } from '../game/traffic';
import { Missions } from '../game/missions';

/** Südlich von Schleching, Blick nach Norden: hier wird zuerst gebaut und die Münzjagd beginnt */
export const START = new THREE.Vector3(0, 0, 3000);

/** Alles, was in der Welt steht: Gelände, Kulisse, Missionen, Wetter */
export async function buildWorld(scene: THREE.Scene) {
  const sky = createSky(scene);
  const terrain = await Terrain.load('schleching');
  const terrainRenderer = new TerrainRenderer(terrain);
  terrainRenderer.buildAll(START);
  scene.add(terrainRenderer.group);
  const airfield = new Airfield(terrain);
  scene.add(airfield.group);
  const alarm = new AlarmLights(terrain, airfield);
  scene.add(alarm.group);
  const castle = new Castle(terrain);
  scene.add(castle.group);
  const missions = new Missions(terrain, airfield);
  scene.add(missions.group, missions.decor);
  const infil = new Infiltration(terrain, airfield);
  scene.add(infil.group);
  const keepFree = (x: number, z: number) => airfield.blocks(x, z) || missions.blocks(x, z) || infil.base.blocks(x, z) || castle.blocks(x, z);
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
  const laser = new Laser(terrain, lowDetail);
  scene.add(laser.group);
  const laserRange = new LaserRange(terrain, airfield);
  scene.add(laserRange.group);
  missions.list.push(laserRange.mission);
  const invasion = new Invasion(terrain, castle, airfield);
  scene.add(invasion.group);
  missions.list.push(invasion.mission);
  const places = new PlaceNames(terrain, airfield);

  return { scene, sky, terrain, terrainRenderer, airfield, alarm, castle, missions, infil, scenery, coins, race, traffic, shadow, explosion, wind, volcano, airmass, nightLights, launch, fire, laser, laserRange, invasion, places };
}

export type World = Awaited<ReturnType<typeof buildWorld>>;
