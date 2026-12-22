# 8. Campaigns across borders, and fronts that stand still

**Status:** accepted, extends [0002](0002-fronts-from-dated-places.md)

## Context

The first campaign, Poland in 1939, moved through one country and never paused for long. The campaign in
the west in 1940 crossed four countries, and for two weeks the front stood on the Somme and the Aisne.
Interpolating between places alone turns such a pause into a slow crawl, and adding invented places on
both banks of a river would put made-up facts into the data.

## Decision

- `theatre.entities` is a list. Their borders together clip the front. An optional `bbox` leaves out
  overseas territories, which would otherwise stretch the raster across an ocean.
- `against` is a list as well.
- `halts` says: the front stood on this line from this day until that day. The compiler turns both banks
  into samples, one reached on arrival, the other left on departure. It finds out by itself which bank is
  whose, from the places around it.
- The compiled front carries its places and who held them before. The browser no longer loads the record
  to draw the towns.

## Consequences

- Trench warfare and winter lines can be described with few facts.
- A halt that contradicts the places next to it bends the front. The test against the documented places
  of a campaign finds that.
- Before the first release nobody else depends on the format, so the two existing campaigns were changed
  and no old spelling is supported.
