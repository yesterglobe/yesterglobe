---

title: Mitentwickeln: Aufbau, Einrichtung und Tests
description: Yesterglobe auf dem eigenen Rechner starten, den Aufbau verstehen und den ersten Pull Request stellen. TypeScript, WebGL, MapLibre, SQLite und Node 24.
group: contribute
order: 5
---

# Mitentwickeln

Du brauchst [Node.js](https://nodejs.org) 24 und Git. Eine Datenbank oder Schlüssel für andere Dienste brauchst du nicht.

## In fünf Minuten zum eigenen Atlas

```sh
git clone https://github.com/yesterglobe/yesterglobe.git
cd yesterglobe
npm install
npm run data:build
npm run dev
```

Danach läuft alles auf `http://localhost:5180`: die Startseite unter `/`, der Globus unter `/atlas`. Der erste Aufbau lädt Kartendaten herunter und dauert etwas länger.

Hast du Daten geändert, starte `npm run data:build` noch einmal. Der laufende Atlas übernimmt sie von selbst.

## Wie alles zusammenhängt

```
data/            die Geschichte: JSON, von Menschen geschrieben
  ↓  packages/compiler   prüft, berechnet, packt
build/atlas      eine SQLite-Datenbank und fertige Dateien
  ↓  packages/store      beantwortet Fragen: was geschah wann und wo?
apps/api         liefert Daten aus, nur lesend
apps/site        Seiten zum Lesen, auch diese hier
apps/web         der Globus: engine zeichnet mit WebGL, ui ist React
```

Die Daten sind das eigentliche Werk. Der Globus ist nur ein Leser davon. Warum das so ist, erklären die [Architektur](../../architecture.md) und die [Entscheidungen](../../adr/0001-records-made-of-components.md) (beide englisch).

| Ich möchte …                         | Dann schau hier                                                |
| ------------------------------------ | -------------------------------------------------------------- |
| etwas auf dem Globus zeichnen        | `apps/web/src/engine/layers`                                   |
| die Bedienung ändern                 | `apps/web/src/ui`, Texte in `i18n.ts`                          |
| eine Seite zum Lesen verbessern      | `apps/site/src/pages`                                          |
| eine Anleitung verbessern            | `docs/guide`, in beiden Sprachen                               |
| eine neue Art von Angabe einführen   | `packages/format/src/components`, danach `npm run data:schema` |
| eine neue Art von Ereignis einführen | `data/ontology/kinds.json` und `data/presentation`             |

## Prüfen

```sh
npm run check                       # Stil, Typen, Tests und Daten
npm run format                      # bringt die Formatierung in Ordnung
npm run build && npm run test:e2e   # Tests im Browser, dauert einige Minuten
```

`npm run check` muss durchlaufen, bevor du einen Pull Request stellst. Für die Tests im Browser holst du dir einmal `npx playwright install chromium`.

## Ein paar Regeln

- **Der Browser spricht nur mit unserem Server.** Keine fremden Schriften, Skripte oder Zähler.
- **Wenige Abhängigkeiten.** Ein paar eigene Zeilen sind besser als ein Paket. Frag, bevor du eines hinzufügst.
- **Beide Sprachen.** Jeder Text der Oberfläche steht auf Deutsch und Englisch da. Fehlt einer, meldet das der Compiler.
- **Jahre vor unserer Zeit sind negativ.** Teste Code für Daten auch damit.
- **Ein behobener Fehler bekommt einen Test**, der vorher rot war.

Die vollständigen Regeln stehen in [CLAUDE.md](../../../CLAUDE.md). Sie gelten für Menschen und für KI-Werkzeuge gleichermaßen.

## Dein erster Pull Request

1. Such dir etwas Kleines aus, zum Beispiel ein [good first issue](https://github.com/yesterglobe/yesterglobe/labels/good%20first%20issue).
2. Arbeite in einem eigenen Zweig oder einer Kopie. `main` ist geschützt.
3. Beschreibe im ersten Satz, was sich für Leser oder Nutzer ändert.
4. Ein Thema pro Pull Request. Das lässt sich schneller prüfen.

Größere Umbauten besprechen wir besser vorher in den [Diskussionen](https://github.com/yesterglobe/yesterglobe/discussions). Änderungen am Datenformat bleiben mindestens sieben Tage offen, weil die Daten von allen darauf beruhen.
