---

title: Ein historisches Ereignis zum Atlas hinzufügen
description: Schritt für Schritt vom Einfall zum fertigen Eintrag: Quelle finden, Vorlage ausfüllen, Text schreiben, prüfen und einreichen. Mit einem vollständigen Beispiel.
group: contribute
order: 2
---

# Ein Ereignis hinzufügen

Ein Ereignis ist eine Datei. Wenn du eine ähnliche kopierst und änderst, bist du schon halb fertig.

## 1. Schau nach, ob es fehlt

Such im Atlas nach dem Ereignis. Gibt es dort nur einen übernommenen Eintrag aus Wikidata, darfst du ihn durch einen eigenen ersetzen. Trag dafür dieselbe Wikidata-Kennung ein, dann verschwindet der alte von selbst.

## 2. Finde eine Quelle

Du brauchst mindestens eine Quelle, die andere öffnen können. Gut sind Fachliteratur, Archive und Editionen von Quellen. Wikipedia ist ein Anfang, nicht das Ziel.

Übernimm nichts aus dem Gedächtnis und nichts, was eine KI ohne Beleg behauptet. Öffne die Quelle und such die Stelle.

## 3. Kopiere eine Vorlage

Die Themen liegen in `data/datasets`, zum Beispiel `rome/events` oder `ww2-1939/events`. Nimm eine Datei zu einem ähnlichen Ereignis. So sieht ein kurzer, vollständiger Eintrag aus:

```json
{
  "$schema": "../../../schema/record.schema.json",
  "id": "ww2:battle-of-wizna",
  "kind": "event.battle",
  "title": { "de": "Schlacht bei Wizna", "en": "Battle of Wizna" },
  "time": { "start": "1939-09-07", "end": "1939-09-10" },
  "salience": 2,
  "confidence": "disputed",
  "links": { "wikidata": "Q694500" },
  "sources": [
    {
      "title": "Wikipedia (de): Schlacht bei Wizna",
      "url": "https://de.wikipedia.org/wiki/Schlacht_bei_Wizna"
    }
  ],
  "components": {
    "place": { "at": [22.4897, 53.2125], "name": { "de": "Wizna", "en": "Wizna" } },
    "narrative": {
      "body": {
        "de": "Bei Wizna sicherte eine Bunkerlinie die Übergänge über Narew und Biebrza.",
        "en": "Near Wizna a line of bunkers guarded the crossings of the rivers Narew and Biebrza."
      }
    },
    "relations": [{ "type": "part-of", "to": "ww2:invasion-of-poland" }]
  }
}
```

## 4. Fülle sie aus

- **`id`** besteht aus dem Thema und einem kurzen englischen Namen. Die Datei heißt genauso, ohne den Teil vor dem Doppelpunkt. Eine Kennung ändert sich nie wieder.
- **`kind`** kommt aus der Liste in `data/ontology/kinds.json`, zum Beispiel `event.battle` oder `event.science.medicine`.
- **`time`** ist so genau, wie du es belegen kannst. `1450~` heißt „um 1450“.
- **`salience`** sagt, wie wichtig das Ereignis war. 5 hat die Welt verändert, 1 zählt vor Ort. Vergleiche mit ähnlichen Einträgen.
- **`links.wikidata`** ist die Nummer des Ereignisses bei Wikidata. Prüfe sie, denn eine falsche blendet etwas anderes aus.

Editoren wie Visual Studio Code kennen durch die Zeile `$schema` alle Felder und ergänzen sie.

## 5. Schreib den Text

- Eigene Worte, kurze Sätze, keine Fachbegriffe ohne Erklärung.
- Deutsch und Englisch sagen dasselbe. Wenn dir eine Sprache fehlt, sag es im Pull Request. Wir helfen.
- `summary` steht über dem Text und sagt in einem oder zwei Sätzen, was geschah. Der Text erzählt von dort weiter.
- Zwei Absätze genügen: wie es dazu kam, und was daraus folgte.
- Unter `significance` steht in einem Satz, warum es wichtig war.

## 6. Bilder

Bilder kommen von [Wikimedia Commons](https://commons.wikimedia.org) und brauchen eine Lizenz, die auch gewerbliche Nutzung erlaubt. Übernimm Urheber und Lizenz genau von dort. Ein Gemälde, das Jahrhunderte später entstand, wird in der Bildunterschrift als solches bezeichnet.

```json
"media": [
  {
    "type": "image",
    "commons": "Name der Datei.jpg",
    "caption": { "de": "Was zu sehen ist", "en": "What it shows" },
    "credit": "Urheber",
    "license": "CC BY-SA 4.0"
  }
]
```

## 7. Prüfen und einreichen

Im Browser geht es so: Öffne den Ordner auf GitHub, wähle **Add file**, dann **Create new file**, und reiche die Datei als Vorschlag ein.

Mit einer eigenen Kopie des Projekts prüfst du vorher selbst. Das dauert eine Sekunde:

```sh
npm run data:validate
```

Wie du das Projekt einrichtest, steht unter [Mitentwickeln](develop.md). Mit `npm run data:build` und `npm run dev` siehst du dein Ereignis auf dem Globus.
