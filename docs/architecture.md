# Architecture

## The idea

The product is the data, the app is one reader of it. So the data has to stay readable, correctable
and free of assumptions about how it is shown. Everything else follows from that.

```
data/             records, borders, weather        ◄┄ imports from Wikidata,
  │                                                   OpenHistoricalMap, …
  ▼
compiler          validates, derives, packs
  │
  ▼
build/atlas       atlas.db and packed files
  │
  ▼
store             answers questions
  │
  ├──► site       pages to read
  │
  └──► api        HTTP, serves the pages too       ◄┄ Wikipedia, Commons and
        │                                             terrain tiles, cached
        ▼
       web/engine   WebGL layers
        │
        ▼
       web/ui       React
```

| Part                  | Knows                                              | Does not know            |
| --------------------- | -------------------------------------------------- | ------------------------ |
| `packages/chronology` | Calendars, precision, BCE                          | Anything about the atlas |
| `packages/format`     | The shape of data and of what goes over the wire   | Files, databases, HTTP   |
| `packages/speech`     | How written text is said: sentences, numbers       | Voices, browsers, sound  |
| `packages/compiler`   | How to check, derive and pack data                 | Who reads the result     |
| `packages/store`      | How to answer "what happened here, then"           | HTTP                     |
| `apps/site`           | Pages, titles, what search engines and models read | WebGL, SQL               |
| `apps/api`            | HTTP, caching, upstream services                   | SQL                      |
| `apps/web/src/engine` | Time, camera, WebGL                                | React                    |
| `apps/web/src/ui`     | Text, controls, layout                             | WebGL                    |

Dependencies only point upwards in this table.

## Data: records and components

A record is an identity: id, kind, title, time. What is known about it is said in **components** such as
`place`, `track`, `advance`, `narrative` or `metrics`. An event with a place and a front is one record
with two components, not a subclass of something.

This is what makes the format grow. A new dimension is a new component. Old records stay valid,
old readers skip what they do not know, and experiments can start under an `x-` name without
asking anyone.

Every claim can carry a `confidence`, its own `sources` and a `note`. Data says what happened and
never how it looks. `data/presentation` maps kinds to colours, icons and effects.

## Compile step

`npm run data:build` turns `data/` into a folder that is never edited and can be thrown away:

- **atlas.db**: SQLite with an R\*Tree over space and time and a full-text index.
- **assets**: binary packs with a hash in their name, compressed once, cached forever.

Three things are derived rather than stored:

- **Borders.** All states of all times share one topology. A line between two states is stored once,
  however many centuries it lasts. 5,400 years of borders fit into 1.3 MB, so the browser holds all
  of them and never waits when time moves. See [ADR 3](adr/0003-one-topology-for-all-of-time.md).
- **Fronts.** Nobody draws front lines. The data lists which place changed hands when, and the
  compiler interpolates a surface of arrival times. The front is the line where arrival equals now.
  See [ADR 2](adr/0002-fronts-from-dated-places.md). A war of many years is told in chapters, each beginning on a
  front that stands, see [ADR 15](adr/0015-a-campaign-on-a-standing-front.md).
- **Precedence.** Where a precise dataset covers a state for a while, the coarser one steps back.
  Datasets declare this with `priority`.

## Runtime

The API is read-only. It answers four questions (manifest, window, record, search) and serves
assets. It also fetches terrain, pictures and article summaries from other services and caches them,
so a visitor's browser never contacts a third party. In production the same process serves everything,
see [Hosting](hosting.md). Files that everybody asks for stay in memory, up to 64 MB, so a rush of visitors
is no work for the disk.

This one process does one thing at a time. A story with seventy maps or the sitemap with its thousands of
pages would hold up everybody else, so such works are done in parts, and other requests come in between:
`othersFirst` in [`apps/site/src/turns.ts`](../apps/site/src/turns.ts). Anything that takes longer than a few
hundredths of a second on a page belongs there too.

| Address                               | Answers     | What                                                     |
| ------------------------------------- | ----------- | -------------------------------------------------------- |
| `/`, `/de/…`, `/en/…`                 | `apps/site` | Start page, stories, events, years, topics, data, guides |
| `/robots.txt`, `/sitemap.xml`         | `apps/site` | For search engines                                       |
| `/llms.txt`, `/llms-full.txt`, `….md` | `apps/site` | The same pages as plain text, for models and agents      |
| `/mcp`                                | `apps/site` | The same knowledge as tools for assistants               |
| `/atlas`                              | `apps/web`  | The globe. The part behind `#` is a moment, see below    |
| `/v1/…`, `/openapi.json`              | `apps/api`  | Data, open to everyone                                   |

The site writes its pages from the same records as the globe when someone asks for them, without React and
without a script in the browser. Only the start page loads the engine, once everything else is there. Its
pictures for messengers and networks are taken from the atlas with `npm run pictures`. See
[ADR 10](adr/0010-pages-from-the-same-records.md).

The address of the atlas describes what is on screen: `t` is the time, `s` the days on the timeline, `at`
latitude, longitude and zoom, `r` the open record, `story` a story to play, `lang` the language. On board
of a voyage `fly` says how long after the start, as in `r=milestone:apollo-11&fly=102:45:40`. A sinking counts from the
minute in `from`.

The engine keeps one clock. Every frame it asks each layer to `update`, and layers that changed are
drawn. A layer reads components and draws them; it does not know other layers or the interface. The
interface subscribes to small observable values (`clock`, `selection`, `layers`) and sends commands
(`visit`, `fly`, `select`).

Next to the clock there is a window: the stretch of time that the timeline shows (`engine/window.ts`). The
pace, the names on the timeline and the precision of the date follow from its length. When someone changes it
by hand, the needle comes along, so the map always shows a time that is on the timeline. The strip below holds
all of history. The frame on it is a lens (`ui/navigator.ts`), because true to scale a year would be a fifth
of a pixel wide.

MapLibre provides the camera, the globe and the base map. All history is drawn by our own WebGL2
layers inside its render loop:

| Layer         | Reads            | Draws                                               |
| ------------- | ---------------- | --------------------------------------------------- |
| `territories` | territories pack | States in one pass, borders and dots for islands    |
| `fronts`      | `advance`        | The front, its glow, earlier positions              |
| `movements`   | `track`          | Growing ribbons with an arrow head                  |
| `marks`       | `place`          | Events as pulses, impacts, clashes                  |
| `scene`       | `x-scene`        | A place from close by: walls, gates, people, houses |
| `weather`     | weather pack     | Clouds, rain and wind                               |
| `atmosphere`  | nothing          | The rim of the globe and the stars                  |

Close to a scene the rules change a little: the camera may come nearer, the timeline can show six hours, streets and
water appear, and the ground darkens when the sun is down there (`engine/sun.ts`). Every light follows from the time
alone (`engine/crowd.ts`), so a scene also runs backwards. See [ADR 16](adr/0016-scenes-seen-from-close-by.md).

A scene can hold an outbreak (`engine/outbreak`): a quarter of a city with its houses, and a light for everybody who
died. `model.ts` turns the file into shapes in metres around one well, `painter.ts` draws them inside the map. On which
day whom it hit, and which well was nearest on foot, is worked out by the compiler (`packages/compiler/src/outbreak`).
See [ADR 19](adr/0019-an-outbreak-house-by-house.md).

Or it holds a fire (`engine/fire`). The compiler works out when each piece of ground burned and lays out the houses
(`packages/compiler/src/fire`). `model.ts` turns that into shapes, `heat.ts` adds up the light of all houses that burn
at a moment, and `painter.ts` draws houses, flames, smoke and embers from it. If the scene has a calendar of its own, the
interface shows it (`Local` in `ui/time.ts`). See [ADR 20](adr/0020-a-fire-between-known-hours.md).

Or it holds an eruption (`engine/eruption`). The compiler divides the blocks into houses and works out when each roof
gave way (`packages/compiler/src/eruption`). `hours.ts` says how deep the town lies buried at a minute, `painter.ts`
draws the town from that, and `bay.ts` the mountain with its cloud, as long as the town is too small to be seen. What
the painters of a fire and of an eruption share is in `engine/near.ts`. See
[ADR 21](adr/0021-a-town-buried-layer-by-layer.md).

A voyage leaves the map (`engine/voyage`). It has a canvas and a camera of its own, counts in kilometres and is loaded
with the first record that has `x-voyage`. `director.ts` decides from the time alone where the camera is, `globes.ts`
draws Earth and Moon, `forms.ts` holds the models of the ships. What lies between the stated points is worked out by
the compiler (`packages/compiler/src/voyage`). See [ADR 17](adr/0017-a-voyage-leaves-the-map.md).

A sinking (`engine/sea`, `x-sinking`) has the same kind of stage. Both follow the contract in `engine/passage.ts`, so the
atlas does not know which of the two is on. `motion.ts` says how the ship lies at a time, `fleet.ts` where the boats and
the people are, `water.ts` and `heaven.ts` draw the sea and the sky. The date and the timeline show the clock of the
ship. See [ADR 18](adr/0018-a-sinking-by-the-ships-clock.md).

## How to extend it

**A new dimension, for example how a city grew**

1. Add a component to `packages/format/src/components`, with descriptions.
2. Add records that use it.
3. Write a layer in `apps/web/src/engine/layers` and list it in `atlas.ts`.

The store, the API and the search need no change, because they pass components through.

**A new kind of event**: one entry in `data/ontology/kinds.json` and one in
`data/presentation/presentation.json`.

**A new source of borders**: a dataset with GeoJSON in the `atlas` form, or an adapter in the compiler. A state can
consist of parts with names of their own, see [ADR 13](adr/0013-states-made-of-parts.md). The land of a people lies
across the states, see [ADR 14](adr/0014-land-of-peoples-across-states.md). Where nobody drew it, a chain of rivers, mountains
and towns will do, as old authors describe it, see [ADR 23](adr/0023-lands-as-the-ancients-describe-them.md). For islands it is enough to say which ones
belong together and who held them from which day on. If two shared one island, `within` draws the line, see [ADR 22](adr/0022-islands-are-groups-with-days.md).

**Another database**: implement `AtlasStore` (seven methods).

**Another client**, such as a museum screen or a school book: read the same API or `build/atlas`.

## Limits known today

- Borders before about 1800 are rough by nature, and `borders-world` simplifies them further.
- `borders-world` knows only years, so a change shows on 1 January. Where that would tell something wrong,
  `years.json` next to it names the day, for the whole world at once or for single states. `renamed.json`
  names the day on which a state became another one within the same borders, or gives an earlier time the name
  it had then (`until`), or puts right a name in one place only (`bbox`),
  or takes away land that the state did not hold yet (`to: null`). Such a rule without a `name` empties the place
  for every state, where another dataset knows better or nobody held it. `handovers.json` names the day on
  which one country passed from one state to another, such as Jamaica on 6 August 1962. If the source draws the
  old owner as one large area, the country is cut out of it along its own border. So far this covers the
  Americas and Asia since 1945, Africa, Europe since 476, the Greek leagues and their wars, and single days in
  Asia before 1945. Some
  gaps and mistakes in the source are still open, such as Western Sahara since 1976 or Nagorno-Karabakh, which
  it does not change after 2020.
- The islands of the oceans change as groups, on the day of the first one. Before a people, a kingdom or a power is
  documented there they have no colour, although people lived on many of them. A few atolls are missing in the
  coastline, such as Vostok and Rimatara.
- The lands of the peoples of Europe before Rome are drawn after texts. The rivers are those of today, a line between two
  towns is only as good as the list that names them, and many of the authors wrote long after the time shown. Britain, Germania
  and the North are still empty.
- `world-events` leans towards what Wikipedia editors in Europe and North America find notable.
- The scene in Berlin shows the streets and the water of today. The one in Soho shows those of an old map, but how
  high the houses were is assumed. In London in 1666 even the place of each house is, and the way of the fire between
  about forty places is calculated. In Pompeii all hours are calculated from the layers of pumice and ash, and
  researchers do not agree on them.
- Front lines are interpolated. Between two documented places they are an estimate.
- Everything is loaded for one planet at once. Very dense curated data for many regions will need
  packs per region; the asset list in the manifest is made for that.
