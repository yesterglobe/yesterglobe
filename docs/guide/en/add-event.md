---

title: Add a historical event to the atlas
description: Step by step from the idea to the finished entry: find a source, fill in the template, write the text, check it and send it in. With a complete example.
group: contribute
order: 2
---

# Add an event

An event is one file. Copy a similar one, change it, and you are already halfway there.

## 1. See whether it is missing

Search for the event in the atlas. If there is only an entry imported from Wikidata, you may replace it with your own. Give the same Wikidata id, and the old one disappears by itself.

## 2. Find a source

You need at least one source that others can open. Scholarly literature, archives and editions of primary sources are good. Wikipedia is a start, not the goal.

Take nothing from memory and nothing that an AI claims without evidence. Open the source and find the passage.

## 3. Copy a template

The topics are in `data/datasets`, for example `rome/events` or `ww2-1939/events`. Take a file about a similar event. A short, complete entry looks like this:

```json
{
  "$schema": "../../../schema/record.schema.json",
  "id": "ww2:battle-of-wizna",
  "kind": "event.battle",
  "title": { "de": "Schlacht bei Wizna", "en": "Battle of Wizna" },
  "time": { "start": "1939-09-07", "end": "1939-09-10" },
  "salience": 2,
  "confidence": "disputed",
  "links": { "wikidata": "Q694500" },
  "sources": [
    {
      "title": "Wikipedia (en): Battle of Wizna",
      "url": "https://en.wikipedia.org/wiki/Battle_of_Wizna"
    }
  ],
  "components": {
    "place": { "at": [22.4897, 53.2125], "name": { "de": "Wizna", "en": "Wizna" } },
    "narrative": {
      "body": {
        "de": "Bei Wizna sicherte eine Bunkerlinie die Übergänge über Narew und Biebrza.",
        "en": "Near Wizna a line of bunkers guarded the crossings of the rivers Narew and Biebrza."
      }
    },
    "relations": [{ "type": "part-of", "to": "ww2:invasion-of-poland" }]
  }
}
```

## 4. Fill it in

- **`id`** is made of the topic and a short English name. The file has the same name, without the part before the colon. An id never changes again.
- **`kind`** comes from the list in `data/ontology/kinds.json`, for example `event.battle` or `event.science.medicine`.
- **`time`** is as precise as you can prove. `1450~` means "around 1450".
- **`salience`** says how important the event was. 5 changed the world, 1 mattered locally. Compare with similar entries.
- **`links.wikidata`** is the number of the event in Wikidata. Check it, because a wrong one hides something else.

Editors such as Visual Studio Code know all fields through the line `$schema` and complete them.

## 5. Write the text

- Your own words, short sentences, no jargon without an explanation.
- German and English say the same. If you lack one language, say so in the pull request. We will help.
- `summary` stands above the text and says in one or two sentences what happened. The text goes on from there.
- Two paragraphs are enough: how it happened, and what followed from it.
- `significance` says in one sentence why it mattered.

## 6. Pictures

Pictures come from [Wikimedia Commons](https://commons.wikimedia.org) and need a licence that also allows commercial use. Copy author and licence exactly from there. A painting made centuries later is labelled as such in the caption.

```json
"media": [
  {
    "type": "image",
    "commons": "Name of the file.jpg",
    "caption": { "de": "Was zu sehen ist", "en": "What it shows" },
    "credit": "Author",
    "license": "CC BY-SA 4.0"
  }
]
```

## 7. Check it and send it in

In the browser: open the folder on GitHub, choose **Add file**, then **Create new file**, and send in the file as a suggestion.

With a copy of the project on your computer you can check it first. That takes a second:

```sh
npm run data:validate
```

[Develop](develop.md) explains how to set up the project. With `npm run data:build` and `npm run dev` you see your event on the globe.
