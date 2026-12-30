# 14. The land of peoples lies across states

**Status:** accepted

## Context

The borders of the United States show what states claimed, see [ADR 13](0013-states-made-of-parts.md). For a
hundred years most of that land belonged to Indigenous peoples. A map that colours it only in the colour of the
state repeats the view of those who took it.

Royce wrote down in 1899 which land which people gave up in which treaty. A land of this kind is no state on the
map of states: it lay in Louisiana and later in the United States, its edges cross those of the territories, and
both statements are true on the same day.

## Decision

- `entity` of a territory may be the id of a people, `people:…`, as actors have it already. Several peoples who
  held a land together are joined with `+`. The data format has no new field, and every file from before means
  what it meant.
- Such land takes part in no priority. It replaces no state and no state replaces it.
- The map draws it as stripes over the states, with the names in lower case and leaning. A line above the date
  explains the stripes for as long as there are any on the screen.
- The API for borders, the pages and the fronts are about states and do not see it. It is in the file of the
  dataset.
- A land belongs to its people until the **last** treaty, law or order about it. Several dates on one land often
  mean that the first treaty only drew the boundary, was not ratified or was broken.
- The list also has the land that was **reserved** for a people, with the day on which that was done. Such a day
  takes nothing away. `import.json` names these lands. They last where the Census Bureau shows a reservation
  today. In the east of Oklahoma they last where it shows the areas of the five nations, because the Supreme Court
  held in 2020 that Congress had never ended the reservation of the Muscogee
  ([McGirt v. Oklahoma](https://www.law.cornell.edu/supremecourt/text/18-9526)). A court of the state has since
  [said the same](https://en.wikipedia.org/wiki/McGirt_v._Oklahoma) about nine other nations.
- What was reserved and is no reservation today ends on the day of the law, where we looked it up. Otherwise it
  ends with the list in 1894.
- Where the same ground was given up several times, it belongs to the people of the **next** treaty. The importer
  cuts the later land there, and the piece begins when the ground has become free, or with the first treaty that
  promised it. Most of these peoples had been moved there.
- Peoples have the names they use today. The spelling of the source stands next to it in `import.json`.

## Consequences

- Other parts of the world can follow in the same way, for example Aboriginal land in Australia, as soon as there
  is a source that names places and days. The peoples of Europe before Rome were the first, see
  [ADR 23](0023-lands-as-the-ancients-describe-them.md).
- The source knows only land that a treaty, a law or an order speaks of. No stripes do not mean that nobody lived
  there. The description of the dataset says so.
- After 1894 the map shows less than there was: about a twelfth of the land reserved then ends too early, and
  reservations founded or enlarged later are missing. What was reserved then and is today is drawn without a break, and nobody checked each one.
- Royce drew what the treaties say. Peoples shared land, moved and disputed it, and most did not know borders of
  this kind.
- Some peoples claimed the same ground at the same time. The map can show only one of them, the one whose treaty
  comes first.
- The rule cannot always tell a people that was moved from one that had always been there. On half a per cent of
  the land a name is therefore missing until 1851. A single land can be corrected in `import.json`.
