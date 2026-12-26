# 18. A sinking by the ship’s clock

**Status:** accepted as an experiment, extends [0017](0017-a-voyage-leaves-the-map.md)

## Context

Almost everybody knows that the Titanic sank, and that there were too few boats. Few know that the first boats left half
empty, that it took two hours and forty minutes, and who was let in and who was not. That is a question of minutes and
numbers, and both have been studied: by the inquiry of 1912, and since then by people who compared every testimony.

The map can only put a mark into the ocean there. `x-scene` needs streets and an open map of the place, `x-voyage`
needs a way that somebody measured. A ship that lies still and sinks has neither.

## Decision

- An event can have a **sinking**: when which boat left and how many people sat in it, how far the ship had gone down at
  which minute, and what happened. Each statement has its source. The component is called `x-sinking` and is not part of
  the published schema yet.
- **All times are the clock on board**, as the witnesses and the studies give them. The record says how far that clock
  was from Greenwich, two hours and 58 minutes. The date and the timeline show it too, as long as one is there.
- The stage is the one of a voyage: a canvas and a camera of its own, and both now follow the same contract
  (`engine/passage.ts`). What differs is what is drawn: a ship, the sea, boats, the sky of that night.
- **Every light in the water and in the boats stands for one person.** Their numbers are those of the record at every
  minute. The numbers must add up to those who were on board, or the compiler refuses the record.
- **Everything follows from the time alone**, waves, smoke and camera included. The night can be paused and run
  backwards, and everybody sees the same.
- Between the stated minutes the ship moves along a smooth curve. That it broke is certain, the wreck shows it. The
  order comes from people who saw it, the seconds are drawn, and a `note` says so.
- **No bodies, no faces, no falling people, no cries.** One sees lights, and how they become fewer. The names and
  what became of people stand in the texts.
- The scene is brighter than that night was. Without a moon one would see nothing but the windows.
- Ship and boats are models drawn by the engine from the measures in the record. No pictures are loaded.

## Consequences

- This is a third experiment, although the roadmap asked for a second use of one of the first two. The ship needed
  statements that neither has. What the two on a canvas share is now one contract, so a fourth would cost less.
- Another sinking needs a record, and a model of its ship in `engine/sea`.
- Studies disagree on the last boats by a few minutes and a few people. The record follows one study for the times and
  one for the numbers, and names them.
- Where somebody swam nobody knows. The lights in the water are spread by chance, always the same way, and the legend
  says so.
