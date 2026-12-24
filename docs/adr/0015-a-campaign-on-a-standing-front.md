# 15. A campaign can begin on a front that stands

**Status:** accepted, extends [0002](0002-fronts-from-dated-places.md)

## Context

The war against the Soviet Union lasted almost four years, and the front moved back and forth in all of them. The
globe draws at most four fronts of one theatre together, and one raster holds the days of one advance. A fifth and a
sixth campaign on the same land do not fit in, and more fronts at once would cost every frame, also on phones.

A new group of fronts can take over where the last one ends. But the first day of a front is its line of
departure, and nothing behind that line is held by anybody. On the day of the change a third of the Soviet Union
would have been free for a moment and conquered again.

## Decision

- An advance whose `anchors` all fell before it begins is a front that **stands**: everything up to its `limit` is
  held from the first moment on. Its places are large towns with the day on which they were really taken.
- The next campaigns stand in a group of their own, on the same dataset and state, with another `bbox`. The group
  begins with a standing front at the moment the earlier group ends.
- The globe then counts the days on, and the earlier line makes way at once instead of fading.
- Land that was held before does not glow. Only land that was taken does.
- The compiler sees this in the records and tells the globe. The data format has no new field.

## Consequences

- A war of any length can be told in chapters of about a year, each with up to four fronts.
- The limit of the standing front has to be the line at the end of the chapter before. If somebody corrects a town
  there, the two lines can differ by some kilometres on the day of the change.
- The campaigns that go on from the standing front begin some hours after it, on the same morning. If they began at
  the same moment, a hair of the old line would stay on the map.
- `heldUntil` of the earlier fronts must be the first day of the next chapter, or both are drawn.
