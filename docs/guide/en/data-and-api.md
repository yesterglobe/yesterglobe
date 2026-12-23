---

title: Historical borders and events API: free GeoJSON, JSON and CSV
description: Country borders of any year as GeoJSON, historical events as JSON and CSV. Free API without a key, and an MCP server for AI assistants.
group: use
order: 10
---

# Data and API

You can query everything in the atlas yourself: no key, no account, no cost.

## Borders for any date

```sh
curl "https://yesterglobe.org/v1/borders?at=1648"
```

The answer is a `FeatureCollection` in GeoJSON. Each state is an area with its name, its Wikidata id and the period in which exactly these borders were valid. You can draw it right away with QGIS, Leaflet, MapLibre or D3.

`at` is a date: `1648`, `1939-09-01` or `-0043` for 44 BCE. A whole year stands for its middle.

## Events

```sh
# What happened in September 1939? The most important first.
curl "https://yesterglobe.org/v1/records?during=1939-09&kind=event&limit=20"

# Only around Poland, only what mattered most
curl "https://yesterglobe.org/v1/records?during=1939&kind=event&bbox=14,49,24,55&salience=4"

# Search for words, German or English
curl "https://yesterglobe.org/v1/search?q=caesar"

# One event with text, sources and connections
curl "https://yesterglobe.org/v1/records/ww2:battle-of-wizna"
```

`start` and `end` in the answers are days since 1 January 1970, also for times long before. The written date is in the single event under `time`.

## Whole datasets

```sh
curl "https://yesterglobe.org/v1/datasets"            # what there is
curl -O "https://yesterglobe.org/v1/datasets/rome.json"     # everything
curl -O "https://yesterglobe.org/v1/datasets/rome.geojson"  # places for maps
curl -O "https://yesterglobe.org/v1/datasets/rome.csv"      # for spreadsheets
```

All datasets with description and licence are on the [page about the data](/en/data).

## Examples

```js
const answer = await fetch('https://yesterglobe.org/v1/borders?at=0117');
const world = await answer.json();
console.log(world.features.map((state) => state.properties.name_en));
```

```python
import geopandas

world = geopandas.read_file("https://yesterglobe.org/v1/borders?at=1914")
world.plot(column="name_en")
```

## For AI services and agents

Assistants that speak the [Model Context Protocol](https://modelcontextprotocol.io) can ask the atlas instead of guessing. The address is:

```
https://yesterglobe.org/mcp
```

Add it as a custom connector, in Claude for example in the settings for connectors. For Claude Code one line is enough:

```sh
claude mcp add --transport http yesterglobe https://yesterglobe.org/mcp
```

Then there are four tools: search, read an event with its sources, ask about a period, and look at the world in a year. All of them only read, and you need no account.

To read without a protocol there is also:

- [`/llms.txt`](/llms.txt) describes the site in an overview, [`/llms-full.txt`](/llms-full.txt) has all English texts in one file.
- Every page is also available as Markdown: add `.md` to the address, for example [`/en/years/1648.md`](/en/years/1648.md).
- [`/openapi.json`](/openapi.json) describes the API so that tools understand it by themselves.

Please pass on how certain a statement is and which source it comes from. Every event has both.

## Licence and attribution

Texts and our own data are under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). You may use them for anything, also commercially, if you name the source:

> Yesterglobe (yesterglobe.org), CC BY 4.0

The borders come from others. For the whole world name "Cliopatria, Seshat Global History Databank, CC BY 4.0", and for Europe from 1936 to February 1943 "OpenHistoricalMap contributors". Every answer of the borders API says under `sources` what applies. Pictures come from Wikimedia Commons and have licences of their own.

## Be fair

The atlas runs on a small server. For many queries please download the whole dataset or [run a copy of your own](self-host.md). There is no fixed limit, and we promise no availability.
