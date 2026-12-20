# Operation Nachtfalke 2.0 – Plan

Stand: 20.12.2026 · Grundlage: Code auf `main` nach PR #6

Dieser Plan hat drei Teile:

1. **Was heute im Spiel steckt** und wo es sich unlogisch oder unfair anfühlt (Befund aus dem Code)
2. **Gameplay-Design** der neuen Ideen, so genau, dass man es danach bauen und testen kann
3. **Clean-up** des ganzen Codes, eingeplant in dieselben Schritte

Am Ende stehen die Reihenfolge der Umsetzung, die Abnahmekriterien und die Tests.

---

## 1. Befund: Wie die Mission heute funktioniert

| Teil | Heute | Datei |
|---|---|---|
| Ablauf | Phasen `aboard → freefall → canopy → foot → boarding → startup → jet` | `game/infiltration.ts` |
| Sehen | Wachen sehen nur im Taschenlampen-Fächer (22 m, ±15°) oder im Scheinwerferkegel (6 m Radius am Boden). Rempeln (< 1,6 m) zählt immer. | `game/guards.ts` `perceive()` |
| Hören | Geräuschradius je Gangart (schleichen 2,5 m, gehen 9 m, rennen 28 m, Triebwerk bis 500 m). Hören hebt den Verdacht höchstens auf 0,8 (also nie Alarm allein durch Hören). | `infiltration.ts` `sense()` |
| Verdacht | 0,25 = „?“ und umdrehen, 0,6 = hingehen und suchen, 1,0 = Verfolgung + Alarm | `guards.ts` `update()` |
| Gefangen | Verfolgende Wache kommt näher als 1,8 m (im langsamen Jet: 5 m) | `guards.ts` |
| Abwechslung | 1 von 3 Zaunlöchern offen, Streifen starten an zufälligen Stellen | `enemybase.ts` `setHole()`, `guards.ts` `reset(true)` |
| Anzeigen | Verdachtsbalken, Gangart, Lageplan, Höhenmesser | `ui/opsHud.ts`, `ui/hud.ts` |

### Was sich heute unlogisch oder unfair anfühlt

1. **Flutlicht macht nicht sichtbar.** Die acht Flutlichtmasten leuchten am Boden helle Flecken aus, aber `EnemyBase.litAt()` wird nirgends benutzt. Man kann mitten im hellsten Licht stehen und keiner sieht einen. Das widerspricht dem, was man auf dem Bildschirm sieht.
2. **Man weiß nicht, ob man gerade sichtbar ist.** Der Balken zeigt nur den Verdacht der Wachen, nicht, ob man im Licht steht. Spiele wie *Splinter Cell* oder *Thief* lösen das mit einer Lichtanzeige. Ohne sie wirkt Entdecktwerden zufällig.
3. **Alarm hört nie auf.** `raiseAlarm()` setzt `alarm = true` bis zum Ende. Nach einem Fehler sucht die ganze Basis für immer. Das bestraft zu hart und verleitet zum Neustart statt zum Weiterspielen.
4. **Hören hat keine sichtbare Rückmeldung.** Wer zu schnell geht, wird „gehört“, sieht aber nicht, wie weit das Geräusch trägt.
5. **Wachen außerhalb des Bildes** merken etwas („?“ über dem Kopf), aber man sieht es nicht, wenn sie hinter einem stehen.
6. **Der Wind versetzt den Schirm schon** (`main.ts` ~Z. 801), wird aber nirgends angezeigt. Wer abgetrieben wird, versteht nicht warum.
7. **Nach dem Start passiert nichts mehr.** Ob man unentdeckt war oder die ganze Basis in Alarm ist: Der Heimflug ist gleich. Schleichen wird am Ende nicht belohnt.
8. **Keine Wertung.** Geschafft ist geschafft, egal wie. Es gibt keinen Grund, es besser zu machen.
9. **Die Triebwerke anzulassen** macht 500 m weit Lärm, aber weil Hören bei 0,8 aufhört, folgt daraus selten etwas. Der spannendste Moment (7 Sekunden warten, während die Basis aufwacht) ist zahm.

---

## 2. Leitlinien für das Gameplay

Diese Regeln gelten für alles, was neu dazukommt. Jede neue Idee wird daran gemessen.

1. **Eine Regel für Sehen: Licht + Sichtlinie.** Gesehen wird man nur, wenn man beleuchtet ist *und* eine Wache freie Sicht hat. Lichtquellen: Taschenlampe, Scheinwerfer, Flutlicht, Fahrzeuglicht. Im Dunkeln sieht einen nur, wer direkt davor steht (< 3 m).
2. **Eine Regel für Hören: Geräuschradius.** Jede Handlung hat einen Radius in Metern. Wache im Radius → Verdacht steigt, sie dreht sich mit der Lampe dorthin. Hören allein löst nie Alarm aus.
3. **Alles, was zählt, ist sichtbar.** Licht am Boden, Geräuschring, Symbol über der Wache, Pfeil am Bildrand. Der Spieler soll nach jedem Erwischtwerden sagen können: „Klar, ich stand im Licht.“
4. **Warnen, bevor es zu spät ist.** „?“ (misstrauisch) → „!?“ (sucht) → „!“ (verfolgt). Zwischen erster Wahrnehmung und Alarm liegt bei normalem Abstand mindestens 1 Sekunde.
5. **Fehler kosten, aber sie beenden das Spiel nicht.** Alarm macht es schwerer und kostet einen Stern, aber man kann sich wieder verstecken und weitermachen.
6. **Am Handy genauso gut spielbar.** Höchstens ein Kontextknopf („Aktion“) plus Rennen/Ducken. Keine Fingerakrobatik.
7. **Jede Mission etwas anders, aber nie unlösbar.** Zufall nur aus vorbereiteten, getesteten Varianten.

---

## 3. Gameplay-Design im Detail

Die Ideen sind nach Wirkung sortiert. Mit **[Kern]** markierte Punkte machen die Mission erst richtig gut. **[Ausbau]** sind gute Ergänzungen danach.

### 3.1 [Kern] Sichtbarkeit: Licht, Lichtanzeige, Flutlicht

**Regel**
- Für jeden Punkt der Basis gibt es eine **Helligkeit 0..1**:
  `max(Flutlicht(x,z), Scheinwerfer, Taschenlampen, Fahrzeuglicht, Mondlicht 0,08)`.
- **Taschenlampe und Scheinwerfer** sehen wie bisher, nur wer in *ihrem* Licht steht (sie sind die Augen der Wache).
- **Flutlicht** ist neu für die Wahrnehmung: Steht man im Flutlicht (Helligkeit > 0,35), sieht einen **jede** Wache mit freier Sicht bis **45 m**, auch ohne dass sie hinleuchtet. Das ist die Regel, die heute fehlt.
  Die Sehgeschwindigkeit nimmt mit der Entfernung ab:
  `gain = (0,5 + 1,0 · vis) · helligkeit · (1 − d/45)`.
- **Dunkelheit:** Unter 3 m sieht einen jede Wache (heute 1,6 m, nur Rempeln). Über 3 m ist man im Dunkeln unsichtbar.
- **Haltung (`vis`) wie heute:** geduckt still 0,25 · schleichen 0,45 · gehen 1 · rennen 1,4.

**Anzeige: Licht-Auge** (neben dem Verdachtsbalken, ersetzt das 🤫/👀-Symbol)

| Zustand | Symbol | Bedeutung |
|---|---|---|
| versteckt | 🌿 grün | in einem Versteck (3.2) |
| dunkel | ● dunkelgrau | niemand kann dich sehen |
| Halbdunkel | ◐ gelb | Flutlicht-Rand; Wachen sehen dich langsam |
| beleuchtet | ○ weiß, pulsiert | im Licht: jetzt sieht man dich |

**Warum es sich logisch anfühlt:** Was hell aussieht, ist gefährlich. Der Spieler lernt in 10 Sekunden: „Licht meiden“.

**Auswirkung auf das Gleichgewicht:** Vorfeld und Wartefläche der Alarmrotte werden deutlich gefährlicher. Ausgleich:
- Verstecke (3.2) entlang des Wegs zur MiG
- der Stromkasten (3.5) als Option
- Lücken zwischen den Flutlichtkreisen: Die acht Masten werden so gestellt, dass es immer einen dunklen Weg vom Loch zur MiG gibt. Das wird für jede Loch-Variante geprüft (Test 7.2).

### 3.2 [Kern] Verstecke

**Was:** Gebüsch (außerhalb und am Zaun), Kistenstapel, Planen-Lastwagen (darunter) und tiefe Schatten hinter den Schutzbauten.

**Regel**
- Ein Versteck ist ein Kreis (Radius 1,5–3 m) in Basis-Koordinaten, gespeichert in `EnemyBase.hides`.
- Man ist **versteckt**, wenn alle drei Bedingungen gelten:
  - man steht im Kreis,
  - man ist geduckt oder schleicht,
  - keine Wache verfolgt einen gerade.
- Versteckt: `vis = 0`. Nur Rempeln (< 1,6 m) entdeckt einen noch.
- **Wer beim Verstecken gesehen wird, wird gefunden.** Steigt der Verdacht einer Wache über 0,6, während man ins Versteck geht, merkt sie sich das Versteck. Sie geht hin und schaut nach: 4 s Leuchten ins Versteck, dann +0,8 Verdacht. Bleibt man drin, wird man gefangen. So kann man sich nicht vor den Augen einer Wache „wegzaubern“. Das ist logisch und lässt sich ausnutzen: rechtzeitig weiterschleichen.
- **Rennen ins Gebüsch raschelt** (Geräusch 12 m).

**Anzeige**
- Licht-Auge zeigt 🌿.
- Die Figur geht tiefer in die Hocke, wird leicht ausgeblendet und von Blättern umrahmt.
- Auf dem Lageplan sind Verstecke kleine grüne Punkte. Das ist wichtig fürs Planen.

**Verteilung:** Für jedes Zaunloch mindestens 3 Verstecke auf dem dunklen Weg zur MiG, alle 40–80 m eines. Wird für jede Loch-Variante geprüft.

**Bedienung:** Kein extra Knopf. Ducken im Versteck reicht, am Handy also der 🧎-Knopf.

### 3.3 [Kern] Ablenken mit Steinen

**Regel**
- Man hat **3 Steine**. An 2–3 Kieshaufen (auf dem Lageplan markiert) bekommt man wieder 2 dazu.
- **Werfen**
  - Handy: Knopf „🪨 Werfen“ halten. Eine Flugbahn und ein Aufschlagkreis erscheinen 8–25 m vor einem. Mit dem Joystick richtet man sie aus, die Weite wächst mit der Haltedauer (1 s = maximal). Loslassen wirft.
  - Desktop: F halten, Pfeiltasten zielen, loslassen.
  - Abbrechen: Knopf wegziehen bzw. Esc.
- Ein Stein fliegt auf einer echten Wurfparabel und prallt an Gebäuden ab. **Wo er landet, gibt es ein Geräusch mit 18 m Radius.**
- **Wachen im Radius**
  - Streife oder Posten: Verdacht auf mindestens 0,45. Sie dreht sich hin und leuchtet dorthin.
  - Näher als 12 m: Sie geht hin, sucht 6 s und kehrt dann zurück.
  - Turm: Der Scheinwerfer schwenkt hin, wenn der Punkt in seiner Reichweite liegt (80 m). Das schafft ein Fenster, um am Turm vorbeizukommen.
  - Verfolgt sie einen gerade, kümmert sie sich nicht um Steine.
- **Gewöhnung:** Wird dieselbe Wache innerhalb von 30 s ein zweites Mal abgelenkt, dreht sie sich nur noch um, geht aber nicht mehr hin. Beim dritten Mal: Verdacht +0,3 („Da ist doch wer!“). So wird das Werfen nicht zur Allzweckwaffe.
- **Werfen im Licht sieht man.** Wirft man, während man beleuchtet ist, zählt das wie Gehen (vis 1).

**Anzeige**
- 🪨×3 neben der Gangart-Anzeige.
- Aufschlag: kurzer Ring am Boden, der zeigt, wie weit das Geräusch trägt.
- Wachen, die es gehört haben, bekommen „?“.

### 3.4 [Kern] Geräusch und Wachen-Hinweise sichtbar machen

- **Geräuschring:** Bei jedem Schritt (gehen/rennen) bzw. Stein erscheint auf dem Boden kurz ein dünner Kreis mit dem Geräuschradius. Schleichen hat keinen Ring, weil man es nur auf 2,5 m hört.
- **Pfeile am Bildrand** für misstrauische Wachen außerhalb des Bildes: gelbes „?“ bzw. rotes „!“, zeigt in ihre Richtung. Er verschwindet, sobald die Wache wieder ruhig ist.
- **Neue Stufe „!?“** (sucht) zwischen „?“ und „!“. Heute sehen „misstrauisch“ und „sucht“ gleich aus.

### 3.5 [Ausbau] Stromkasten: Licht aus

**Regel**
- Ein Stromverteiler an der Werkstatthalle (u 362, v 172, im Dunkeln).
- **Aktion „⚡ Strom aus“** dauert 3 s (Fortschrittsbalken) und macht dabei Lärm (8 m).
- Danach sind **alle Flutlichter und die zwei Scheinwerfer im Westen für 40 s aus**.
- **Folgen, damit es logisch bleibt:**
  - Alle Wachen werden misstrauisch (Verdacht 0,3; sie bleiben stehen und leuchten herum).
  - Zwei Wachen gehen zum Stromkasten und suchen dort 10 s.
  - Wer dann noch dort ist, wird entdeckt.
  - Nach 40 s geht das Licht wieder an, und der Kasten bleibt bewacht (eine Wache bleibt dort). Man kann ihn also nur einmal benutzen.
- **Anzeige:** Countdown „💡 aus 0:38“ oben, ⚡ auf dem Lageplan.

**Warum gut:** Das ist eine echte Entscheidung. Man kann warten und ausweichen, oder einen lauten Umweg zum Kasten nehmen und hat dann 40 s freie Bahn über das Vorfeld.

### 3.6 [Ausbau] Startschlüssel als Zwischenziel

**Regel**
- Die MiG braucht eine **Startfreigabe-Karte**. Sie liegt zufällig an einem von drei Orten:
  - Wachhaus am Tor (gefährlich, nahe der Torwache),
  - Werkstatthalle (mittel),
  - Fuß des Kontrollturms (Flutlicht).
- Der Ort steht von Anfang an auf dem Lageplan (🔑): Es ist Aufklärung, kein Suchspiel.
- **Aktion „🔑 Nehmen“** dauert 1,5 s, leise.
- Ohne Karte zeigt der Knopf an der MiG „🔒 Startkarte fehlt“, und der Pfeil führt zur Karte.
- **Schwierigkeit:** Auf „Leicht“ gibt es keine Karte.

**Warum gut:** Man muss durch einen zweiten, anderen Bereich, und jede Runde ist der Weg anders.

### 3.7 [Kern] Spannender Start: Triebwerke anlassen

- Die 7 s Anlassen werden zur Bewährungsprobe. Das Triebwerk ist **laut und hell**: Abgasflamme, Positionslichter.
- **Hören ab Anlassen:** Für Triebwerksgeräusche wird die Grenze von 0,8 auf 1,0 aufgehoben. Wer näher als 150 m ist, bekommt in wenigen Sekunden vollen Verdacht. Wachen kommen gerannt und Scheinwerfer schwenken her.
- **Fluchtfenster:** Man kann rollen, sobald der Balken bei 60 % ist (mit halber Leistung). Es ist also ein Wettlauf: früh losrollen und langsam beschleunigen, oder warten und voll durchstarten.
- **Gefangen** wird man nur, wenn eine Wache am stehenden oder langsamen Jet (< 6 m/s) ist. Wie heute.
- **Anzeige:** Balken „Triebwerke“ und darunter die Zahl der Wachen, die kommen: „🏃 2 Wachen kommen“.

### 3.8 [Kern] Verfolgung durch einen Abfangjäger (ohne Waffen)

**Wann:** Nur wenn es zum Alarm kam, also auch wenn er erst beim Anlassen ausgelöst wurde. **Wer unentdeckt startet, fliegt in Ruhe heim.** Das ist die Belohnung fürs Schleichen.

**Ablauf**
1. 20 s nach dem Abheben startet eine zweite MiG von der Basis. Eine Meldung warnt: „📡 Abfangjäger gestartet!“.
2. **Der Verfolger** fliegt per Verfolgungskurve mit Vorhalt auf dich zu. Er ist 10 % schneller als du, fliegt aber nie tiefer als **250 m über Grund**. Er prüft das Gelände 3 s im Voraus, wie ein echter Jet ohne Tiefflugradar.
3. **Erfassen statt Schießen:** Der Verfolger hat einen Erfassungsbalken 0..100 %. Er steigt, wenn drei Dinge gelten:
   - Abstand < 2,5 km,
   - du bist vor ihm (±40°),
   - freie Sicht (Geländeprüfung entlang der Linie, 12 Stützpunkte).

   Er steigt in 8 s auf 100 %. Wenn eine der Bedingungen fehlt, sinkt er mit 15 % pro Sekunde.
4. **100 % = „Abgefangen“:** Er setzt sich neben dich und zwingt dich zur Landung. Mission verloren. Es fallen keine Schüsse, das passt zur Grundregel.
5. **Entkommen**
   - **Tief fliegen**: unter 150 m über Grund in Tälern. Er kann dir nicht folgen, und die Berge nehmen ihm die Sicht.
   - **Hinter Berge kurven**.
   - **Heimatgebiet erreichen:** Ab 6 km vor Unterwössen dreht er ab („Eigene Jäger übernehmen“).
   - Nach 120 s gibt er auf (Treibstoff).
6. **Radar** (statt eigenem Punkt 11): Solange du **höher als 300 m über Grund** fliegst, weiß der Verfolger immer, wo du bist. Darunter kennt er nur deine letzte gesehene Position und fliegt dorthin.

**Anzeige**
- Pfeil am Bildrand zum Verfolger mit Entfernung („✈ 1,8 km“).
- Erfassungsbalken rot.
- Ein Piepton wird schneller, je voller er ist.
- Ein Zeichen „📡 sichtbar / versteckt“, je nachdem, ob man über oder unter 300 m fliegt.

**Fairness:**
- Auf „Leicht“ gibt es keinen Verfolger.
- Auf „Normal“ startet er nur bei Alarm.
- Auf „Profi“ startet er immer, auch ohne Alarm, mit 40 s Verzögerung.

**Warum es sich logisch anfühlt:** „Er ist schneller, aber er traut sich nicht so tief“ ist sofort verständlich, und es passt dazu, dass die Mission sonst auch mit Gelände und Deckung spielt.

### 3.9 [Kern] Wertung: Sterne und Bilanz

**Drei unabhängige Sterne** (wie in vielen Handyspielen, jeder für sich erreichbar):
- ⭐ **Geschafft:** in Unterwössen gelandet
- ⭐ **Phantom:** kein Alarm ausgelöst
- ⭐ **Schnell:** unter der Zielzeit (Normal 6:30, Leicht 8:00, Profi 5:30; wird nach Tests festgelegt)

**Bilanz am Ende** (statt einer einzigen Zeile):
```
🪂 Operation Nachtfalke – geschafft!
⭐ Geschafft  ⭐ Phantom  ☆ Schnell (7:12 / 6:30)
Landung: weich · Entdeckt: 0× · Steine: 2 · Verstecke: 3
+250 Punkte  +100 Phantom-Bonus
Bestzeit: 6:58
```

**Speichern:**
- `save.missionStars['nachtfalke:normal'] = 0..3` (der beste Wert bleibt)
- Bestzeit je Schwierigkeit
- Bestenliste `highscores.nachtfalke` (Zeit, nur mit ⭐⭐⭐ oder für alle; Vorschlag: für alle, mit Sternen)

**Menü:** Die Missionskarte zeigt die besten Sterne je Schwierigkeit.

### 3.10 [Kern] Schwierigkeitsstufen

| | Leicht | Normal | Profi |
|---|---|---|---|
| Streifen | 5 (ohne Vorfeld und Zaun Nord) | 7 | 7 + Hund (3.11) |
| Taschenlampe | 18 m | 22 m | 24 m |
| Scheinwerfer folgen | 4 m/s | 5 m/s | 6,5 m/s |
| Startkarte | nein | ja | ja |
| Steine | 5 | 3 | 2 |
| Alarm klingt ab | nach 40 s | nach 60 s | nie |
| Verfolger | nie | bei Alarm | immer |
| Lageplan | mit Streifenwegen | mit Streifenwegen | nur Gebäude |
| Abfangen am Schirm | automatisch | mit Flughilfe | selbst |

Gewählt wird im Menü auf der Missionskarte. Leicht/Normal/Profi steht als Knopfreihe unter der Beschreibung.

### 3.11 [Ausbau] Hund (nur Profi)

**Regel**
- Ein Hund begleitet die Vorfeld-Streife.
- Er **riecht** dich bis 12 m, mit dem Wind bis 20 m, gegen den Wind nur 6 m (Wind aus `airmass.wind`). Das funktioniert auch im Dunkeln und auch im Versteck.
- Riecht er etwas, bellt er (Geräusch 40 m). Seine Wache geht in den Zustand „sucht“, Richtung Hund.
- Der Hund läuft nie allein los. Er bleibt an der Leine, damit es fair bleibt.

**Anzeige:** Auf dem Boden zeigt ein Wind-Pfeil die Windrichtung. Der Lageplan zeigt die Hundestreife mit 🐕.

### 3.12 [Ausbau] Absprung mit Wind und Landezonen

- Der Windversatz am Schirm gibt es schon. Neu ist, dass man ihn sieht:
  - Windpfeil mit Stärke am Höhenmesser („🌬 4 m/s ↗“),
  - im Lageplan während Fall und Schirm ein Kreis „hier landest du ungefähr“ (Vorausberechnung: Sinkrate × Höhe × Wind).
- **Drei Landezonen** auf dem Lageplan, jede mit Vor- und Nachteil:
  - **Wiese Süd** (sicher, 350 m Fußweg)
  - **Waldrand West** (Deckung, Bäume = harte Landung, wenn man sie trifft)
  - **Hof Ost** (nah am Loch Ost, aber Hund/Hofhund auf Profi)
- In die Basis zu springen bleibt möglich, ist aber riskant (Flutlicht!).
- Im Wald zu landen: harte Landung, außer man fängt sauber ab.

### 3.13 [Ausbau] Lastwagen mit Scheinwerfern und offenes Tor

- Ein Lastwagen fährt alle 90 s eine Runde: Tor → Unterkünfte → Vorfeld → Tor.
- **Die Scheinwerfer sind ein Lichtkegel** (35 m, ±20°). Der Fahrer sieht darin wie eine Wache.
- **Am Tor öffnet sich die Schranke** 8 s lang. Die Torwache schaut dann zum Lastwagen, also weg vom Tor. So entsteht ein zweiter Weg hinein, als Variante für Geduldige.
- **Mitfahren** (hinten aufspringen) wird bewusst **nicht** eingeplant: Es braucht viel Sonderlogik (Kamera, Absteigen, Kollision) für wenig Spielspaß.

### 3.14 [Ausbau] Weitere Varianten

- **MiG-Standort:** 1 von 2 Plätzen (Alarmrotte am Bahnanfang oder vor einem Schutzbau). Zusammen mit 3 Löchern und 3 Kartenorten ergibt das 18 Kombinationen.
- **Saat-Nummer:** Jede Runde hat eine Nummer (z. B. „Einsatz 4711“). Damit lässt sich dieselbe Variante nochmal spielen. Dafür wird `Math.random()` in `begin()`/`reset()` durch einen seeded Zufall ersetzt (siehe Clean-up).

### 3.15 Einsatzbesprechung (Briefing) vor dem Start

Bevor man in der Hercules steht, kommt ein Bildschirm:
- Lageplan dieser Runde (Loch, Karte, MiG, Verstecke, Landezonen)
- die drei Ziele mit Sternbedingungen
- Steuerung kurz (Handy oder Tastatur, je nach Gerät)
- Knopf „Los geht's“

So weiß man vorher, worauf es ankommt, und kann den Weg planen.

### Bewusst weggelassen

- **Wachen überwältigen oder K.O. schlagen:** Das passt nicht zur Grundidee „keine Gewalt“.
- **Verkleiden als Wache:** Lustig, aber es hebelt das Lichtsystem aus und braucht viel Sonderlogik.
- **Mitfahren auf dem Lastwagen:** Begründung siehe 3.13.

---

## 4. Bedienung (alle neuen Aktionen)

| Aktion | Desktop | Handy |
|---|---|---|
| Laufen/Richtung | Pfeile, A/D | Joystick |
| Ducken (→ im Versteck verstecken) | Shift halten | 🧎 umschalten |
| Rennen | W/S Tempo | 🏃 halten (beendet Ducken) |
| Kontextaktion: Einsteigen, Karte nehmen, Strom aus, Steine aufheben | E | grüner Aktionsknopf |
| Stein werfen | F halten, loslassen | 🪨-Knopf halten, Joystick zielt, loslassen |
| Lageplan | L | 🗺 |

**Reihenfolge beim Aktionsknopf**, wenn mehreres möglich ist: Einsteigen > Karte > Strom > Steine aufheben.

Werfen hat einen eigenen Knopf, damit er nie mit „Einsteigen“ verwechselt wird. Am Handy erscheint 🪨 nur zu Fuß, über dem Ducken-Knopf.

---

## 5. Clean-up

Grundlage ist eine Durchsicht aller 41 Quelldateien (~11 800 Zeilen), CSS und HTML. Die wichtigsten Fehler habe ich zusätzlich direkt im Code nachgeprüft (mit ✔ markiert). Die Pakete sind so geschnitten, dass sie zu den Umsetzungsschritten in Abschnitt 6 passen.

### 5.1 Echte Fehler (zuerst beheben, Paket „B“, klein)

| # | Fehler | Wo | Lösung |
|---|---|---|---|
| B1 ✔ | **Pause löscht das Ergebnis:** nach Absturz/Ziel pausieren und weiter → die Ergebnismeldung ist weg. Ebenso H drücken nach dem Ziel, und alte `setTimeout`s löschen nach einem Neustart den Starthinweis. | `main.ts` ~920–928, 486, 632, 638 | Eine **Meldungs-Spur mit Vorrang**: Ergebnis > Pause > Gebietsgrenze > Kurzmeldung > Hinweis, mit eigenen, beim Neustart gelöschten Timern (`ui/messages.ts`) |
| B2 | **Punkte zählen nur beim Absturz:** Münzflug und Vulkan schreiben Rekorde/Bestenliste nur in `crash()`. Neustart, Menü oder Gebietsgrenze verwerfen den Flug. Vulkan speichert nur alle 25 Punkte. | `main.ts` 382–393, 669 | `progression.ts` mit `recordFlight()` bei jedem Flugende |
| B3 ✔ | **Lageplan/HUD: „1.2 km“** statt „1,2 km“ | `hud.ts` 139 (+8 Stellen mit eigener Formatierung) | `fmt1()`-Helfer |
| B4 ✔ | **CSS: Handy-Schriftgröße der Meldung wirkt nie**, weil eine spätere Grundregel gleicher Stärke sie überschreibt | `style.css` 26 vs. 67 | beim CSS-Umbau (5.5) |
| B5 ✔ | **Baum-Raster versetzt an Kachelgrenzen:** 2000/24 ist keine ganze Zahl → dichtere Baumstreifen an den Nähten, Bäume außerhalb ihrer Kachel | `scenery.ts` 13, 356 | Abstand 25 m |
| B6 ✔ | `hash2` kann genau 1,0 liefern → Index außerhalb der Farbliste | `util/noise.ts` 7 | durch 2³² teilen |
| B7 | Eingaben bleiben hängen: `dropRequest`/`actionRequest` werden außerhalb der Missionen nie verbraucht | `main.ts` 913–914 | pro Bild zurücksetzen |
| B8 | Feuer-Mission rechnet im Zustand „finished“ weiter; Feuer/Nachtfalke-Gruppen bleiben hinter dem Menü sichtbar | `main.ts` 534–538, `openMenu` | `mode.end()` beim Menü |
| B9 | Ein Ereignis pro Schritt: „Tank voll“ und „gelöscht“ im selben Schritt überschreiben sich | `firefight.ts` 305, 353, 371 | Ereignisliste |
| B10 | „B Löschwasser abwerfen“ steht in der Hilfe bei jedem Hubschrauber, auch im Freiflug | `main.ts` 212 | nur in der Löschmission |
| B11 | Zurücksetzen im Menü lässt `timeScale`, `mode`, `hour` in `main.ts` alt | `menu.ts` 145 | nach dem Zurücksetzen neu laden |
| B12 | Cockpit im Hochformat: Brett-Höhe und Kamera-Versatz laufen auseinander, wenn der Gasregler ein-/ausgeblendet wird; dazu Layout-Messung jedes Bild | `cockpit.ts` 85–87, `main.ts` 59 | Höhe in `layout()` berechnen und an die Kamera melden |
| B13 | Zaun: bei niedriger Bildrate kann man beim Rennen durch den 0,4 m dünnen Zaun „tunneln“ | `enemybase.ts` 146–155 | Schritt aufteilen (max. 0,25 m pro Prüfung) |
| B14 | Speicherstand wird ungeprüft übernommen; kaputte Werte lassen das Menü abstürzen, Werte gehen ungeschützt in `innerHTML` | `save.ts` 97–99, `menu.ts` 204–328 | `sanitize()` je Feld beim Laden, `esc()` für Texte |
| B15 | `AirMass.update` stürzt ab, wenn es vor `setConditions` läuft | `airmass.ts` 172 | Schutzabfrage |
| B16 | Flugzeug: Sinken im Strömungsabriss ohne Grenze (Segler: 12 m/s) | `planePhysics.ts` 106 | begrenzen |

### 5.2 Struktur: `main.ts` aufteilen (Paket „A“, groß, vor allem anderen)

`main.ts` hat 1 080 Zeilen und ~40 veränderliche Variablen. Jeder Spielmodus ist über `mode === …`, `mission?.id === …` und ~15 `isInfil()`-Abfragen quer durch die Datei verdrahtet. Neue Mechaniken (Steine, Verfolger, Wertung) würden das verdoppeln. Deshalb zuerst:

**Neue Aufteilung**
```
src/
  main.ts                 nur noch: Welt bauen, Bildschleife, Modus wählen (~200 Zeilen)
  core/renderer.ts        Renderer, Kamera-Projektion, Cockpit-Versatz, Größenänderung
  core/session.ts         Zustand menu|flying|finished|crashed, Start, Ende, Pause, Gebietsgrenze
  core/progression.ts     Punkte, Rekorde, Bestenlisten, Freischalten (heute verteilt in main.ts + menu.ts)
  core/vehicleController  Fluggerät wechseln, Physikschritt, Wind, Wasser-/Bodenkontakt
  input/controls.ts       Tastatur + Touch → VehicleControls, Tasten-Tabelle
  camera/cameraRig.ts     Verfolger-/Cockpitkamera, Wackeln; Cockpit-Augpunkt in die Fahrzeugdaten
  audio/engineMix.ts      Motorklang je Fluggerät
  ui/messages.ts          Meldungs-Spur (B1)
  modes/                  ein Modul je Spielart:
    coins.ts race.ts free.ts soaring.ts volcano.ts stepMission.ts fire.ts nachtfalke.ts
  world/buildWorld.ts     Gelände, Flugplatz, Kulisse, Verkehr …
  debug.ts                window.game
```

**Eine Schnittstelle für alle Spielarten**
```ts
interface GameMode {
  begin(ctx): { spawn; vehicle?; hour?; hint? };
  update(ctx): ModeEvent[];        // nur Logik, kein DOM
  hud(ctx): HudState;              // Großzeile, Unterzeile, Ziel, Warnung, Ops-Anzeigen, Aktion
  result(kind): ResultText;        // Punkte + Meldung
  end(): void;                     // Gruppen ausblenden, stoppen
  flags?: { clockFrozen?; boundaryExempt?; throttleLocked? };
}
type ModeEvent = popup | flash | done | fail | crash | swapVehicle;
```
- `FireEvent` und `MissionEvent` sind schon heute gleich und werden zu `ModeEvent`.
- Das Muster `setTopInfo(…) + pointTo(done ? undefined : X.target)` (8× kopiert) wird zu `hud()`.
- Die Ergebnistexte (6× kopiert) werden zu `resultMessage()`.
- `save.GameMode` heißt dann `ModeId`, um den Namenskonflikt zu vermeiden.

**Nachtfalke als `modes/nachtfalke.ts`** bündelt alle heutigen Sonderfälle aus `main.ts`: Einstieg in die MiG, gesperrtes Gas, Triebwerkston, Hercules, Aktionsknopf, Lageplan-Daten, Sirene, eingefrorene Uhr.

**Regel für den Umbau:** keine Verhaltensänderung. Vorher und nachher dieselben Skript-Tests (7.1) plus ein Durchgang jeder Spielart.

### 5.3 Missions-Code (Paket „M“, beim jeweiligen Schritt)

| # | Aufräumen | Wo |
|---|---|---|
| M1 | **Gangart-Profil als eine Tabelle**: Schwellen 0,34/0,72, Tempo 1,7/3,6/7 m/s, Touch-Werte 0,2/0,5/0,9, Sichtbarkeit und Geräusch je Gangart. Heute verteilt auf Physik, `sense()`, `ops()` und Touch. | `personPhysics.ts` 71–76, 232–243; `infiltration.ts` 263–264, 333 |
| M2 | **Licht-Konstanten an einem Ort:** `LIGHTS_ON` 0,15 steht in `guards.ts` und als Zahl in `enemybase.setNight`. Die Schwenkweite der Scheinwerfer (50 ± 28) steht in `guards.ts`, `BEAM_REACH` (80) davon getrennt in `enemybase.ts`. | `guards.ts` 77, 577; `enemybase.ts` 28, 215 |
| M3 | **`litAt()` nutzen statt löschen** (wird zur Flutlicht-Regel 3.1) | `enemybase.ts` 201 |
| M4 | **Ziel-Logik doppelt:** `infil.target()` und die Ziel-Wahl für den Lageplan in `main.ts` 972 → eine Methode `goal()` | `infiltration.ts` 295, `main.ts` 972 |
| M5 | Liste `['canopy','foot','boarding','startup']` in `main.ts` → `infil.sneaking` | `main.ts` 605 |
| M6 | Doppelter bzw. verrutschter Doc-Kommentar | `infiltration.ts` 28–34, 310–311 |
| M7 | `setHerc()` legt jedes Bild 3–4 neue Vektoren an | `infiltration.ts` 387–405 |
| M8 | `lineClear()` baut pro Kasten eine Funktion und pro Aufruf Objekte. Wird für jede Wache in jedem Bild aufgerufen. `collide()` baut Arrays. | `enemybase.ts` 150–183 |
| M9 | `updateFoot()` legt jedes Bild 2 Vektoren an | `personPhysics.ts` 228, 259 |
| M10 | **Lageplan zeichnet jedes Bild alles neu**, `layout()` filtert jedes Bild die Kästen → statische Ebene einmal in ein Offscreen-Canvas, darüber nur Spieler/Ziel. `opsHud.ts` (445 Z.) teilen: `ui/baseMap.ts` | `opsHud.ts` 150–400 |
| M11 | Wachen: Lampengehäuse, Lichtkegel-Material, Icon-Material pro Wache neu → teilen | `guards.ts` 231–262 |
| M12 | `Math.random()` in `begin()`/`reset()` → seeded Zufall mit Einsatznummer (3.14) | `infiltration.ts` 117, `guards.ts` 176–183 |
| M13 | `enemybase.ts` teilen: Lage-Daten (Zaun, Löcher, Türme, Masten, Verstecke) als eine Datenliste, Bau-Funktionen, Abfragen (`collide`, `lineClear`, `layout`) | `enemybase.ts` |
| M14 | Tor-Position doppelt berechnet; Materialien in Schleifen; 5 gleiche Glow-Texturen für die Türme | `enemybase.ts` 97/327, 296–352, 514 |
| M15 | `animatePerson` nimmt `mode: string` und holt das Skelett untypisiert aus `userData.rig` | `person.ts` 73–82 |

### 5.4 Gemeinsame Helfer (Paket „H“, in Paket A)

- `util/geo.ts`: `headingOf(dx,dz)`, `forwardOf(h)`, `headingDeg()`, `windFromDeg()` (heute ~24× von Hand) plus `segmentPointDist2` (3×).
- `GroundFrame`: Für das lokale Koordinatensystem `world(u,v)` / `local(x,z)` gibt es heute zwei getrennte Versionen in Flugplatz und Feindbasis.
- `util/three.ts`:
  - `canvasTexture()` und `radialTexture()` (heute 7× von Hand, 3 Glow-Kopien),
  - `drapedRect()` (Flugplatz und Basis),
  - `approach(x, ziel, rate, dt)` (~23× als Glättungsformel ausgeschrieben).
- `util/constants.ts`: `G`, `UP` (heute je 4×).
- `util/format.ts`: `fmt1`, `formatTime`, Himmelsrichtungen (heute 2 Listen).
- **Achtung, Falle:** Es gibt zwei `smoothstep` mit **umgekehrter Argumentreihenfolge** (`noise.ts` vs. three.js). Die eigene wird in `smoothstepRange` umbenannt.
- Zwei `mat()`-Helfer gleichen Namens mit unterschiedlicher Rauheit; zwei `Gait`-Typen.

### 5.5 CSS (Paket „C“, in Paket A)

- **Breakpoints bündeln:** 13 verstreute `@media`-Blöcke → je Breakpoint ein Block am Dateiende, in der Reihenfolge Grund → HUD → Touch → Cockpit → Einsatz → Menü.
- **`#top-center`** hat am Handy 5 konkurrierende `top`-Werte und wird an 3 Stellen neu positioniert → eine Stelle.
- **Doppelte Regeln** entfernen: `.action-btn`, `#ops-alt .vs/.tag`, `.buttons button` (44 px schlägt 46 px), `#hud` z-index.
- **Tote Regeln** entfernen:
  - `.throttle-slider.person::before/::after`,
  - die Handy-Regel für `.instruments` (dort immer ausgeblendet),
  - doppeltes `person-hud .instruments`.
- **Ein globales `[hidden]{display:none!important}`** statt 8 Einzelregeln.
- **Variablen** `--safe-t/-b/-l/-r` (heute ~25× `max(…, env(safe-area-inset-…))`) und `--stick-size`/`--slider-w`. Die Knöpfe sind heute mit festen Pixel-Abständen (92 px, 186 px) an Joystick und Regler gekoppelt.
- **Gemeinsame `.tile`-Klasse** für Menükarten (4× gleiche Grundregeln).

### 5.6 Leistung (Paket „P“, eigener kleiner PR nach Paket A)

Wirkung am Handy, absteigend:

1. **Gelände-Kacheln bauen:** ~6× `heightAt` pro Eckpunkt (Steigung + Höhe + Farbe) → Höhen einmal in ein Raster, Steigung aus Nachbarn. Der Indexpuffer ist je Detailstufe immer gleich → einmal anlegen. (`terrain.ts` 391–441)
2. **Bäume:** pro Baum Matrix, 2 Vektoren, Farbe neu (bis 7 000 je Kachel) → Ruckler beim Fliegen. (`scenery.ts` 387)
3. **HUD schreibt in jedem Physik-Teilschritt** ins DOM (bei 3× Zeitraffer 3× pro Bild), dazu `placeName` mit Suche über alle Orte → einmal pro Bild, nur bei Änderung schreiben. (`main.ts` 870–871, `hud.ts`)
4. **Cockpit zeichnet alle Instrumente jedes Bild neu** (inkl. 72 Kompass-Striche) → Zifferblätter vorzeichnen, nur Zeiger zeichnen.
5. **Regen:** 2 600 kleine Arrays pro Bild (`sky.ts` 305). **Vulkan-Rauch:** pro Wolke `Euler` + 2 `Color` pro Bild (`volcano.ts` 484–490). **Feuer:** Vektoren pro Wassertropfen, `filter()` mehrfach pro Schritt (`firefight.ts`).
6. **Münzen:** `remaining` filtert ~500 Münzen pro Schritt → Zähler.
7. **Ton:** `setTargetAtTime` auf 4–5 Reglern jedes Bild, auch ohne Änderung.
8. **GPU-Speicher:** Missions-Markierungen und Feuer-Kreise werden bei jedem Neustart neu gebaut, aber nicht freigegeben (`missions.ts` 268–277, `firefight.ts` 179, 214).
9. **Speichern** bei jeder Münze und jedem Menü-Klick → gebündelt alle 1 s und beim Verlassen der Seite.

### 5.7 Physik vereinheitlichen (Paket „F“, optional, nach Schritt 4)

- `planePhysics.ts` und `gliderPhysics.ts` sind zu ~60 % gleich: Lagewinkel, Bodenlenkung, Kurvenrate, Strömungsabriss, Bodenkontakt. → Basisklasse `FixedWingPhysics` und je Fluggerät eine Tabelle `LandingLimits`. Die verstreuten Absturzgrenzen (Hang, Schräglage, Nase, Sinken) sind die spielwichtigsten Zahlen im ganzen Code.
- Nicht dringend, weil es heute funktioniert. Es lohnt sich aber, bevor weitere Fluggeräte dazukommen.

### 5.8 Speicherstand v2 (in Schritt 4 „Wertung“)

- `version`-Feld und geordnete Migrationen. Heute gibt es zwei Einzelfall-Umbauten (`evening`, alter Hangar).
- `sanitize()` je Feld (Typ, erlaubte Werte), unbekannte alte Schlüssel verwerfen.
- `upgrades` trennen: `ownedUpgrades: string[]` + `upgradeOn: Record<string, boolean>`. Heute bedeutet „Schlüssel vorhanden“ gekauft und „Wert“ eingeschaltet.
- `bestFlight`/`bestVolcano` sind doppelt zu `highscores[0]` → eine Quelle.
- Neu: `missionStars`, Bestzeit je Schwierigkeit, `highscores.nachtfalke`.

### 5.9 Tote Teile (nebenbei löschen)

Diese Teile werden nirgends benutzt oder sind nur noch alte Reste:
- `FireMission.idle()`
- `Launch.releaseHeight`
- `LaunchEvent 'info'`
- `UP`, `void glider`, `void agl`, `void g`
- `CoinField.total`
- `Settings.evening` (→ Migration)
- `PlaneControls`, `PlaneModel`
- `Terrain.width/depth`
- `Scenery.buildingCount`
- `Puff.hot`
- `propeller`/`flame` neben den Arrays `propellers`/`flames`
- Touch-„Tempo“-Beschriftung
- `HeliPhysics.stalled` als Feld
- `PERSON.cameraDistance/maxSpeed`

`litAt()` und das `floods`-Array werden **nicht** gelöscht, sondern für 3.1 benutzt.

### Was sauber ist und bleibt

`input.ts`, `weather.ts`, `places.ts`, `mapfeatures.ts`, `humanoid.ts`, `vehicles/index.ts`, die Hubschrauber-Physik, das Gelände-LOD und das Freigeben der Kacheln.


---

## 6. Umsetzungsreihenfolge

Jeder Schritt ist ein eigener PR, spielbar und getestet, bevor der nächste beginnt. Aufräumarbeiten kommen in den Schritt, in dem der Code ohnehin angefasst wird.

| # | Schritt | Inhalt | Größe |
|---|---|---|---|
| 0a | **Fehler beheben** | 5.1 (B1–B16) | klein |
| 0b | **Aufräumen Fundament** | 5.2 `main.ts` aufteilen + `GameMode`, 5.4 Helfer, 5.5 CSS, 5.9 tote Teile. Keine Verhaltensänderung. | groß |
| 0c | **Leistung** | 5.6 | mittel |
| 1 | **Sichtbarkeit** | M1–M3, M8, M13 + 3.1 Licht-Regel + Flutlicht + Licht-Auge, 3.4 Geräuschring + Randpfeile + „!?“, Alarm klingt ab, Flutlichter so stellen, dass dunkle Wege bleiben | mittel |
| 2 | **Verstecke & Steine** | 3.2, 3.3, Lageplan-Ergänzungen + M10 (Lageplan-Zwischenspeicher) | mittel |
| 3 | **Start & Verfolgung** | 3.7, 3.8 inkl. Radar | groß |
| 4 | **Wertung & Stufen** | 3.9, 3.10, 3.15 Briefing, 5.8 Speicherstand v2 | mittel |
| 5 | **Ausbau 1** | 3.6 Startkarte, 3.5 Stromkasten, 3.14 Varianten + Saat (M12) | mittel |
| 6 | **Ausbau 2** | 3.12 Wind/Landezonen, 3.11 Hund, 3.13 Lastwagen | groß |

Nach Schritt 4 ist die Mission „fertig gut“. Die Schritte 5 und 6 sind Bonus. 5.7 (Physik vereinheitlichen) kann jederzeit nach Schritt 4 dazwischen.

---

## 7. Abnahme und Tests

### 7.1 Automatisch (im Browser über `game.advance()`, als Skript in `tools/`)

1. **Licht:**
   - Spieler im Flutlichtkreis, eine Wache 30 m entfernt mit freier Sicht → Verdacht steigt.
   - Spieler im dunklen Bereich daneben → Verdacht steigt nicht.
2. **Versteck:**
   - Geduckt im Gebüsch, Taschenlampe trifft → kein Verdacht.
   - Gesehen beim Hineingehen → Wache kommt und findet den Spieler.
3. **Stein:** Wurf 10 m neben die Wache → Zustand `search`, die Lampe zeigt dorthin, danach `return`. Ein dritter Wurf innerhalb von 30 s → Verdacht +0,3.
4. **Alarm klingt ab:** Nach Alarm 60 s nicht gesehen → `alarm = false`, Wachen kehren zurück.
5. **Verfolger:**
   - Flug in 80 m über Grund durch ein Tal → Erfassung bleibt < 50 %.
   - Flug in 800 m geradeaus → abgefangen nach etwa 8 s.
6. **Wertung:** Ein simulierter Lauf ohne Alarm → 2 Sterne + Zeitstern je nach Zeit. Das Speichern behält den besten Wert.

### 7.2 Machbarkeit jeder Variante (Skript)

Für jede Kombination aus Loch × MiG-Platz × Kartenort einen Weg suchen, der nur dunkle Felder und Verstecke nutzt (A* auf einem 4-m-Raster in u/v, Kosten = Helligkeit). Bedingung: Es gibt einen Weg, bei dem höchstens 15 m im Halbdunkel liegen. So ist jede Runde schaffbar, ohne dass man Glück braucht.

### 7.3 Von Hand (Handy und Desktop)

- 3 vollständige Durchgänge je Schwierigkeit am Handy (hoch- und quer) und am Desktop.
- Erstspieler-Test: Jemand, der die Mission nicht kennt, soll nach dem Erwischtwerden sagen können, warum.
- Bildrate am Handy: mindestens 50 fps auf der Basis bei Nacht. Neue Lichter sind keine echten Lichtquellen, sondern Texturen wie bisher.

---

## 8. Offene Fragen an dich

1. Sollen die **Zielzeiten** für den Zeitstern fest sein, oder erst nach ein paar eigenen Testläufen festgelegt werden? (Vorschlag: nach Tests.)
2. **Profi ohne Streifenwege auf dem Lageplan:** okay, oder zu hart?
3. **Bestenliste:** für alle Läufe oder nur Läufe mit ⭐ Phantom?
