<img src="assets/logo.svg" width="96" alt="Yesterglobe logo">

# Yesterglobe

![The start page: a globe in 529 BCE](docs/images/start.jpg)

An open atlas of world history. A globe, a timeline and every moment in between: borders since
3400 BCE, wars and treaties, inventions, disasters, moving front lines and the weather of the day.

**[Open the atlas](https://yesterglobe.org/atlas)** ·
[What it is](https://yesterglobe.org/en/) · [Take part](https://yesterglobe.org/en/docs) ·
[Data and API](https://yesterglobe.org/en/docs/data-and-api) · [auf Deutsch](https://yesterglobe.org/de/)

The atlas is built from plain JSON files. Anyone can read them, correct them and add to them without
touching the code that draws them.

## Run it

Requires Node 24.

```sh
npm install
npm run data:build   # compiles data/ into build/atlas, downloads base data the first time
npm run dev          # http://localhost:5180
```

Or run the finished atlas without the code:

```sh
docker run --rm -p 4180:4180 ghcr.io/yesterglobe/yesterglobe    # http://localhost:4180
```

For production, `npm run build` and then `npm start` serve everything from one process on port 4180. How to
run it on a server: [Hosting](docs/hosting.md).

## What is in it

| Dataset                   | Content                                                                           | Origin                            | Licence   |
| ------------------------- | --------------------------------------------------------------------------------- | --------------------------------- | --------- |
| `borders-world`           | 1,600 states and empires, 3400 BCE to today                                       | Cliopatria                        | CC BY 4.0 |
| `borders-europe-1936`     | Borders in Europe by day, 1936 to 1992                                            | OpenHistoricalMap                 | CC0       |
| `borders-pacific-1937`    | Colonies in Southeast Asia and the Pacific by day, 1937 to 1952                   | Cliopatria, dates curated here    | CC BY 4.0 |
| `borders-pacific-islands` | Every island group of the Pacific and who held it by day, 1668 to today           | Natural Earth, days curated here  | CC BY 4.0 |
| `borders-ocean-islands`   | Islands of the Caribbean, Atlantic and Indian Ocean by day, 200 BCE to today      | Natural Earth, days curated here  | CC BY 4.0 |
| `borders-africa-1936`     | Libya, Egypt and Tunisia by day, 1936 to 1943                                     | Cliopatria, dates curated here    | CC BY 4.0 |
| `borders-united-states`   | States and territories of the United States by day, 1783 to today                 | OpenHistoricalMap                 | CC0       |
| `lands-united-states`     | Whose land it was until each treaty, and reservations today, 82 peoples           | US Forest Service, US Census      | CC0       |
| `lands-early-europe`      | Lands of 30 peoples before Rome, from the Gauls to the Dacians, 513 BCE to 106 CE | Natural Earth, edges curated here | CC BY 4.0 |
| `world-events`            | 1,400 well-known events, imported and compared with Wikipedia only                | Wikidata                          | CC0       |
| `early-europe`            | Tombs, bronze, Etruscans, Celts, Scythians and Germanic peoples, to 480           | Curated here                      | CC BY 4.0 |
| `ancient-greece`          | Palaces, cities, democracy, wars and ideas, from Keros to 529 CE                  | Curated here                      | CC BY 4.0 |
| `rome`                    | Rome from the founding to the last emperor of the west, with daily life           | Curated here                      | CC BY 4.0 |
| `americas-to-1600`        | The Americas before and after Columbus, from Caral in Peru to 1600                | Curated here                      | CC BY 4.0 |
| `americas-to-1783`        | Colonies, slavery and independence, from Jamestown to the Peace of Paris          | Curated here                      | CC BY 4.0 |
| `americas-to-1860`        | The way west, wars and slavery, from the Peace of Paris to 1860                   | Curated here                      | CC BY 4.0 |
| `americas-to-1877`        | The Civil War with its fronts, emancipation and what followed, until 1877         | Curated here                      | CC BY 4.0 |
| `americas-to-1945`        | Land, work, rights and power in all of the Americas, from 1877 to 1945            | Curated here                      | CC BY 4.0 |
| `americas-since-1945`     | Civil rights, dictatorships and how people overcame them, 1947 to 2022            | Curated here                      | CC BY 4.0 |
| `africa-to-1884`          | Kingdoms, trade, slavery and resistance, until the Berlin Conference              | Curated here                      | CC BY 4.0 |
| `africa-since-1884`       | Conquest and resistance, independence and the time since, until today             | Curated here                      | CC BY 4.0 |
| `asia-to-1200`            | The first cities, empires, religions and inventions, from Uruk to 1206            | Curated here                      | CC BY 4.0 |
| `asia-to-1800`            | Mongols, Ming, Mughals and shoguns, companies from Europe, 1206 to 1800           | Curated here                      | CC BY 4.0 |
| `asia-to-1945`            | Colonial rule and resistance, reforms, revolutions and wars, 1800 to 1945         | Curated here                      | CC BY 4.0 |
| `asia-since-1945`         | Independence, wars and uprisings, growth and daily life, 1945 to 2026             | Curated here                      | CC BY 4.0 |
| `europe-to-1100`          | Kingdoms after Rome, monks, Vikings, Córdoba and Kyiv, 449 to 1100                | Curated here                      | CC BY 4.0 |
| `europe-to-1517`          | Cathedrals, the plague, Joan of Arc, Granada and Luther, 1100 to 1517             | Curated here                      | CC BY 4.0 |
| `europe-to-1789`          | Reformation, wars of religion, science and enlightenment, 1517 to 1789            | Curated here                      | CC BY 4.0 |
| `europe-to-1936`          | Revolutions, factories, nation states and the First World War, until 1936         | Curated here                      | CC BY 4.0 |
| `europe-since-1945`       | From the ruins of 1945 to today: Cold War, European Union, Ukraine                | Curated here                      | CC BY 4.0 |
| `oceania`                 | Navigators, colonies, resistance and independence, from Kuk to 2024               | Curated here                      | CC BY 4.0 |
| `ww2-1939`                | The road to war and the invasion of Poland, with sources                          | Curated here                      | CC BY 4.0 |
| `ww2-1940`                | Norway and the war in the west, from the Phoney War to Vichy                      | Curated here                      | CC BY 4.0 |
| `ww2-battle-of-britain`   | The air war over Britain, from the Channel to the end of the Blitz                | Curated here                      | CC BY 4.0 |
| `ww2-italy-1940`          | Italy's war in Africa and Greece, from Malta to Beda Fomm                         | Curated here                      | CC BY 4.0 |
| `ww2-spring-1941`         | The Balkans, Crete and Africa, from Keren to the Halfaya Pass                     | Curated here                      | CC BY 4.0 |
| `ww2-east-1941`           | The invasion of the Soviet Union, June 1941 to January 1942                       | Curated here                      | CC BY 4.0 |
| `ww2-pacific-1941`        | Pearl Harbor and the war in the Pacific, until Midway in June 1942                | Curated here                      | CC BY 4.0 |
| `ww2-east-1942`           | The war in the East in 1942 and Stalingrad, until February 1943                   | Curated here                      | CC BY 4.0 |
| `ww2-mediterranean-1942`  | The desert, Malta, Vichy France and Tunisia, November 1941 to May 1943            | Curated here                      | CC BY 4.0 |
| `ww2-south-pacific-1942`  | Guadalcanal, the Kokoda Track and Buna, March 1942 to February 1943               | Curated here                      | CC BY 4.0 |
| `ww2-east-1943`           | The war in the East from Kursk to Kyiv, February 1943 to January 1944             | Curated here                      | CC BY 4.0 |
| `ww2-italy-1943`          | Sicily, Salerno, the armistice and the Balkans, May 1943 to January 1944          | Curated here                      | CC BY 4.0 |
| `ww2-east-1944`           | The war in the East from Leningrad to Budapest, January 1944 to 1945              | Curated here                      | CC BY 4.0 |
| `ww2-west-1944`           | The war in the West from Normandy to the Ardennes, 1944 to January 1945           | Curated here                      | CC BY 4.0 |
| `ww2-mediterranean-1944`  | Cassino, Rome, Athens and the Adriatic coast, 1944 to January 1945                | Curated here                      | CC BY 4.0 |
| `ww2-europe-1945`         | The end of the war in Europe, from the Vistula to Nuremberg, 1945                 | Curated here                      | CC BY 4.0 |
| `ww2-pacific-1943`        | The war in the Pacific and Asia from Tarawa to Tokyo Bay, 1943 to 1945            | Curated here                      | CC BY 4.0 |
| `ww2-bombing-war`         | The bombing of cities from Guernica to Potsdam, and what came of it               | Curated here                      | CC BY 4.0 |
| `ww2-atlantic`            | The war in the Atlantic: submarines, convoys and the seamen                       | Curated here                      | CC BY 4.0 |
| `holocaust`               | The murder of the Jews, Sinti and Roma of Europe, 1933 until today                | Curated here                      | CC BY 4.0 |
| `berlin-wall`             | The Berlin Wall, and the night it fell, crossing by crossing                      | Curated here, ground: Berlin      | CC BY 4.0 |
| `moon-landing`            | The way to the Moon, and the flight of Apollo 11, second by second                | Curated here, pictures: NASA      | CC BY 4.0 |
| `titanic`                 | The Titanic from Belfast to the wreck, and the night she sank                     | Curated here                      | CC BY 4.0 |
| `cholera-1854`            | The cholera in Soho in 1854, house by house, and what came of it                  | Curated here                      | CC BY 4.0 |
| `great-fire-1666`         | The Great Fire of London in 1666, hour by hour, and what came of it               | Curated here                      | CC BY 4.0 |
| `pompeii-79`              | Vesuvius buries Pompeii in the year 79, hour by hour, and what was found          | Curated here, plan: Commons       | CC BY 4.0 |
| `milestones`              | Inventions, discoveries, medicine, space flight, exploration                      | Curated here                      | CC BY 4.0 |
| `weather-1939-09`         | Clouds, rain and wind, September 1939                                             | NOAA 20CRv3                       | CC BY 4.0 |
| `weather-1940-05`         | The same for May and June 1940                                                    | NOAA 20CRv3                       | CC BY 4.0 |

September 1939 and the summer of 1940 are the showcase. They show how detailed the atlas can become for
any other time. The night in which the Berlin Wall fell can be seen from close by, minute by
minute. One can fly along with Apollo 11, from the launch pad to the Moon and back, see how the Titanic sank,
boat by boat, follow the cholera through Soho in 1854, house by house, watch London burn down in 1666, hour by
hour, and see Pompeii disappear under pumice and ash in the year 79.

![The front in the west on 26 May 1940](docs/images/front-1940.jpg)

## Use the data

Every border and event can be queried, without a key:

```sh
curl "https://yesterglobe.org/v1/borders?at=1648"                       # GeoJSON
curl "https://yesterglobe.org/v1/records?during=1939-09&kind=event"     # what happened
curl "https://yesterglobe.org/v1/datasets/rome.csv"                     # a whole dataset
```

[Data and API](docs/guide/en/data-and-api.md) explains the rest, [openapi.json](https://yesterglobe.org/openapi.json)
describes it for machines, and [llms.txt](https://yesterglobe.org/llms.txt) for language models.
AI assistants can ask the atlas directly: `https://yesterglobe.org/mcp` is an MCP server.

## Take part

You do not have to program. Start with the [guide](docs/guide/en/index.md)
([auf Deutsch](docs/guide/de/index.md)): report a mistake, add an event, write a story or work on the code.

## How it fits together

```
data/  →  compiler  →  build/atlas (SQLite + packed assets)  →  API  →  globe and pages
```

- [Architecture](docs/architecture.md): the parts, their borders and where to extend them
- [Data format](docs/data-format.md): how to describe an event, a front, a journey or a story
- [Decisions](docs/adr): why it is built this way
- [Hosting](docs/hosting.md): how the atlas gets onto a server and stays up to date
- [Contributing](CONTRIBUTING.md): how to correct a date or add an event
- [Open list](docs/roadmap.md): what could come next, and the bigger plans

## Licence

Code is under the [MIT licence](LICENSE). Data has its own terms, see [data/LICENSE.md](data/LICENSE.md).
