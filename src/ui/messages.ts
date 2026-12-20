/**
 * Die große Meldung in der Bildmitte hat mehrere Quellen. Damit sie sich nicht gegenseitig
 * überschreiben, hat jede ihren eigenen Platz; angezeigt wird die wichtigste.
 * Reihenfolge: Ergebnis > Pause > Gebietsgrenze > Kurzmeldung > Hinweis.
 */
export type MessageSlot = 'result' | 'pause' | 'boundary' | 'flash' | 'hint';

const ORDER: MessageSlot[] = ['result', 'pause', 'boundary', 'flash', 'hint'];

export class Messages {
  private texts: Partial<Record<MessageSlot, string>> = {};
  private timers: Partial<Record<MessageSlot, number>> = {};
  private shown = '';

  constructor(private show: (text: string) => void) {}

  /** Text setzen; mit ms verschwindet er nach dieser Zeit von selbst */
  set(slot: MessageSlot, text: string, ms?: number) {
    this.cancel(slot);
    this.texts[slot] = text;
    if (ms) this.timers[slot] = window.setTimeout(() => this.clear(slot), ms);
    this.render();
  }

  clear(slot: MessageSlot) {
    this.cancel(slot);
    delete this.texts[slot];
    this.render();
  }

  /** Alles weg (Neustart, Menü) – auch laufende Zeitgeber */
  clearAll() {
    for (const slot of ORDER) this.cancel(slot);
    this.texts = {};
    this.render();
  }

  has(slot: MessageSlot) {
    return !!this.texts[slot];
  }

  private cancel(slot: MessageSlot) {
    const t = this.timers[slot];
    if (t !== undefined) window.clearTimeout(t);
    delete this.timers[slot];
  }

  private render() {
    const slot = ORDER.find((s) => this.texts[s]);
    const text = slot ? this.texts[slot]! : '';
    if (text !== this.shown) {
      this.shown = text;
      this.show(text);
    }
  }
}
