# 3. One topology for all of time

**Status:** accepted

## Context

Moving freely through 5,400 years must not wait for the network. As GeoJSON the borders are far too
large for that, and vector tiles per year would mean a request for every step.

## Decision

All polygons are snapped to one grid and cut into arcs. An arc is stored once for all states and all
periods that use it. Rows say which parts a state held from when to when. The browser loads the pack
once and a worker builds triangles only for what is about to be seen.

## Consequences

- 11,000 rows take 1.3 MB compressed.
- Two states that share a border share the same points, so there are no gaps between them.
- Changing one border changes the whole pack. With a content hash and long caching this is one
  download per release.
