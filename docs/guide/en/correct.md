---

title: How to correct a mistake in the history atlas
description: A date, a place or a border is wrong? Report it in two minutes or fix it yourself, right in the browser and without installing anything.
group: contribute
order: 1
---

# Correct a mistake

A wrong date that looks right is the worst mistake a history atlas can have. Thank you for looking closely.

## Report it, in two minutes

1. Open the event in the atlas or on its page.
2. Choose **Report a mistake**. The form on GitHub opens, and the id of the event is already filled in.
3. Write what is wrong and what is right. A source helps a lot but is not required.

You need a free GitHub account for this. We take care of the rest.

## Change it yourself, in the browser

1. Open the page of the event and choose **Open the file on GitHub** at the bottom.
2. Click the pencil at the top right of the file. GitHub makes a copy of your own for this.
3. Change the value. Add the source that supports it under `sources`.
4. Choose **Commit changes** and then **Propose changes**. This creates a pull request, which is a suggestion.
5. After about a minute GitHub shows whether the file is valid. If not, the check names the file and the field.

### What the file says

```json
"time": { "start": "1939-09-07", "end": "1939-09-10" },
"confidence": "disputed",
"components": {
  "place": { "at": [22.4897, 53.2125] }
}
```

- A date is year, month, day. `1939-09` means that the day is not known.
- Before our era there is a year 0. That is why 44 BCE is written `-0043`.
- In a place the longitude comes first, then the latitude. Most map services do it the other way round.
- `confidence` says how certain the statement is.

The [data format](../../data-format.md) explains all fields.

## Correct a front line

Nobody draws fronts by hand. The atlas computes them from places and the day on which they changed hands. So you only correct the date of a place:

```json
{ "place": "Kraków", "at": [19.94, 50.06], "t": "1939-09-06" }
```

## Correct a border

- **Europe from 1936 to 1992** comes from [OpenHistoricalMap](https://www.openhistoricalmap.org). It is best to improve it there, so that everyone benefits.
- **Southeast Asia and the Pacific from 1937 to 1952** are kept by us, in `data/datasets/borders-pacific-1937/borders.geojson`. Every border there names its day and its source.
- **The islands of the Pacific at all other times** are kept by us too. Which islands belong together and who held them from which day on is written in `data/datasets/borders-pacific-islands/import.json`, each day with its source. The outlines come from Natural Earth.
- **The islands of the Caribbean, the Atlantic and the Indian Ocean** are kept in the same way, in `data/datasets/borders-ocean-islands/import.json`. Cuba, Hispaniola, Iceland, Madagascar and Sri Lanka are not among them, they come from Cliopatria.
- **Libya, Egypt and Tunisia from 1936 to 1943** are kept in the same way, in `data/datasets/borders-africa-1936/borders.geojson`.
- **The states and territories of the United States since 1783** come from OpenHistoricalMap. A wrong outline is best corrected there. Wrong days we change here, in `data/datasets/borders-united-states/import.json`.
- **The land of Indigenous peoples in the United States** comes from a list of 1899 that the US Forest Service publishes as a map. A people has another name today, or does not belong to a land? We change that here, in `data/datasets/lands-united-states/import.json`.
- **The land of the Gauls, Iberians, Samnites, Dacians and their neighbours** is described by us, edge by edge: this river, that range of mountains, a line between two towns. Every edge in `data/datasets/lands-early-europe/import.json` names the passage of an ancient or modern author. If you know a better one, change that edge, and the neighbour on the other side follows.
- **All other times** come from [Cliopatria](https://github.com/Seshat-Global-History-Databank/cliopatria). Hints are welcome there too.
- **The name of a state** is translated badly? We change that here, in `data/datasets/borders-world/names.json`.
- **A border changes on the wrong day?** Cliopatria knows only whole years. The day from which its picture of a year holds is written in `data/datasets/borders-world/years.json`, with a reason and a source.
- **A state became another one, but its borders stayed the same?** That day is written in `renamed.json` next to it. In this way the Weimar Republic turns into the German Reich on 30 January 1933. If the source has a name too early, `until` adds the day up to which the older one was true: Burkina Faso was called Upper Volta until 4 August 1984.
- **A single country changes its state on the wrong day?** That day is written in `handovers.json`. In this way Jamaica becomes independent on 6 August 1962 while the rest of the map stays as it is.

## Correct an imported event

Events from Wikidata are overwritten by the next import. So enter the correction in `data/datasets/world-events/corrections.json`, with a reason. Or improve it in Wikidata right away.

## When sources disagree

Then it is not the loudest voice that decides. The better source wins. If that cannot be settled, the atlas names both sides or a range. [Sources and uncertainty](sources.md) shows how.
