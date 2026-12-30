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

A scene can also follow a disease from house to house:

```json
"x-scene": {
  "time": { "start": "1854-08-19", "end": "1855-05-31" },
  "clock": { "minutes": 0, "name": { "en": "in London" } },
  "ground": "ground.geojson",
  "closer": 3,
  "outbreak": {
    "houses": "houses.json",
    "streets": "streets.json",
    "wells": [{ "id": "broad-street", "name": { "en": "Broad Street pump" }, "at": [-0.136672, 51.513312],
                "suspect": true, "closed": { "t": "1854-09-08", "sources": [] } }],
    "clues": [{ "id": "brewery", "name": { "en": "The brewery" }, "at": [-0.135542, 51.513433],
                "short": { "en": "over 70 workers, none died" }, "text": { "en": "…" }, "sources": [] }],
    "section": { "unit": "ft", "parts": [], "measures": [], "leak": [], "sources": [] }
  }
}
```

- `houses.json` has a line for every house in which somebody died: `at` is the middle of its front, `facing` where the
  front looks, `dead` how many. `seized` names the day only where a source tells it about this very house.
- `streets.json` says for each street how many fell ill on which day. The compiler spreads those days over the houses of
  the street, always in the same way. Nobody knows more than that, and the legend says so.
- Streets in the `ground` have a `name` and a `width` in metres. Along them the compiler looks for the nearest well.
- `section` is a cut through the ground in the unit of its source, counted from the middle of the well.
- `clock` is for places that did not live by Central European Time, `closer` lets the camera of a story come nearer.

To correct the outbreak, correct one house or one day of a street. See
`cholera-1854/events/broad-street-cholera-outbreak.json` and [ADR 19](adr/0019-an-outbreak-house-by-house.md).

Or it follows a fire through a city:

```json
"x-scene": {
  "time": { "start": "1666-09-01", "end": "1667-03-31", "calendar": "julian" },
  "clock": { "minutes": 0, "name": { "en": "local time" } },
  "ground": "ground.geojson",
  "fire": {
    "buildings": "buildings.json",
    "houses": { "burnt": 13200, "sources": [] },
    "wind": [{ "t": "1666-09-02", "from": 67, "strength": 0.9, "sources": [] }],
    "places": [{ "id": "pudding-lane", "name": { "en": "Bakery in Pudding Lane" }, "at": [-0.085811, 51.510015],
                 "t": "1666-09-02T01:00Z", "what": "begins", "confidence": "approximate", "sources": [] },
               { "id": "fleet", "name": { "en": "River Fleet" }, "at": [-0.104, 51.5138],
                 "t": "1666-09-04T14:00Z", "what": "reached", "sources": [] }]
  }
}
```

- `places` is what the sources say: where the fire `begins`, which places it `reached` and where it was `stopped`. The
  compiler calculates the hours of the ground between them. `seen` is what somebody saw from there, and does not count.
- A place with only a day counts as noon. With `short` and `text` it gets a name and a story, without them a small ring.
- Blocks in the `ground` with `burnt` get as many houses as were counted, the others one row along the street.
- `buildings.json` lists churches and other large buildings, where they stood and whether they burned.
- If `time` names a calendar, every date of the scene is written in it, and visitors read it in it.

To correct the fire, correct one hour. See `great-fire-1666/events/great-fire-of-london.json` and
[ADR 20](adr/0020-a-fire-between-known-hours.md).

Or it buries a town:

```json
"x-scene": {
  "time": { "start": "0079-08-24", "end": "0079-08-28" },
  "clock": { "minutes": 58, "name": { "en": "local time" } },
  "ground": "ground.geojson",
  "eruption": {
    "mountain": { "name": { "en": "Vesuvius" }, "at": [14.426, 40.821] },
    "buildings": "buildings.json",
    "finds": "finds.json",
    "column": [{ "t": "0079-08-24T20:00+00:58", "km": 27, "sources": [] }],
    "layers": [{ "name": { "en": "White pumice" }, "what": "white", "depth": 1.35, "sources": [],
                 "time": { "start": "0079-08-24T13:00+00:58", "end": "0079-08-24T20:00+00:58" } }],
    "roofs": { "from": 0.4, "to": 0.6, "held": 0.25, "sources": [] },
    "currents": [{ "id": "deadly-cloud", "name": { "en": "The deadly cloud" }, "at": [14.4876, 40.7537],
                   "short": { "en": "" }, "text": { "en": "" },
                   "t": "0079-08-25T07:30+00:58", "minutes": 15, "sources": [] }],
    "reached": [{ "id": "herculaneum", "name": { "en": "Herculaneum" }, "at": [14.3479, 40.806],
                  "t": "0079-08-25T01:00+00:58", "sources": [] }]
  }
}
```

- `layers` lie on top of each other, from below to above. Each grows evenly during its time. From them follow how deep
  the town is buried and when each roof gives way.
- `currents` are hot clouds that came to the town. With `stopped` one came no farther than `at`. `reached` are places
  around the mountain. With `short` and `text` they stand in the list too.
- `finds.json` lists people who were found together: how many, where, and whether in the `pumice` or in the ash of a
  `current`. Each of them is a light. If a source gives a range, the lower number counts.
- In the `ground`, `unexcavated` is what nobody has dug up yet. It stays hatched.

To correct the day, correct one layer. See `pompeii-79/events/eruption-of-vesuvius.json` and
[ADR 21](adr/0021-a-town-buried-layer-by-layer.md).

### A voyage

The second experiment, `x-voyage`: a way that leads off the map. It lists where a ship was, according to its source, and
the compiler works out the rest:

```json
"x-voyage": {
  "zero": "1969-07-16T13:32Z",
  "phases": [{ "t": "102:33:05", "what": "descent", "follow": "eagle", "name": { "en": "Descent" } }],
  "crafts": [{ "id": "eagle", "name": { "en": "Eagle" }, "forms": [{ "t": "3:24:03", "form": "lander" }],
               "path": [{ "t": "102:44:54", "altitude": "75 ft", "range": "154 ft", "next": "thrust" }] }],
  "log": [{ "t": "102:38:22", "text": { "en": "Alarm 1202: the computer is overloaded." }, "sources": [] }],
  "walks": [{ "who": { "en": "Neil Armstrong" }, "confidence": "approximate", "path": [] }],
  "things": [{ "name": { "en": "Flag" }, "at": [-5.7, 7.0], "t": "110:09:43", "what": "flag" }]
}
```

- `t` counts hours, minutes and seconds since `zero`, as the crew did.
- Measures keep the unit of their source: `"75 ft"`, `"6.4 nmi"`, `"5564.9 ft/s"`, `"15 km"`.
- `next` says what follows a point: `"thrust"` for a burning engine, otherwise the ship falls freely.
- `log` is what one reads on board. `things` and `walks` are in metres east and north of the landing site.

To correct the flight, correct one point or one line of the log. Where Moon and Sun stood lies in `sky.json` and comes
from `npm run atlas -- import sky <dataset>`. See `moon-landing/events/apollo-11.json` and
[ADR 17](adr/0017-a-voyage-leaves-the-map.md).

### A sinking

The third experiment, `x-sinking`: the last hours of a ship, by the clock on board.

```json
"x-sinking": {
  "clock": { "zone": "-02:58", "name": { "en": "ship’s time" } },
  "from": "23:30",
  "ship": { "name": { "en": "Titanic" }, "form": "olympic", "length": "852.5 ft" },
  "attitude": [{ "t": "0:10", "trim": 1.8, "list": 6 }],
  "people": { "aboard": 2208, "saved": 712, "died": 1496, "sources": [] },
  "boats": [{ "id": "7", "side": "starboard", "seats": 65, "lowered": "0:40", "people": 28,
              "rescued": { "t": "6:00", "people": 34 }, "sources": [] }],
  "moves": [{ "t": "2:25", "to": "4", "people": 8, "sources": [] }],
  "log": [{ "t": "0:05", "text": { "en": "The captain has the boats made ready." }, "sources": [] }]
}
```

- `t` is the time on the clock of the ship. After midnight it simply starts again at `0:00`.
- `trim` says how many degrees the bow lies deeper than the stern, `list` how many the ship leans to starboard.
- `people` in a boat are those who sat in it when it left. `moves` are those who changed boats or, without `from`, were
  taken out of the water. The compiler adds them up, and the sum must be the number in `rescued`.

To correct the night, correct one boat or one minute. See `titanic/events/sinking-of-the-titanic.json` and
[ADR 18](adr/0018-a-sinking-by-the-ships-clock.md).

## Checks

`npm run data:validate` reports, with file and field:

- values that do not fit the schema, unknown kinds and components
- references to records or sources that do not exist
- curated records without a source
- journeys that go back in time or move faster than anyone could
- pockets that fall before they are encircled, and halts that end before they begin
- moments of a voyage that are not in order, and crafts that do not exist
- boats of a sinking that arrive with more or fewer people than got into them, and saved and dead who are not as many as
  were on board
- gates of a scene through which people walk before they open, and crowds that go back in time
