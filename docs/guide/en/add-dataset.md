---

title: Contribute a topic, borders or front lines to the atlas
description: How whole datasets get into the history atlas: new topics, historical borders as GeoJSON, front lines and weather. With rules for licences and origin.
group: contribute
order: 4
---

# Contribute a topic or a map

A dataset is a folder with a topic, a licence and a description. The atlas finds it by itself.

## A new topic

1. Create a folder in `data/datasets`, for example `inca`.
2. Write a `dataset.json` in it. It names the title, the period, the licence and who is behind it.
3. Put the events into the folder `events`, one file for each.
4. Add the topic to the tables in `README.md` and `data/LICENSE.md`.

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

Start small. Ten events with good sources are worth more than a hundred half-finished ones. Every topic automatically gets a page of its own, a map for each event and files to download.

## Historical borders

Borders come as GeoJSON. Each area names the state and from when to when it was valid:

```json
{
  "entity": "poland",
  "name": { "de": "Polen", "en": "Poland" },
  "from": "1939-01-01",
  "to": "1939-10-06"
}
```

- `to` is the first day on which the border was no longer valid.
- If your dataset covers an area more precisely than the worldwide one, set a higher `priority`. Then the coarser one steps back there.

## Fronts

You describe a front with places and days, not with lines. The more places have a documented date, the more precise it gets. The [data format](../../data-format.md#a-front) explains how it is built.

## Which licences work

| Licence            | Does it work?                                 |
| ------------------ | --------------------------------------------- |
| CC0, public domain | Yes                                           |
| CC BY              | Yes, with attribution                         |
| CC BY-SA           | Ask first, we would have to keep it separate  |
| CC BY-NC, CC BY-ND | No, the data would no longer be open          |
| None given         | No. Without a licence all rights are reserved |

Please bring up larger plans in the [discussions](https://github.com/yesterglobe/yesterglobe/discussions) first. Then we can find out whether form and licence fit before you put a lot of work into it.
