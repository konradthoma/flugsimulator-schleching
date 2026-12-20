import * as THREE from 'three';
import { buildWorld } from './core/world';
import { View } from './core/view';
import { Session } from './core/session';
import { exposeForTesting } from './debug';

// Aufbau: Bildausgabe, Welt, Spiel – danach läuft die Bildschleife
const view = new View(document.getElementById('app')!);
const world = await buildWorld(new THREE.Scene());
const session = new Session(world, view);

function frame() {
  session.frame();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

exposeForTesting(session);
