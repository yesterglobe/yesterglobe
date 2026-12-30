# 21. A town is buried layer by layer

**Status:** accepted as an experiment, extends [0016](0016-scenes-seen-from-close-by.md) and
[0020](0020-a-fire-between-known-hours.md)

## Context

In the year 79 Vesuvius buried Pompeii within a day. The only witness who wrote about it, Pliny the Younger, stood on
the other side of the bay, names two hours, and does not mention Pompeii. What we know about the town comes from the
ground: how deep the pumice lies, where the ash of the hot clouds begins, and in which of the two layers people were
found. From this researchers calculate hours, and they do not agree. Even the month is disputed.

A picture that moves by the minute can hide all of this. It looks like a film of what happened.

## Decision

- A scene can have an **eruption**: the height of the cloud, the layers with their depth and their hours, the hot
  clouds, the places around the mountain and in the town. It is a part of `x-scene`, like the outbreak and the fire.
- **The depth is the clock.** Layers grow evenly between two hours. Everything else follows: how much of a door can
  still be seen, and when a roof gives way. To correct the day, correct one layer.
- **One of the published chronologies is shown, the other is named.** We follow the older one, because every step of it can
  be read in open sources. Where the newer one of 2025 has another hour, the text of the place says so. We do not
  average them, because a mixture would be a third opinion that nobody holds.
- **The date is the one that was handed down**, 24 August. That it may have been in autumn stands next to it.
- **Only people who were found and counted are shown**, as one light each at the place that the source names. They
  appear when their layer lies, not when they died: nobody knows that. Nobody is shown as a figure. Where a
  source gives a range, the lower number counts.
- Blocks, walls and what has not been excavated follow a free plan. The walls between neighbours, the height of the
  houses and which roof held are assumed. The legend says so. Ground that nobody has dug up yet stays hatched instead
  of being filled with invented houses.
- **From far away the same scene shows the mountain.** Pompeii alone would not explain why the ships came, or why
  Herculaneum was destroyed six hours earlier. Below the zoom at which houses appear, the painter draws the cloud at
  its true height above the bay. When the column has fallen in, the day around the bay turns dark, as Pliny describes
  it. For how long is assumed.
- Everything follows from the time alone. Backwards the town comes out of the ash again.
- The pages to read print a map of the finds (`apps/site/src/eruption.ts`).

## Consequences

- The plan fits the globe within about 20 metres. Whoever measures in it should take the original.
- Lights stand only for finds with a named place. That is a part of the about 1,300 dead who were found in
  Pompeii. The story says so.
- Another buried place needs a plan of its blocks, the layers and their hours. No code, unless it was buried by
  something other than pumice and ash.
- With a fourth place, `x-scene` is still an experiment. Time, ground, camera and clock are what all four share.
