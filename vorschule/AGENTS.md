# Vorschul-Held — Architektur & Wissenschaftliche Grundlagen

## Pädagogischer Hintergrund (Deutsches Kindergarten- & Erhebungs-System)

Dieses Modul orientiert sich an standardisierten Entwicklungs- und Sprachstandserhebungen im deutschen Vorschulwesen (*Schuleingangsuntersuchung*, *Delfin 4*, *SETK 3-5*, *HASE*, *BaSiK*, *BISC*).

## Die 5 Entwicklungs-Spiele & Kognitive Mechanismen

1. **Der Regel-Wechsler (Dimensional Change Card Sort / DCCS nach Dr. Philip Zelazo)**:
   - **Kognitiver Mechanismus**: Kognitive Flexibilität & Set-Shifting (Hemmung überholter Regeln im präfrontalen Kortex).
   - **Stufe 1 (Eine Dimension)**: Sortieren nach Farbe (Rot links, Blau rechts).
   - **Stufe 2 (Der Regelwechsel)**: Sprachausgabe & Banner kündigen den Regelwechsel an: Sortieren nach Form (Drache links, Rakete rechts). 3–4-Jährige lernen, perseverative Fehler zu überwinden.
   - **Stufe 3 (Rahmen-Regel / Border Constraint)**: Schwarzer Rahmen = nach Farbe; Ohne Rahmen = nach Form.

2. **Verkehrte Welt (Day-Night Stroop nach Gerstadt, Hong & Diamond & Go/No-Go)**:
   - **Kognitiver Mechanismus**: Impulskontrolle & Reaktionshemmung (Inhibitory Control).
   - **Stufe 1 (Gegenteil)**: Sonne erscheint -> Drücke Nacht; Mond erscheint -> Drücke Tag.
   - **Stufe 2 (Impulsbremse / Dynamische Verzögerung)**: 1,4-Sekunden-Bedenkzeit vor Freischaltung.
   - **Stufe 3 (Stopp-Signal / Freeze)**: Roter Blitz -> 2,4 Sekunden Hände stillhalten und nichts berühren.

3. **Satz-Reise (Sprachstandserhebung & Verbales Arbeitsgedächtnis)**:
   - **Kognitiver Mechanismus**: Phonologische Schleife & Satzgedächtnis (Sätze nachsprechen).
   - **Progression**:
     - *Leicht (3 Wörter)*: "Der braune Hund."
     - *Mittel (5 Wörter)*: "Der braune Hund frisst Äpfel."
     - *Fortgeschritten (7-8 Wörter)*: "Der grüne Frosch hüpft über den Stein."
     - *Komplex (Satzgefüge)*: "Der große Bär sucht leckeren Honig im Wald."
   - Kind hört den gesprochenen Satz und rekonstruiert die Satzteile in korrekter syntaktischer Folge.

4. **Bilder-Geschichte (Sequenzierung & Handlungsplanung / NEPSY / BISC)**:
   - **Kognitiver Mechanismus**: Zeitliche Strukturierung & Kausalketten.
   - **Aufgaben**:
     - Alltagsroutinen (Zähneputzen, Apfel essen).
     - 3-Schritt-Logik mit Quatsch-Distraktor-Karte (z.B. Skateboard beim Schneemann-Bauen).

5. **Visueller Raketen-Timer (Zeit-Scaffolding & Übergangs-Regulation)**:
   - **Kognitiver Mechanismus**: Visuelle Veranschaulichung abstrakter Zeitspannen bei Exekutivfunktions-Herausforderungen (CADDAC-Leitlinien).
   - Sanftes Füllen der Rakete ohne stressiges Ticken mit Zwischenansagen ("Noch 1 Minute!", "Noch 30 Sekunden!").

## Technische Details

- **Sprachausgabe**: Reines Browser `window.speechSynthesis` mit `de-DE` Sprachtuning.
- **Audio-Effekte**: Reine Web Audio API Frequenz- und Hüllkurven-Synthese (funktioniert 100% offline).
- **Steuerung & Deep Links**: `?test=dccs|stroop|sentence|story|timer`.
