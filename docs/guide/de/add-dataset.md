---

title: Ein Thema, Grenzen oder Fronten zum Atlas beitragen
description: So kommen ganze Datensätze in den Geschichtsatlas: neue Themen, historische Grenzen als GeoJSON, Frontverläufe und Wetter. Mit Regeln zu Lizenzen und Herkunft.
group: contribute
order: 4
---

# Ein Thema oder eine Karte beitragen

Ein Datensatz ist ein Ordner mit einem Thema, einer Lizenz und einer Beschreibung. Der Atlas findet ihn von selbst.

## Ein neues Thema

1. Lege einen Ordner in `data/datasets` an, zum Beispiel `inca`.
2. Schreib eine `dataset.json` hinein. Sie nennt Titel, Zeitraum, Lizenz und wer dahintersteht.
3. Lege die Ereignisse in den Ordner `events`, eine Datei für jedes.
4. Trage das Thema in die Tabellen in `README.md` und `data/LICENSE.md` ein.

```json
{
  "$schema": "../../schema/dataset.schema.json",
  "id": "inca",
  "title": { "de": "Das Inkareich", "en": "The Inca Empire" },
  "description": { "de": "Worum es geht.", "en": "What it is about." },
  "license": "CC-BY-4.0",
  "attribution": "Yesterglobe contributors",
  "origin": "curated",
  "scope": { "time": { "start": "1438", "end": "1533" } },
  "contents": [{ "type": "records", "path": "events" }]
}
```

Fang klein an. Zehn gut belegte Ereignisse sind mehr wert als hundert halbe. Jedes Thema bekommt automatisch eine eigene Seite, eine Karte zu jedem Ereignis und Dateien zum Herunterladen.

## Historische Grenzen

Grenzen kommen als GeoJSON. Jede Fläche nennt den Staat und von wann bis wann sie galt:

```json
{
  "entity": "poland",
  "name": { "de": "Polen", "en": "Poland" },
  "from": "1939-01-01",
  "to": "1939-10-06"
}
```

- `to` ist der erste Tag, an dem die Grenze nicht mehr galt.
- Deckt dein Datensatz ein Gebiet genauer ab als der weltweite, setze `priority` höher. Dann tritt der gröbere dort zurück.

## Fronten

Eine Front beschreibst du mit Orten und Tagen, nicht mit Linien. Je mehr Orte ein belegtes Datum haben, desto genauer wird sie. Den Aufbau erklärt das [Datenformat](../../data-format.md#a-front) (englisch).

## Welche Lizenzen gehen

| Lizenz             | Geht das?                                    |
| ------------------ | -------------------------------------------- |
| CC0, gemeinfrei    | Ja                                           |
| CC BY              | Ja, mit Nennung                              |
| CC BY-SA           | Frag zuerst, wir müssten sie getrennt halten |
| CC BY-NC, CC BY-ND | Nein, damit wären die Daten nicht mehr offen |
| Keine Angabe       | Nein. Ohne Lizenz ist alles vorbehalten      |

Sprich größere Vorhaben vorher in den [Diskussionen](https://github.com/yesterglobe/yesterglobe/discussions) an. Dann können wir klären, ob Form und Lizenz passen, bevor du viel Arbeit hineinsteckst.
