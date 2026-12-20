import type { SaveData, ScoreEntry } from '../game/save';
import { addHighscore, writeSave } from '../game/save';

/**
 * Punkte eines Flugs in Rekord und Bestenliste eintragen – genau einmal pro Flug,
 * egal ob er mit Absturz, Neustart, Menü oder an der Gebietsgrenze endet.
 */
export class FlightScore {
  /** Punkte in diesem Flug */
  points = 0;
  private recorded = false;

  constructor(
    private best: (s: SaveData) => number,
    private setBest: (s: SaveData, v: number) => void,
    private list: (s: SaveData) => ScoreEntry[],
  ) {}

  reset() {
    this.points = 0;
    this.recorded = false;
  }

  record(save: SaveData, vehicleName: string): { record: boolean; place: number } {
    if (this.recorded) return { record: false, place: 0 };
    this.recorded = true;
    const score = this.points;
    const record = score > this.best(save);
    if (record) this.setBest(save, score);
    const place = score > 0 ? addHighscore(this.list(save), score, vehicleName, false) : 0;
    writeSave(save);
    return { record, place };
  }
}
