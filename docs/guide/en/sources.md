---

title: Sources and uncertainty: how the history atlas works
description: Where the statements in the history atlas come from, how precise borders and fronts are, how we deal with disputes among historians and what the atlas cannot do.
group: contribute
order: 6
---

# Sources and uncertainty

A map always looks more certain than history is. That is why we say openly here what the atlas rests on and where it estimates.

## Two kinds of entries

- **Written for the atlas.** These events have a text of their own, name their sources and have their own page. So far these are the [topics](/en/topics).
- **Imported from Wikidata.** About 1,400 well-known events are on the globe with title, place and date. We compared them with Wikipedia and corrected about 340 of them, but did not use other sources. The atlas says so.

## How precise the borders are

| Time                                             | Precision         | Origin                                                                                                                       |
| ------------------------------------------------ | ----------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Europe, 1936 to 1992                             | to the day        | [OpenHistoricalMap](https://www.openhistoricalmap.org)                                                                       |
| Southeast Asia and the Pacific, 1937 to 1952     | to the day        | Outlines from Cliopatria, the days from the sources in the dataset                                                           |
| Islands of the Pacific, 1668 to today            | mostly to the day | Outlines from [Natural Earth](https://www.naturalearthdata.com), the days from the sources in the dataset                    |
| Islands of the other oceans, 200 BCE to today    | mostly to the day | Outlines from [Natural Earth](https://www.naturalearthdata.com), the days from the sources in the dataset                    |
| Libya, Egypt and Tunisia, 1936 to 1943           | to the day        | Outlines from Cliopatria and OpenHistoricalMap, the days from the sources in the dataset                                     |
| Peoples of Europe before Rome, 513 BCE to 106 CE | approximate       | Rivers and coasts from [Natural Earth](https://www.naturalearthdata.com), the edges after Caesar, Strabo, Ptolemy and others |
| World, 3400 BCE to 2024                          | to the year       | [Cliopatria](https://doi.org/10.1038/s41597-025-04516-9), a database of scholars                                             |

Four things you should know:

- **Old borders are reconstructions.** An empire of the Bronze Age rarely had a line where it ended. The map shows roughly how far its power reached.
- **Empty does not mean uninhabited.** Where there is no area, the dataset knows no state. People lived there all the same. The islands of the oceans stay empty until a people, a kingdom or a colonial power is documented.
- **Colonies are combined.** Cliopatria for example has "French Africa" as one unit.
- **Since 2025 the map stands still.** Cliopatria ends with the year 2024. After that the atlas shows the last borders it knows.

## How fronts are made

What is documented is the day on which a place changed hands. In between the atlas computes. So the line between two places is an estimate, and one that can be traced: every place is in the data with its date.

## How certain is a statement?

Every event carries an assessment:

| In the atlas              | In the data   | Meaning                                           |
| ------------------------- | ------------- | ------------------------------------------------- |
| Well documented           | `documented`  | The sources agree.                                |
| Approximate               | `approximate` | The core is right, the number or date is rounded. |
| Disputed among historians | `disputed`    | Experts contradict each other.                    |
| Handed down as legend     | `legendary`   | Later people told it, but it cannot be proven.    |
| Calculated                | `derived`     | Derived from other statements.                    |

Numbers are ranges if the sources give different ones. For victims we give the lowest and the highest number that can be justified.

## Our rules for texts

- Every statement is in a source that someone can open. The source is given with the event.
- We write in our own words and copy no sentences.
- Victims are people, and crimes are called crimes. Terms of the perpetrators are marked as such.
- Later paintings are not eyewitnesses. The caption says when a picture was made.

## What role AI plays

Texts and code are also made with the help of AI. It may arrange and phrase, but not testify. What is in no source does not get into the atlas. The voice that reads the stories is artificial.

## What the atlas cannot do yet

- It is uneven. Europe appears more often than other continents, also because Wikidata knows more there.
- Many entries rest on Wikipedia alone so far. The [roadmap](../../roadmap.md) says which.
- It shows borders that are disputed today as the dataset has them. That is not a statement of opinion.

Found a mistake? [This is how you correct it](correct.md).
