---

title: Fehler im Geschichtsatlas korrigieren: Anleitung
description: Ein Datum, ein Ort oder eine Grenze stimmt nicht? So meldest du den Fehler in zwei Minuten oder behebst ihn selbst, direkt im Browser und ohne etwas zu installieren.
group: contribute
order: 1
---

# Einen Fehler korrigieren

Ein falsches Datum, das richtig aussieht, ist der schlimmste Fehler, den ein Geschichtsatlas haben kann. Danke, dass du hinschaust.

## Melden, in zwei Minuten

1. Öffne das Ereignis im Atlas oder auf seiner Seite.
2. Wähle **Fehler melden**. Das Formular auf GitHub öffnet sich, und die Kennung des Ereignisses steht schon darin.
3. Schreib, was falsch ist und wie es richtig heißt. Eine Quelle hilft sehr, ist aber keine Pflicht.

Du brauchst dafür ein kostenloses Konto bei GitHub. Um den Rest kümmern wir uns.

## Selbst ändern, im Browser

1. Öffne die Seite des Ereignisses und wähle unten **Datei auf GitHub öffnen**.
2. Klick auf den Stift rechts über der Datei. GitHub legt dir dafür eine eigene Kopie an.
3. Ändere den Wert. Ergänze unter `sources` die Quelle, die ihn belegt.
4. Wähle **Commit changes** und danach **Propose changes**. So entsteht ein Pull Request, also ein Vorschlag.
5. Nach etwa einer Minute zeigt GitHub, ob die Datei gültig ist. Wenn nicht, nennt die Prüfung Datei und Feld.

### Was in der Datei steht

```json
"time": { "start": "1939-09-07", "end": "1939-09-10" },
"confidence": "disputed",
"components": {
  "place": { "at": [22.4897, 53.2125] }
}
```

- Ein Datum hat die Form Jahr, Monat, Tag. `1939-09` heißt: Der Tag ist nicht bekannt.
- Vor unserer Zeit gibt es ein Jahr 0. 44 v. Chr. schreibt man darum `-0043`.
- Beim Ort steht zuerst die Länge, dann die Breite. Auf den meisten Kartendiensten ist es umgekehrt.
- `confidence` sagt, wie sicher die Angabe ist.

Alle Felder erklärt das [Datenformat](../../data-format.md) (englisch).

## Eine Frontlinie korrigieren

Fronten zeichnet niemand von Hand. Der Atlas berechnet sie aus Orten und dem Tag, an dem sie den Besitzer wechselten. Du korrigierst also nur das Datum eines Ortes:

```json
{ "place": "Kraków", "at": [19.94, 50.06], "t": "1939-09-06" }
```

## Eine Grenze korrigieren

- **Europa von 1936 bis 1992** stammt aus [OpenHistoricalMap](https://www.openhistoricalmap.org). Am besten verbesserst du sie dort, dann haben alle etwas davon.
- **Südostasien und der Pazifik von 1937 bis 1952** pflegen wir selbst, in `data/datasets/borders-pacific-1937/borders.geojson`. Jede Grenze nennt dort ihren Tag und ihre Quelle.
- **Die Inseln des Pazifiks in allen anderen Zeiten** pflegen wir auch selbst. Welche Inseln zusammengehören und wer sie ab welchem Tag hielt, steht in `data/datasets/borders-pacific-islands/import.json`, jeder Tag mit seiner Quelle. Die Umrisse stammen von Natural Earth.
- **Die Inseln der Karibik, des Atlantiks und des Indischen Ozeans** pflegen wir genauso, in `data/datasets/borders-ocean-islands/import.json`. Kuba, Hispaniola, Island, Madagaskar und Sri Lanka gehören nicht dazu, sie kommen aus Cliopatria.
- **Libyen, Ägypten und Tunesien von 1936 bis 1943** pflegen wir ebenso, in `data/datasets/borders-africa-1936/borders.geojson`.
- **Die Bundesstaaten und Territorien der USA seit 1783** kommen aus OpenHistoricalMap. Einen falschen Umriss verbesserst du am besten dort. Falsche Tage ändern wir hier, in `data/datasets/borders-united-states/import.json`.
- **Das Land indigener Völker in den USA** stammt aus einem Verzeichnis von 1899, das die US-Forstbehörde als Karte veröffentlicht. Ein Volk heißt heute anders oder gehört nicht zu einem Gebiet? Das ändern wir hier, in `data/datasets/lands-united-states/import.json`.
- **Das Land der Gallier, Iberer, Samniten, Daker und ihrer Nachbarn** beschreiben wir selbst, Kante für Kante: dieser Fluss, jenes Gebirge, eine Linie zwischen zwei Städten. Jede Kante in `data/datasets/lands-early-europe/import.json` nennt die Stelle bei einem antiken oder heutigen Autor. Kennst du eine bessere, dann ändere diese Kante, und der Nachbar auf der anderen Seite folgt.
- **Alle anderen Zeiten** stammen aus [Cliopatria](https://github.com/Seshat-Global-History-Databank/cliopatria). Auch dort sind Hinweise willkommen.
- **Der Name eines Staates** ist falsch übersetzt? Das ändern wir hier, in `data/datasets/borders-world/names.json`.
- **Eine Grenze wechselt am falschen Tag?** Cliopatria kennt nur ganze Jahre. Ab welchem Tag das Bild eines Jahres gilt, steht in `data/datasets/borders-world/years.json`, mit Grund und Quelle.
- **Aus einem Staat wurde ein anderer, aber die Grenzen blieben gleich?** Dieser Tag steht daneben in `renamed.json`. So wird aus der Weimarer Republik am 30. Januar 1933 das Deutsche Reich. Hat die Quelle einen Namen schon zu früh, kommt mit `until` der Tag dazu, bis zu dem der ältere galt: Burkina Faso hieß bis zum 4. August 1984 Obervolta.
- **Ein einzelnes Land wechselt am falschen Tag seinen Staat?** Dieser Tag steht in `handovers.json`. So wird Jamaika am 6. August 1962 unabhängig, während die übrige Karte bleibt, wie sie ist.

## Ein übernommenes Ereignis korrigieren

Ereignisse aus Wikidata werden beim nächsten Import überschrieben. Trage die Korrektur darum in `data/datasets/world-events/corrections.json` ein, mit einer Begründung. Oder verbessere sie gleich in Wikidata.

## Wenn sich Quellen widersprechen

Dann entscheidet nicht, wer lauter ist. Die bessere Quelle gewinnt. Lässt sich das nicht klären, nennt der Atlas beide Seiten oder eine Spanne. Wie das geht, steht unter [Quellen und Unsicherheit](sources.md).
