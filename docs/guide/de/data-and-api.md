---

title: Historische Daten herunterladen und abfragen: API und Lizenzen
description: Staatsgrenzen jedes Jahres als GeoJSON, historische Ereignisse als JSON und CSV. Kostenlose API ohne Schlüssel, dazu ein MCP-Server für KI-Assistenten.
group: use
order: 10
---

# Daten und API

Alles im Atlas kannst du selbst abfragen: ohne Schlüssel, ohne Konto, kostenlos.

## Grenzen für jedes Datum

```sh
curl "https://yesterglobe.org/v1/borders?at=1648"
```

Die Antwort ist eine `FeatureCollection` in GeoJSON. Jeder Staat ist eine Fläche mit Namen, Wikidata-Kennung und dem Zeitraum, in dem genau diese Grenzen galten. Mit QGIS, Leaflet, MapLibre oder D3 kannst du sie sofort zeichnen.

`at` ist ein Datum: `1648`, `1939-09-01` oder `-0043` für 44 v. Chr. Ein ganzes Jahr steht für seine Mitte.

## Ereignisse

```sh
# Was geschah im September 1939? Das Wichtigste zuerst.
curl "https://yesterglobe.org/v1/records?during=1939-09&kind=event&limit=20"

# Nur in der Gegend von Polen, nur Bedeutendes
curl "https://yesterglobe.org/v1/records?during=1939&kind=event&bbox=14,49,24,55&salience=4"

# Suche nach Wörtern, deutsch oder englisch
curl "https://yesterglobe.org/v1/search?q=caesar"

# Ein Ereignis mit Text, Quellen und Zusammenhang
curl "https://yesterglobe.org/v1/records/ww2:battle-of-wizna"
```

`start` und `end` in den Antworten sind Tage seit dem 1. Januar 1970, auch für Zeiten lange davor. Das geschriebene Datum steht im einzelnen Ereignis unter `time`.

## Ganze Datensätze

```sh
curl "https://yesterglobe.org/v1/datasets"            # was es gibt
curl -O "https://yesterglobe.org/v1/datasets/rome.json"     # alles
curl -O "https://yesterglobe.org/v1/datasets/rome.geojson"  # Orte für Karten
curl -O "https://yesterglobe.org/v1/datasets/rome.csv"      # für Tabellen
```

Alle Datensätze mit Beschreibung und Lizenz stehen auf der [Seite über die Daten](/de/data).

## Beispiele

```js
const answer = await fetch('https://yesterglobe.org/v1/borders?at=0117');
const world = await answer.json();
console.log(world.features.map((state) => state.properties.name_de));
```

```python
import geopandas

world = geopandas.read_file("https://yesterglobe.org/v1/borders?at=1914")
world.plot(column="name_en")
```

## Für KI-Dienste und Agenten

Assistenten, die das [Model Context Protocol](https://modelcontextprotocol.io) sprechen, können den Atlas direkt befragen, statt zu raten. Die Adresse ist:

```
https://yesterglobe.org/mcp
```

Trag sie als eigenen Connector ein, in Claude zum Beispiel unter den Einstellungen für Connectors. Für Claude Code genügt eine Zeile:

```sh
claude mcp add --transport http yesterglobe https://yesterglobe.org/mcp
```

Danach stehen vier Werkzeuge bereit: suchen, ein Ereignis mit Quellen lesen, einen Zeitraum abfragen und die Welt in einem Jahr ansehen. Alle lesen nur, und du brauchst kein Konto.

Zum Lesen ohne Protokoll gibt es außerdem:

- [`/llms.txt`](/llms.txt) beschreibt die Seite in einer Übersicht, [`/llms-full.txt`](/llms-full.txt) enthält alle englischen Texte in einer Datei.
- Jede Seite gibt es auch als Markdown: Häng `.md` an die Adresse, zum Beispiel [`/de/years/1648.md`](/de/years/1648.md).
- [`/openapi.json`](/openapi.json) beschreibt die API so, dass Werkzeuge sie von selbst verstehen.

Bitte gib weiter, wie sicher eine Angabe ist und aus welcher Quelle sie stammt. Beides steht bei jedem Ereignis.

## Lizenz und Nennung

Texte und eigene Daten stehen unter [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.de). Du darfst sie für alles verwenden, auch gewerblich, wenn du die Quelle nennst:

> Yesterglobe (yesterglobe.org), CC BY 4.0

Die Grenzen stammen von anderen. Nenne für die ganze Welt „Cliopatria, Seshat Global History Databank, CC BY 4.0“ und für Europa von 1936 bis Februar 1943 „OpenHistoricalMap contributors“. Jede Antwort zu Grenzen sagt unter `sources`, was gilt. Bilder kommen von Wikimedia Commons und haben eigene Lizenzen.

## Fair bleiben

Der Atlas läuft auf einem kleinen Server. Für viele Abfragen lade bitte den ganzen Datensatz herunter oder [betreibe eine eigene Kopie](self-host.md). Einen festen Grenzwert gibt es nicht, und wir versprechen keine Verfügbarkeit.
