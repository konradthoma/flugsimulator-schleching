/**
 * Einfache Geräusche, direkt im Browser erzeugt (keine Sounddateien nötig).
 * Browser erlauben Ton erst nach der ersten Berührung oder Taste.
 */
/** Zuletzt gesetzter Zielwert je Regler */
const targets = new WeakMap<AudioParam, number>();

/**
 * Regler sanft auf einen Zielwert fahren. Bleibt das Ziel (fast) gleich, wird nichts neu geplant:
 * die laufende Annäherung führt ohnehin dorthin, und es entstehen keine neuen Einträge pro Bild.
 */
function glide(param: AudioParam, value: number, time: number, timeConstant: number) {
  const last = targets.get(param);
  if (last !== undefined && Math.abs(value - last) <= Math.abs(last) * 1e-3 + 1e-6) return;
  targets.set(param, value);
  param.setTargetAtTime(value, time, timeConstant);
}

export class Sound {
  private ctx?: AudioContext;
  enabled = true;

  constructor() {
    const unlock = () => {
      if (!this.ctx) this.ctx = new AudioContext();
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    };
    window.addEventListener('keydown', unlock);
    window.addEventListener('pointerdown', unlock);
  }

  private tone(freq: number, start: number, duration: number, type: OscillatorType = 'triangle', volume = 0.15) {
    const ctx = this.ctx;
    if (!this.enabled || !ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  coin() {
    this.tone(988, 0, 0.08);
    this.tone(1319, 0.07, 0.22);
  }

  bigCoin() {
    this.tone(784, 0, 0.1);
    this.tone(1047, 0.08, 0.1);
    this.tone(1568, 0.16, 0.35);
  }

  allCollected() {
    [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, i * 0.1, 0.3));
  }

  success() {
    [659, 784, 988].forEach((f, i) => this.tone(f, i * 0.09, 0.25));
  }

  fail() {
    this.tone(392, 0, 0.25, 'square', 0.08);
    this.tone(330, 0.2, 0.4, 'square', 0.08);
  }

  buy() {
    [880, 1175, 1568].forEach((f, i) => this.tone(f, i * 0.06, 0.18));
  }

  // ---------- Motorgeräusch ----------
  private engineNodes?: { osc: OscillatorNode; filter: BiquadFilterNode; gain: GainNode; lfo: OscillatorNode; lfoGain: GainNode };
  engineEnabled = true;

  /**
   * Dauerton des Motors. kind 'heli' klingt nach "wop-wop" (lauter/leiser im Rotortakt).
   * active = false schaltet ihn leise.
   */
  engine(kind: 'prop' | 'jet' | 'heli', throttle: number, speed: number, active: boolean) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    if (!this.engineNodes) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0;
      lfo.connect(lfoGain).connect(gain.gain);
      osc.connect(filter).connect(gain).connect(ctx.destination);
      osc.start();
      lfo.start();
      this.engineNodes = { osc, filter, gain, lfo, lfoGain };
    }
    const n = this.engineNodes;
    const t = ctx.currentTime;
    const on = active && this.enabled && this.engineEnabled;
    let freq: number, cutoff: number, volume: number, wobble = 0, wobbleRate = 1;
    if (kind === 'heli') {
      freq = 48 + throttle * 30;
      cutoff = 420 + throttle * 300;
      volume = 0.035;
      wobble = 0.03;
      wobbleRate = 6 + throttle * 4;
    } else if (kind === 'jet') {
      freq = 90 + throttle * 160 + speed * 0.3;
      cutoff = 900 + throttle * 1800;
      volume = 0.02 + throttle * 0.02;
    } else {
      freq = 55 + throttle * 70 + speed * 0.3;
      cutoff = 380 + throttle * 600;
      volume = 0.025 + throttle * 0.02;
    }
    glide(n.osc.frequency, freq, t, 0.1);
    glide(n.filter.frequency, cutoff, t, 0.1);
    glide(n.lfo.frequency, wobbleRate, t, 0.1);
    glide(n.lfoGain.gain, on ? wobble : 0, t, 0.1);
    glide(n.gain.gain, on ? volume : 0, t, 0.15);
  }

  // ---------- Segelflug: Variometer und Fahrtwind ----------
  private varioNodes?: { osc: OscillatorNode; gain: GainNode; lfo: OscillatorNode; depth: GainNode };
  private windNodes?: { src: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode };

  /**
   * Variometer-Ton wie im echten Segelflugzeug: Steigen = piepen, je schneller desto höher und hektischer;
   * starkes Sinken = tiefer Dauerton. climb = null schaltet ihn aus.
   */
  vario(climb: number | null) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    if (!this.varioNodes) {
      const osc = ctx.createOscillator();
      osc.type = 'square';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1800;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      // Rechteck-LFO schaltet den Ton an und aus (Piepen)
      const lfo = ctx.createOscillator();
      lfo.type = 'square';
      const depth = ctx.createGain();
      depth.gain.value = 0;
      lfo.connect(depth).connect(gain.gain);
      osc.connect(filter).connect(gain).connect(ctx.destination);
      osc.start();
      lfo.start();
      this.varioNodes = { osc, gain, lfo, depth };
    }
    const n = this.varioNodes;
    const t = ctx.currentTime;
    const on = this.enabled && climb !== null;
    const v = climb ?? 0;
    const vol = 0.022;
    if (on && v > 0.25) {
      glide(n.osc.frequency, 560 + Math.min(v, 6) * 110, t, 0.05);
      glide(n.lfo.frequency, 2 + Math.min(v, 6) * 1.2, t, 0.05);
      glide(n.gain.gain, vol / 2, t, 0.03);
      glide(n.depth.gain, vol / 2, t, 0.03);
    } else if (on && v < -2) {
      glide(n.osc.frequency, Math.max(180, 380 + v * 30), t, 0.1);
      glide(n.depth.gain, 0, t, 0.05);
      glide(n.gain.gain, vol * 0.45, t, 0.1);
    } else {
      glide(n.depth.gain, 0, t, 0.05);
      glide(n.gain.gain, 0, t, 0.05);
    }
  }

  /** Rauschen des Fahrtwinds (Segelflugzeug ohne Motor) */
  airflow(speed: number, active: boolean) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    if (!this.windNodes) {
      const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 0.7;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(ctx.destination);
      src.start();
      this.windNodes = { src, filter, gain };
    }
    const n = this.windNodes;
    const t = ctx.currentTime;
    const on = active && this.enabled && this.engineEnabled;
    glide(n.filter.frequency, 300 + speed * 18, t, 0.2);
    glide(n.gain.gain, on ? Math.min(0.05, 0.004 + (speed / 70) ** 2 * 0.05) : 0, t, 0.2);
  }

  /** Tiefes Grollen (Vulkan); volume 0..1 */
  rumble(volume: number) {
    const ctx = this.ctx;
    if (!this.enabled || !ctx || ctx.state !== 'running' || volume < 0.03) return;
    const t = ctx.currentTime;
    const len = 3;
    const buf = ctx.createBuffer(1, ctx.sampleRate * len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      last = last * 0.97 + (Math.random() * 2 - 1) * 0.03;
      d[i] = last * 6;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 140;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.5 * volume, t + 0.15);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(t);
    this.tone(45, 0, 1.8, 'sine', 0.25 * volume);
  }

  /** Eine Wache ist misstrauisch geworden */
  notice() {
    this.tone(523, 0, 0.12, 'sine', 0.12);
    this.tone(698, 0.1, 0.22, 'sine', 0.12);
  }

  private sirenNodes?: { osc: OscillatorNode; lfo: OscillatorNode; gain: GainNode };

  /** Alarmsirene (auf- und abschwellender Heulton); volume 0..1, z. B. leiser mit der Entfernung */
  siren(active: boolean, volume = 1) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    if (!this.sirenNodes) {
      if (!active) return;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 520;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.35;
      const depth = ctx.createGain();
      depth.gain.value = 260;
      lfo.connect(depth).connect(osc.frequency);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1400;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(filter).connect(gain).connect(ctx.destination);
      osc.start();
      lfo.start();
      this.sirenNodes = { osc, lfo, gain };
    }
    const on = active && this.enabled;
    glide(this.sirenNodes.gain.gain, on ? 0.035 * volume : 0, ctx.currentTime, 0.3);
  }

  private laserNodes?: { osc: OscillatorNode; gain: GainNode };

  /** Dauerton der Laserkanone; höher, wenn der Strahl trifft */
  laser(active: boolean, hitting: boolean) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    if (!this.laserNodes) {
      if (!active) return;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 420;
      const wobble = ctx.createOscillator();
      wobble.frequency.value = 38;
      const depth = ctx.createGain();
      depth.gain.value = 60;
      wobble.connect(depth).connect(osc.frequency);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1300;
      filter.Q.value = 0.8;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(filter).connect(gain).connect(ctx.destination);
      osc.start();
      wobble.start();
      this.laserNodes = { osc, gain };
    }
    glide(this.laserNodes.osc.frequency, hitting ? 640 : 420, ctx.currentTime, 0.04);
    glide(this.laserNodes.gain.gain, active && this.enabled ? 0.05 : 0, ctx.currentTime, 0.02);
  }

  /** Laser überhitzt */
  overheat() {
    this.tone(330, 0, 0.12, 'square', 0.06);
    this.tone(247, 0.13, 0.25, 'square', 0.06);
  }

  /** Plasmakugel trifft den Schutzschild */
  shieldHit() {
    this.tone(880, 0, 0.08, 'square', 0.07);
    this.tone(220, 0.02, 0.3, 'sawtooth', 0.12);
  }

  /** Letzte Sekunden der Uhr */
  tick() {
    this.tone(1200, 0, 0.05, 'square', 0.05);
  }

  /** Ziel explodiert */
  boom() {
    this.tone(150, 0, 0.35, 'sawtooth', 0.16);
    this.tone(75, 0.03, 0.6, 'triangle', 0.22);
  }

  crash() {
    this.tone(110, 0, 0.5, 'sawtooth', 0.2);
    this.tone(70, 0.05, 0.7, 'square', 0.12);
  }
}
