# Data format

A dataset is a folder in `data/datasets` with a `dataset.json` and the files it lists. The schemas in
`data/schema` are generated from `packages/format`, which is the only definition.

## A record

```json
{
  "$schema": "../../../schema/record.schema.json",
  "id": "ww2:battle-of-wizna",
  "kind": "event.battle",
  "title": { "de": "Schlacht bei Wizna", "en": "Battle of Wizna" },
  "time": { "start": "1939-09-07", "end": "1939-09-10" },
  "salience": 3,
  "sources": [{ "title": "…", "url": "https://…", "locator": "p. 85" }],
  "components": {
    "place": { "at": [22.38, 53.19] }
  }
}
```

| Field        | Meaning                                                                                 |
| ------------ | --------------------------------------------------------------------------------------- |
| `id`         | Never changes. Other records refer to it.                                               |
| `kind`       | A path from `data/ontology/kinds.json`. `event.battle.siege` is also an `event.battle`. |
| `time`       | A date, or `start` and `end`.                                                           |
| `salience`   | 5 changed the world and shows from far away, 1 matters locally.                         |
| `confidence` | `documented`, `approximate`, `disputed`, `legendary` or `derived`.                      |
| `links`      | Wikidata id and Wikipedia titles by language. With the id, the title is a second name.  |
| `sources`    | Where a reader can check it. Required for curated data.                                 |

## Dates

Dates follow EDTF, the extended form of ISO 8601.

| Written                         | Means                                                        |
| ------------------------------- | ------------------------------------------------------------ |
| `1939`, `1939-09`, `1939-09-01` | Year, month, day. The atlas never shows more than you wrote. |
| `1939-09-01T04:47+01:00`        | A minute, with the offset in force there.                    |
| `-0043-03-15`                   | 15 March 44 BCE. There is a year 0, so 44 BCE is `-0043`.    |
| `193X`, `19XX`                  | A decade, a century.                                         |
| `0820~`, `0820?`                | Approximate, uncertain.                                      |

Before 15 October 1582 dates are Julian, as in every history book. If a source gives an old-style date
after that, add `"calendar": "julian"` to `time`.

Positions are `[longitude, latitude]`.

## Components

| Component   | Says                                               |
| ----------- | -------------------------------------------------- |
| `place`     | Where it is, if it does not move                   |
| `track`     | Where someone was when: armies, ships, travellers  |
| `advance`   | Which places changed hands when; becomes a front   |
| `parties`   | Who took part, and in which role                   |
| `narrative` | What happened, in our own words                    |
| `metrics`   | Numbers as ranges: `low`, `best`, `high`           |
| `media`     | Files on Wikimedia Commons with credit and licence |
| `relations` | `part-of`, `caused-by`, `follows`, `about`         |
| `story`     | A guided tour through time and space               |
| `x-…`       | Your experiment                                    |

A story that `follows` another one is offered when that one ends.

### A front

```json
"advance": {
  "actor": "state:german-reich",
  "against": ["state:poland"],
  "theatre": { "dataset": "borders-europe-1936", "entities": ["poland"], "at": "1939-09-01" },
  "origin": [{ "t": "1939-09-01T04:45+01:00", "line": [[18.6, 54.7], [17.9, 54.8]] }],
  "anchors": [{ "place": "Kraków", "at": [19.94, 50.06], "t": "1939-09-06", "sources": [] }],
  "pockets": [{ "place": "Warszawa", "at": [21.01, 52.23], "radiusKm": 14,
                "encircled": "1939-09-14", "fell": "1939-09-28" }],
  "halts": [{ "from": "1940-05-21", "until": "1940-06-05", "line": [[1.6, 50.2], [2.3, 49.9]] }],
  "limit": [[22.1, 54.3], [22.5, 53.1]]
}
```

To correct a front, correct the date of one place. `halts` are lines on which the front stood still, in
this example the Somme in 1940. A town on such a line belongs to one bank, and its own date decides to
which. A town that falls with the pocket around it does not hold back the front, which passed it days
before. `limit` is a line the advance never crossed. A `theatre` may cover several
countries; a `bbox` leaves out their overseas territories.

A counterattack is a second record with the same `theatre`. If the `actor` is the state whose country it is, or
fights the one who invaded it first, the front wins back only what was lost before, and each of the `entities` gets
its own colour back. See `ww2-1940/operations/recapture-of-the-narvik-area.json` and
[ADR 11](adr/0011-land-that-is-won-back.md) and [ADR 12](adr/0012-allies-who-win-a-country-back.md).

At most four fronts share a theatre. A longer war goes on in a new group with another `bbox`, and that group begins
with a front whose `anchors` all fell before its `time` starts: it holds everything up to its `limit` from the first
moment on. From then on its `actor` counts as the one who invaded. See
`ww2-east-1943/operations/german-front-in-february-1943.json` and [ADR 15](adr/0015-a-campaign-on-a-standing-front.md).

### A story

Each step has a `time` that plays while it is on screen, a `view`, the `layers` to show, a `heading`
and a `text`. `focus` highlights a record. See `ww2-1939/stories/how-the-war-began.json`.

Stories are read aloud. Write dates and numbers as usual, `packages/speech` turns them into words. How a name is
said stands in `data/voice/voices.json`, in the phonetic alphabet:

```json
"names": { "Compiègne": "kɔmpjˈɛnjə", "Vichy": "vɪʃˈiː" }
```

### A scene

An experiment, so it is called `x-scene` and can still change. It shows a place from close by, for moments that were
decided in streets:

```json
"x-scene": {
  "time": { "start": "1989-04-25", "end": "1990-11-30" },
  "ground": "ground.geojson",
  "landmarks": [{ "name": { "en": "Reichstag" }, "at": [13.3761, 52.5186] }],
  "crowds": [{ "at": [13.3985, 52.5547], "along": [13.4128, 52.5538], "until": "1989-11-09T23:35+01:00",
               "counts": [{ "t": "1989-11-09T21:30+01:00", "people": 750, "sources": [] }] }],
  "gates": [{ "name": { "en": "Bornholmer Straße" }, "at": [13.3975, 52.5547],
              "way": [[13.4063, 52.5542], [13.3973, 52.5547], [13.3879, 52.5556]],
              "checked": { "t": "1989-11-09T21:20+01:00", "sources": [] },
              "opened": { "t": "1989-11-09T23:30+01:00", "confidence": "approximate", "sources": [] },
              "passed": [{ "time": { "start": "1989-11-09T23:30+01:00", "end": "1989-11-10T00:15+01:00" },
                           "people": 20000, "sources": [] }] }]
}
```

To correct the night, correct one minute or one number. A light on the map stands for ten people, but only where
`counts` or `passed` name a number. `checked` is when a few were let through, `opened` when everybody could go. The
`ground` is a file next to `dataset.json` with water, streets and walls, each with the days between which it was
there. `import.json` there says from which open map it comes, and `npm run atlas -- import ground <dataset>` fetches
it. See `berlin-wall/events/fall-of-the-berlin-wall.json` and
[ADR 16](adr/0016-scenes-seen-from-close-by.md).

## Checks

`npm run data:validate` reports, with file and field:

- values that do not fit the schema, unknown kinds and components
- references to records or sources that do not exist
- curated records without a source
- journeys that go back in time or move faster than anyone could
- pockets that fall before they are encircled, and halts that end before they begin
- gates of a scene through which people walk before they open, and crowds that go back in time
