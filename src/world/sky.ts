import * as THREE from 'three';
import { seededRandom } from '../util/noise';
import { skyDirection, sunPosition, WeatherInfo, WEATHER } from './weather';

export interface Sky {
  dome: THREE.Mesh;
  /** Wetter und Uhrzeit setzen */
  setConditions(weather: WeatherInfo, hour: number): void;
  /** Aschedunst beim Vulkanausbruch */
  setAsh(ash: boolean): void;
  /** Regen/Schnee, Wolkendecke und Sicht an die Kamera anpassen */
  update(dt: number, camera: THREE.Vector3, wind: THREE.Vector3): void;
  /** 0 = Tag, 1 = tiefe Nacht */
  readonly night: number;
  /** Farbe der Wolken (passend zum Licht) */
  readonly cloudColor: THREE.Color;
  /** Steckt die Kamera gerade in einer Wolke? */
  readonly inCloud: boolean;
}

interface Look {
  e: number;
  horizon: string;
  zenith: string;
  light: string;
  lightI: number;
  hemiSky: string;
  hemiGround: string;
  hemiI: number;
  cloud: string;
}

/** Farben je nach Sonnenhöhe (Grad); dazwischen wird gemischt. */
const LOOKS: Look[] = [
  { e: -14, horizon: '#0b1324', zenith: '#03060f', light: '#8ea4d8', lightI: 0.5, hemiSky: '#3a4d78', hemiGround: '#0d121a', hemiI: 0.5, cloud: '#3c4458' },
  { e: -5, horizon: '#2e3459', zenith: '#0d1430', light: '#9fb0e0', lightI: 0.55, hemiSky: '#4a5480', hemiGround: '#15171f', hemiI: 0.55, cloud: '#5c5f78' },
  { e: 0.5, horizon: '#f08a5a', zenith: '#2c3d72', light: '#ff8a50', lightI: 1.1, hemiSky: '#ffb890', hemiGround: '#3a3030', hemiI: 0.7, cloud: '#ffb090' },
  { e: 8, horizon: '#f2b483', zenith: '#34497e', light: '#ffb37a', lightI: 2.0, hemiSky: '#ffd3b0', hemiGround: '#4a3f3a', hemiI: 0.85, cloud: '#ffd6c2' },
  { e: 25, horizon: '#cfe3f2', zenith: '#3f86d4', light: '#fff4e0', lightI: 2.4, hemiSky: '#dfefff', hemiGround: '#5a6b3a', hemiI: 1.2, cloud: '#ffffff' },
];

function lookAt(e: number) {
  const c = (s: string) => new THREE.Color(s);
  let i = 0;
  while (i < LOOKS.length - 2 && e > LOOKS[i + 1].e) i++;
  const a = LOOKS[i];
  const b = LOOKS[i + 1];
  const k = THREE.MathUtils.clamp((e - a.e) / (b.e - a.e), 0, 1);
  return {
    horizon: c(a.horizon).lerp(c(b.horizon), k),
    zenith: c(a.zenith).lerp(c(b.zenith), k),
    light: c(a.light).lerp(c(b.light), k),
    lightI: THREE.MathUtils.lerp(a.lightI, b.lightI, k),
    hemiSky: c(a.hemiSky).lerp(c(b.hemiSky), k),
    hemiGround: c(a.hemiGround).lerp(c(b.hemiGround), k),
    hemiI: THREE.MathUtils.lerp(a.hemiI, b.hemiI, k),
    cloud: c(a.cloud).lerp(c(b.cloud), k),
  };
}

/** Mond: steht nachts im Süden */
const MOON_DIR = skyDirection(32, 165);
/** Obergrenze des Talnebels bei "Nebel" (m ü. NN) */
const FOG_TOP = 880;

const RAIN_COUNT = 2600;
const SNOW_COUNT = 3200;
const BOX = new THREE.Vector3(140, 90, 140);

/** Himmel mit Sonnenlauf, Mond und Sternen, Wetter, Wolkendecke und Niederschlag. */
export function createSky(scene: THREE.Scene): Sky {
  const fog = new THREE.Fog('#cfe3f2', 4000, 20000);
  scene.fog = fog;
  scene.background = fog.color;

  const uniforms = {
    top: { value: new THREE.Color() },
    bottom: { value: new THREE.Color() },
    sunDir: { value: new THREE.Vector3(0, 1, 0) },
    sunColor: { value: new THREE.Color() },
    moonDir: { value: MOON_DIR.clone() },
    moonColor: { value: new THREE.Color() },
  };
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(18000, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 top; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 sunColor;
        uniform vec3 moonDir; uniform vec3 moonColor;
        varying vec3 vDir;
        void main() {
          vec3 dir = normalize(vDir);
          vec3 col = mix(bottom, top, smoothstep(0.0, 0.5, dir.y));
          float s = max(dot(dir, sunDir), 0.0);
          col += sunColor * (pow(s, 900.0) * 4.0 + pow(s, 24.0) * 0.35);
          float m = max(dot(dir, moonDir), 0.0);
          col += moonColor * (smoothstep(0.99975, 0.9998, m) + pow(m, 60.0) * 0.15);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  dome.renderOrder = -2;
  scene.add(dome);

  // Sterne (hängen am Himmel, der mit der Kamera mitwandert)
  const rand = seededRandom(31);
  const starPos: number[] = [];
  for (let i = 0; i < 1600; i++) {
    const y = rand() * 0.95 + 0.03;
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    starPos.push(Math.cos(a) * r * 17000, y * 17000, Math.sin(a) * r * 17000);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({ color: '#ffffff', size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false });
  const stars = new THREE.Points(starGeo, starMat);
  stars.renderOrder = -1;
  dome.add(stars);

  const hemi = new THREE.HemisphereLight('#dfefff', '#5a6b3a', 1.2);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff4e0', 2.4);
  scene.add(sun);

  // Geschlossene Wolkendecke (bei Bewölkung, Regen, Schnee) bzw. Nebelmeer
  const deckBottomMat = new THREE.MeshBasicMaterial({ color: '#8d959c', side: THREE.DoubleSide });
  const deckTopMat = new THREE.MeshStandardMaterial({ color: '#f4f6f8', roughness: 1, side: THREE.DoubleSide, flatShading: true });
  const deckGeo = new THREE.PlaneGeometry(60000, 60000, 60, 60).rotateX(-Math.PI / 2);
  // die Oberseite ist wellig wie echte Wolken
  const topGeo = deckGeo.clone();
  const tp = topGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < tp.count; i++) tp.setY(i, Math.sin(tp.getX(i) * 0.0021) * 25 + Math.cos(tp.getZ(i) * 0.0017 + tp.getX(i) * 0.0007) * 30 + (rand() - 0.5) * 30);
  topGeo.computeVertexNormals();
  const deckBottom = new THREE.Mesh(deckGeo, deckBottomMat);
  const deckTop = new THREE.Mesh(topGeo, deckTopMat);
  deckBottom.visible = deckTop.visible = false;
  scene.add(deckBottom, deckTop);

  // Regen: kurze Striche, Schnee: Punkte – beide in einer Kiste um die Kamera
  const rainPos = new Float32Array(RAIN_COUNT * 6);
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.LineBasicMaterial({ color: '#b4c2d2', transparent: true, opacity: 0.7, depthWrite: false, fog: false });
  const rain = new THREE.LineSegments(rainGeo, rainMat);
  rain.frustumCulled = false;
  const rainDrops = new Float32Array(RAIN_COUNT * 3);
  for (let i = 0; i < rainDrops.length; i++) rainDrops[i] = (rand() * 2 - 1) * BOX.getComponent(i % 3);

  const snowPos = new Float32Array(SNOW_COUNT * 3);
  for (let i = 0; i < snowPos.length; i++) snowPos[i] = (rand() * 2 - 1) * BOX.getComponent(i % 3);
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos.slice(), 3));
  const snowMat = new THREE.PointsMaterial({ color: '#ffffff', size: 0.35, transparent: true, opacity: 0.9, depthWrite: false });
  const snow = new THREE.Points(snowGeo, snowMat);
  snow.frustumCulled = false;
  rain.visible = snow.visible = false;
  scene.add(rain, snow);

  let weather = WEATHER[1];
  let ash = false;
  let night = 0;
  let inCloud = false;
  const cloudColor = new THREE.Color('#ffffff');
  const horizon = new THREE.Color();
  const baseFog = { near: 4000, far: 20000 };
  const ASH = new THREE.Color('#7d6c62');
  let time = 0;

  const apply = (hour: number) => {
    const { elevation, azimuth } = sunPosition(hour);
    const l = lookAt(elevation);
    night = THREE.MathUtils.clamp((-elevation - 2) / 8, 0, 1);
    const grey = 1 - weather.sun;
    const dayness = THREE.MathUtils.clamp((elevation + 6) / 20, 0.06, 1);
    const greyColor = new THREE.Color('#9aa3ab').multiplyScalar(dayness);

    horizon.copy(l.horizon).lerp(greyColor, grey * 0.85);
    if (weather.id === 'fog') horizon.lerp(new THREE.Color('#c9cfd3').multiplyScalar(dayness), 0.5);
    if (ash) horizon.lerp(ASH, 0.7);
    fog.color.copy(horizon);
    uniforms.bottom.value.copy(horizon);
    uniforms.top.value.copy(l.zenith).lerp(greyColor.clone().multiplyScalar(0.9), grey * 0.9);
    if (ash) uniforms.top.value.lerp(new THREE.Color('#4a4048'), 0.6);

    // Sonne bzw. nachts der Mond als Lichtquelle
    const sunDir = skyDirection(Math.max(elevation, 3), azimuth);
    uniforms.sunDir.value.copy(skyDirection(elevation, azimuth));
    uniforms.sunColor.value.copy(l.light).multiplyScalar(elevation > -1.5 ? weather.sun ** 2 : 0);
    uniforms.moonColor.value.set('#f4f1e6').multiplyScalar(night * (weather.deck || weather.id === 'fog' ? 0.15 : 1));
    if (night > 0.4) sun.position.copy(MOON_DIR);
    else sun.position.copy(sunDir);
    sun.color.copy(l.light);
    if (ash) sun.color.lerp(new THREE.Color('#ffb070'), 0.5);
    sun.intensity = l.lightI * (0.1 + weather.sun ** 2 * 0.9) * (ash ? 0.75 : 1);
    hemi.color.copy(l.hemiSky).lerp(greyColor, grey * 0.5);
    hemi.groundColor.copy(l.hemiGround);
    hemi.intensity = l.hemiI * (1 + grey * 0.1);

    starMat.opacity = night * (weather.deck || weather.id === 'fog' ? 0 : 1);
    cloudColor.copy(l.cloud).lerp(greyColor, grey * 0.5);
    deckTopMat.color.copy(l.cloud).lerp(new THREE.Color('#ffffff'), 0.5);
    deckTopMat.emissive.copy(l.cloud).multiplyScalar(0.35 * dayness);
    deckBottomMat.color.copy(horizon).multiplyScalar(0.85);

    baseFog.near = ash ? 3000 : weather.fogNear;
    baseFog.far = ash ? 16000 : weather.fogFar;
    if (night > 0) {
      // nachts sieht man nicht ganz so weit
      baseFog.far *= 1 - night * 0.35;
    }
    const deck = weather.deck;
    deckBottom.visible = deckTop.visible = !!deck || weather.id === 'fog';
    if (deck) {
      deckBottom.position.y = deck.base;
      deckTop.position.y = deck.base + deck.thickness;
    } else if (weather.id === 'fog') {
      deckBottom.visible = false;
      deckTop.position.y = FOG_TOP;
    }
    rain.visible = weather.precipitation === 'rain';
    snow.visible = weather.precipitation === 'snow';
    rainMat.color.set('#b4c2d2').multiplyScalar(0.3 + dayness * 0.7);
    snowMat.color.set('#ffffff').multiplyScalar(0.35 + dayness * 0.65);
  };
  let hourNow = 13;

  return {
    dome,
    get night() {
      return night;
    },
    get cloudColor() {
      return cloudColor;
    },
    get inCloud() {
      return inCloud;
    },
    setConditions(w: WeatherInfo, hour: number) {
      weather = w;
      hourNow = hour;
      apply(hour);
    },
    setAsh(on: boolean) {
      ash = on;
      apply(hourNow);
    },
    update(dt: number, cam: THREE.Vector3, wind: THREE.Vector3) {
      time += dt;
      dome.position.copy(cam);
      deckBottom.position.x = deckTop.position.x = Math.round(cam.x / 1000) * 1000;
      deckBottom.position.z = deckTop.position.z = Math.round(cam.z / 1000) * 1000;

      // Sicht: in der Wolke fast nichts, im Talnebel wenig, darüber klar
      let near = baseFog.near;
      let far = baseFog.far;
      inCloud = false;
      const deck = weather.deck;
      if (deck && cam.y > deck.base - 15 && cam.y < deck.base + deck.thickness + 25) {
        inCloud = true;
        near = 2;
        far = 90;
      } else if (deck && cam.y >= deck.base + deck.thickness + 25) {
        near = 5000;
        far = 26000; // über den Wolken: klare Sicht
      } else if (weather.id === 'fog') {
        const above = THREE.MathUtils.smoothstep(cam.y, FOG_TOP - 40, FOG_TOP + 60);
        near = THREE.MathUtils.lerp(weather.fogNear, 4000, above);
        far = THREE.MathUtils.lerp(weather.fogFar, 22000, above);
        inCloud = above < 0.5 && cam.y > FOG_TOP - 120;
      }
      fog.near += (near - fog.near) * Math.min(1, dt * 4);
      fog.far += (far - fog.far) * Math.min(1, dt * 4);
      if (inCloud) fog.color.copy(cloudColor).multiplyScalar(0.85);
      else fog.color.copy(horizon);

      // Niederschlag nur unter der Wolkendecke
      const below = !deck || cam.y < deck.base;
      if (rain.visible) {
        rain.visible = below;
        for (let i = 0; i < RAIN_COUNT; i++) {
          const k = i * 3;
          rainDrops[k] += wind.x * dt;
          rainDrops[k + 1] -= 11 * dt;
          rainDrops[k + 2] += wind.z * dt;
          for (let c = 0; c < 3; c++) {
            const b = BOX.getComponent(c);
            if (rainDrops[k + c] < -b) rainDrops[k + c] += 2 * b;
            else if (rainDrops[k + c] > b) rainDrops[k + c] -= 2 * b;
          }
          const x = cam.x + rainDrops[k];
          const y = cam.y + rainDrops[k + 1];
          const z = cam.z + rainDrops[k + 2];
          const o = i * 6;
          rainPos[o] = x;
          rainPos[o + 1] = y;
          rainPos[o + 2] = z;
          rainPos[o + 3] = x - wind.x * 0.12;
          rainPos[o + 4] = y + 1.6;
          rainPos[o + 5] = z - wind.z * 0.12;
        }
        rainGeo.attributes.position.needsUpdate = true;
      } else if (weather.precipitation === 'rain') rain.visible = below;
      if (snow.visible || weather.precipitation === 'snow') {
        snow.visible = below;
        const p = snowGeo.attributes.position as THREE.BufferAttribute;
        const arr = p.array as Float32Array;
        for (let i = 0; i < SNOW_COUNT; i++) {
          const k = i * 3;
          snowPos[k] += (wind.x + Math.sin(time * 1.3 + i) * 0.6) * dt;
          snowPos[k + 1] -= 1.4 * dt;
          snowPos[k + 2] += (wind.z + Math.cos(time * 1.1 + i * 0.7) * 0.6) * dt;
          for (let c = 0; c < 3; c++) {
            const b = BOX.getComponent(c);
            if (snowPos[k + c] < -b) snowPos[k + c] += 2 * b;
            else if (snowPos[k + c] > b) snowPos[k + c] -= 2 * b;
          }
          arr[k] = cam.x + snowPos[k];
          arr[k + 1] = cam.y + snowPos[k + 1];
          arr[k + 2] = cam.z + snowPos[k + 2];
        }
        p.needsUpdate = true;
      }
    },
  };
}
