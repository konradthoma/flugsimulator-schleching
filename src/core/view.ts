import * as THREE from 'three';

/** Renderer und Kamera-Projektion (im Cockpit wird die Blickmitte über das Instrumentenbrett geschoben) */
export class View {
  readonly renderer = new THREE.WebGLRenderer({ antialias: true });
  readonly camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.5, 40000);
  /** Höhe des Instrumentenbretts in CSS-Pixeln (0 = kein Cockpit) */
  private panel = 0;
  /** Liefert beim Ändern der Fenstergröße die neue Brett-Höhe */
  panelSource: () => number = () => 0;

  constructor(parent: HTMLElement) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    parent.appendChild(this.renderer.domElement);
    window.addEventListener('resize', () => {
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      if (this.panel > 0) this.panel = this.panelSource();
      this.updateProjection();
    });
  }

  get panelHeight() {
    return this.panel;
  }

  /** Brett-Höhe setzen; die Projektion wird nur bei einer Änderung neu berechnet */
  setPanel(height: number) {
    if (height === this.panel) return;
    this.panel = height;
    this.updateProjection();
  }

  private updateProjection() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const camera = this.camera;
    if (this.panel > 0) {
      camera.setViewOffset(w, h + this.panel, 0, this.panel, w, h);
      camera.aspect = w / (h + this.panel);
    } else {
      camera.clearViewOffset();
      camera.aspect = w / h;
    }
    camera.updateProjectionMatrix();
  }

  render(scene: THREE.Scene) {
    this.renderer.render(scene, this.camera);
  }
}
