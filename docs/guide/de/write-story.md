---

title: Eine Geschichte für den Atlas schreiben
description: Geführte Geschichten verbinden Text, Karte und Stimme. So planst du die Abschnitte, bestimmst Zeit und Blickwinkel und lässt den Text vorlesen.
group: contribute
order: 3
---

# Eine Geschichte schreiben

Eine Geschichte führt durch Zeit und Raum. In jedem Abschnitt fliegt der Globus zu einem Ort, die Zeit läuft ein Stück weiter, und eine Stimme liest vor.

## Bevor du anfängst

Eine Geschichte ist nur so gut wie die Ereignisse, auf denen sie steht. Fehlen sie noch, [füge sie zuerst hinzu](add-event.md). Erzähl uns in den [Diskussionen](https://github.com/yesterglobe/yesterglobe/discussions) von deiner Idee, damit nicht zwei Leute dasselbe schreiben.

## Der Aufbau

Alle Abschnitte stehen in einer Datei im Ordner `stories` des Themas. Ein Abschnitt sieht so aus:

```json
{
  "time": { "start": "1939-09-01", "end": "1939-09-06" },
  "seconds": 12,
  "view": { "center": [19.5, 51.8], "zoom": 5.4, "pitch": 30 },
  "focus": "ww2:invasion-of-poland",
  "heading": { "de": "Der Angriff", "en": "The attack" },
  "text": { "de": "Am 1. September …", "en": "On 1 September …" }
}
```

| Feld      | Bedeutung                                                                     |
| --------- | ----------------------------------------------------------------------------- |
| `time`    | Dieser Zeitraum läuft ab, während der Abschnitt zu sehen ist.                 |
| `seconds` | So lange dauert das mindestens. Die Stimme bekommt mehr, wenn sie es braucht. |
| `view`    | Mitte, Nähe und Neigung der Karte.                                            |
| `focus`   | Ein Ereignis, das hervorgehoben wird.                                         |
| `layers`  | Was zu sehen ist, wenn es nicht alles sein soll.                              |

Den Blickwinkel findest du am leichtesten im Atlas selbst. Stell ihn dort ein und lies die Zahlen aus der Adresse ab: `at=51.80,19.50,5.40` bedeutet Breite, Länge und Nähe. In der Datei steht die Länge zuerst.

## Gut erzählen

- Fünf bis fünfzehn Abschnitte, jeder mit einem Gedanken.
- Schreib für das Ohr: kurze Sätze, wenige Zahlen, keine Klammern.
- Sag, was auf der Karte zu sehen ist, während du sprichst.
- Auch hier hat jede Tatsache eine Quelle.

## Die Stimme

Jeder Satz ist eine eigene Aufnahme. Ändert sich ein Satz, wird nur dieser neu gesprochen. Du musst nichts aufnehmen, das übernehmen wir. Möchtest du es selbst tun, erklärt [CONTRIBUTING.md](../../../CONTRIBUTING.md#record-a-story) die Einrichtung.

Klingt ein Name falsch, lässt sich seine Aussprache in `data/voice/voices.json` in Lautschrift festlegen.
