# Alarmstart Herrenchiemsee – Plan

Stand: 26.12.2026 · Grundlage: Code auf `main` nach PR #10

**In einem Satz:** In Unterwössen heulen die Sirenen, du startest mit einem experimentellen Abfangjäger und schießt mit der Laserkanone zehn UFOs ab, bevor sie Schloss Herrenchiemsee einnehmen.

---

## 1. Ausgangslage (im Code und in den Kartendaten geprüft)

| Thema | Befund | Folge |
|---|---|---|
| Schloss | Liegt auf der Karte bei x = 651, z = −15356. Es wird aber als 102 × 91 m großer, 9 m hoher **Holzschuppen** gezeichnet. | Eigenes Schlossmodell nötig, sonst erkennt niemand das Ziel. |
| Strecke | 14,8 km Luftlinie, dazwischen ein Rücken mit ca. 910 m. Durchs Achental ist der Weg frei. | Bei 1.000 km/h knapp 1 Minute Anflug. |
| Wendigkeit | Kurven hängen nur an der Schräglage. Mit Flughilfe schafft jedes Flugzeug höchstens 14°/s; bei 940 km/h ist das ein Radius von über 1 km. | Auch die MiG ist für Luftkampf zu träge. Der neue Jet braucht eigene Kurvenwerte. |
| Schießen | Gibt es im Spiel noch nicht. | Laser, Treffer und Zielhilfe sind neu. |
| Leertaste | Startet sofort **neu**. | Muss in dieser Mission feuern, sonst bricht man im Gefecht versehentlich ab. |
| Wetter | Uhrzeit ist je Mission fest einstellbar, das Wetter nicht. Bei Nebel sieht man 1,8 km weit. | Festes Wetter für die Mission ergänzen. |
| Schon da | Sirene, Explosion, Pfeile am Bildrand, großer Aktionsknopf am Handy, Freischalten eines Jets durch eine Mission | Wiederverwenden. |

---

## 2. Ablauf

Stimmung: ca. 21:20 Uhr, kurz nach Sonnenuntergang, klare Sicht. Das Schloss ist noch zu erkennen, Alarmlichter, Laser und UFOs leuchten. Der übrige Flugverkehr ist abgeschaltet.

| Zeit | Phase | Was passiert |
|---|---|---|
| 0:00 | **Alarmstart** | Der Jet steht mit laufendem Triebwerk auf der Bahn. Sirene, rotierende Lichter. Die Uhr läuft sofort. |
| ca. 0:40 | **Vorhut** | 4 Späher kommen dir am Südufer des Chiemsees entgegen. Hier lernt man das Schießen. |
| ab 1:30 | **Landung** | 6 Landeschiffe sinken paarweise aus drei Richtungen zum Schloss (ca. 1:30, 2:15 und 3:00). |
| Ende | **Sieg** | Alle 10 UFOs sind abgeschossen. Danach darf man frei weiterfliegen. |
| Ende | **Niederlage** | Die Uhr steht auf 0: Eine grüne Energiekuppel schließt sich über dem Schloss, der Brückenkopf steht. |

### Die Uhr ist die ganze Spannung

- Oben steht nur eine Zahl: **„Schloss fällt in 3:40“**. Sie beginnt bei 5:00.
- Jedes gelandete Schiff strahlt das Schloss an, und die Uhr läuft **25 % schneller**.
- Wird es abgeschossen, läuft die Uhr sofort wieder langsamer.
- Rechnerisch: Wer nichts tut, verliert nach ca. 3:20. Wer keines landen lässt, hat die vollen 5:00.
- Die Kuppel wächst sichtbar mit. Man sieht also schon im Anflug, wie es steht.

---

## 3. Der Abfangjäger „Sturmfalke“ (Arbeitstitel)

| Wert | MiG-29 | Sturmfalke |
|---|---|---|
| Höchstgeschwindigkeit | 830 km/h | ca. 1.150 km/h |
| Beschleunigung | 24 m/s² | ca. 45 m/s² |
| Kurve mit Flughilfe | 14°/s | ca. 42°/s |
| Kurvenradius | ca. 950 m (Vollgas) | ca. 220 m bei 580 km/h, ca. 440 m bei Vollgas |

- **Weniger Gas = engere Kurve.** Schnell hinfliegen, zum Kämpfen Gas wegnehmen: mehr muss man nicht lernen.
- Die Steuerung bleibt gleich. Alle anderen Flugzeuge fliegen exakt wie bisher.
- Aussehen: dunkler Pfeilflügler mit Entenflügeln, blau leuchtenden Triebwerken und Laser unter der Nase.
- Nach dem ersten Sieg gehört er dir im Hangar, wie die MiG. Der Laser funktioniert nur in der Mission.

## 4. Die Laserkanone

- **Halten = feuern.** Durchgehender Strahl ohne Flugzeit, man muss also nicht vorhalten.
- **Zielhilfe:** Der Strahl rastet auf UFOs nahe der Bildmitte ein (ca. 4° am Computer, 7° am Handy). Reichweite 1.500 m.
- **Treffer:** Späher ca. 1,2 s, Landeschiff ca. 2 s Strahl. Schaden bleibt erhalten.
- **Hitze:** Nach 3 s Dauerfeuer überhitzt der Laser und kühlt 2,5 s ab. Kurze Stöße sind besser.
- **Bedienung:** Leertaste oder F, am Handy der große Knopf neben dem Gasregler. Neustart per Leertaste geht erst nach Missionsende, der Knopf ↻ jederzeit.

## 5. Die UFOs

| Typ | Verhalten | Gefahr |
|---|---|---|
| **Späher** (4) | Klein, schnell, schlagen Haken und hängen sich an dich | Schießen langsame, gut sichtbare Plasmakugeln |
| **Landeschiff** (6) | Größer, sinkt langsam und gerade zum Schloss | Schießt nicht, beschleunigt aber die Uhr |

- Der Jet hat einen Schutzschild für 5 Treffer. Nach 6 s ohne Treffer lädt er sich auf. Ohne Schild führt der nächste Treffer zum Absturz.
- Kurz vor jedem Haken blinkt der Späher. So kann man reagieren, statt zu raten.
- Reihenfolge und Anflugrichtungen wechseln zwischen vorbereiteten, getesteten Varianten.

## 6. Schauplätze

**Flugplatz Unterwössen:** etwa 10 rotierende Warnlichter am Hangar und entlang der Bahn, mit Lichtstreifen über dem Boden. Die Sirene wird mit der Entfernung leiser. Umgesetzt mit leuchtenden Flächen statt echter Lichtquellen, damit das Handy nicht ruckelt.

**Schloss Herrenchiemsee:** dreiflügeliger Bau auf dem echten Grundriss, helle Fassade mit Fensterreihen, flaches Dach und Gartenachse nach Westen. Es steht danach in allen Spielarten dort. Rammen führt zum Absturz, der Laser beschädigt es nicht.

## 7. Anzeigen

- Oben: Uhr, darunter „UFOs 7 · gelandet 1“
- Mitte: kleines Fadenkreuz, das beim Einrasten rot wird
- Rahmen mit Entfernung um jedes sichtbare UFO (auf 1 km ist es nur wenige Pixel groß)
- Pfeile am Bildrand zu UFOs außerhalb des Bildes, gelandete zuerst
- Zwei kleine Balken: Schild und Laserhitze
- Alles muss auch in der Cockpit-Ansicht und am Handy hoch und quer passen.

---

## 8. Umsetzung in vier Schritten (je ein PR)

| Schritt | Inhalt | Danach sichtbar |
|---|---|---|
| **1 Schauplätze** | Schlossmodell statt Schuppen, Alarmlichter, festes Missionswetter | Schloss in jedem Flug |
| **2 Jet und Laser** | Sturmfalke, Kurvenwerte, Laser, Hitze, Zielhilfe, Bedienung; schwebende Übungsziele | Fliegen und schießen |
| **3 Invasion** | UFOs, Wellen, Uhr, Schild, Kuppel, Sieg und Niederlage, Freischaltung | **Mission komplett spielbar** |
| **4 Feinschliff** | Schwierigkeit nach Testflügen, Töne, Leistung am Handy | Fertige Mission |

**Stand:** Schritt 1 (PR #11) und Schritt 2 (PR #12) sind fertig, Schritt 3 ist gebaut.

Abweichungen in Schritt 2:

- Die Übungsziele sind eine eigene kleine Mission, „⚡ Erprobungsflug Sturmfalke“ mit 8 Drohnen (`src/game/laserRange.ts`, `src/modes/laserTrial.ts`). Sie bleibt als Training erhalten.
- Die Laserhitze ist ein Ring um das Fadenkreuz statt eines Balkens, weil man dort ohnehin hinschaut.
- Zusätzlich: Die Kamera folgt dem Sturmfalken straffer, und sein Cockpit hat keine Mittelstrebe vor dem Ziel.

Abweichungen in Schritt 3 (nach Flügen mit einem automatischen Testpiloten):

- Der Sturmfalke war zu nervös: Eingaben sind jetzt gedämpft, und die engen Kurven nehmen mit der Schräglage zu. Die größte Kurvenrate bleibt bei 42°/s.
- Jeder Abschuss bringt dem Schloss 10 s. Späher halten 0,9 s Strahl aus (statt 1,2), Landeschiffe 1,5 s (statt 2), die Zielhilfe am Computer greift ab 5° (statt 4°). Mit den Startwerten war die Mission kaum zu schaffen.
- Ist der Himmel leer, kommt die nächste Welle sofort.
- Der Schild ist eine kleine Balkenreihe unter dem Fadenkreuz.

**Ausbau (später):** Leitschiff als Endgegner · Sterne-Wertung zusammen mit der geplanten Nachtfalke-Wertung · Schwierigkeitsstufen · Schlossgarten mit Brunnen

### Wo es im Code hinkommt

- Neu:
  - `src/world/castle.ts`: Modell, `blocks()`, Kollision, Kuppel
  - `src/world/alarmLights.ts`
  - `src/game/invasion.ts`: Wellen, Uhr, Ereignisse
  - `src/game/ufos.ts`, `src/game/laser.ts`
  - `src/modes/invasion.ts`
  - `src/ui/combatHud.ts`
- `vehicles/plane.ts`, `physics/planePhysics.ts`: optionaler Faktor `turnBoost` (Standard 1)
- `modes/mode.ts`, `core/session.ts`:
  - `fixedWeather`, analog zu `fixedHour`; alle Stellen, die `save.weather` lesen, müssen ihn beachten
  - `fires`: Leertaste feuert statt neu zu starten
  - Verkehr aus, ohne die Einstellung des Spielers zu ändern
- `ui/opsHud.ts`: Randpfeile herauslösen, damit Wachen und UFOs sie gemeinsam nutzen. Heute sind sie auf Wachen und 160 m begrenzt.
- `ui/menu.ts`: Der Text „Belohnung für … Nachtfalke“ steht fest im Code und muss aus der Mission kommen.
- `core/world.ts`: Schloss in `keepFree`, sonst steht der Schuppen im Modell.

---

## 9. Abnahme und Tests

1. Ohne Eingriff ist das Schloss nach 3:10–3:30 verloren; ohne gelandetes Schiff nach 5:00.
2. Jede Wellenvariante ist mit einem automatischen Testpiloten zu schaffen, mit mindestens 45 s Rest.
3. Kein UFO fliegt durch Gelände oder Schloss oder verlässt die Karte.
4. Die Leertaste startet im Gefecht nie neu, nach Missionsende schon.
5. Zeitraffer, Pause, Neustart und Menü mitten im Gefecht: keine Reste von Sirene, Kuppel, UFOs oder Wetter.
6. Die anderen Flugzeuge fliegen unverändert (gleiche Eingaben, gleiche Flugbahn vorher und nachher).
7. Höchstens 10 % mehr Bildzeit am Schloss mit allen UFOs gegenüber heute.
8. Computer, Handy hoch und Handy quer. Das Querformat gehört auf ein echtes Handy.

## 10. Offene Entscheidungen

1. **Schießen die UFOs zurück?** Vorschlag: ja, aber nur die Späher.
2. **Wie endet die Mission?** Vorschlag: mit dem letzten Abschuss, ohne Pflichtlandung.
3. **Reihenfolge:** Vorschlag: diese Mission zuerst, danach Nachtfalke Schritt 2. Die beiden hängen nicht voneinander ab.

Alle Zahlen in den Abschnitten 2 bis 5 sind Startwerte und werden in Schritt 4 nach Testflügen angepasst.
