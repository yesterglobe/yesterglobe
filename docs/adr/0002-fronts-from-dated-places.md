# 2. Fronts are computed from dated places

**Status:** accepted

## Context

Front lines are usually drawn by hand, one polygon per day. That is a lot of work, jumps from day to
day, cannot be checked against sources and often copies somebody's map.

## Decision

The data lists places, the time control passed, and a source for each. The compiler treats these as
samples of a function "time of arrival", interpolates it with radial basis functions, and stores it as
a raster of at least 384 columns, with cells of at most 4 km. The shader draws the line where arrival
time equals now. Pockets and a limit of advance change the raster locally.

Several advances can share a theatre. An advance takes land only from the other side, and nothing more
after its campaign has ended. It also takes nothing where a later campaign of the opponent has been
before, as long as that one lasts. A line is drawn only where the land changes hands. Places that were
taken within a month after the end of a front may be listed too. They only show where it was heading.

## Consequences

- One corrected date moves the front, and a pull request shows exactly what changed and why.
- The front moves continuously at any speed, and costs 60 KB for a campaign.
- Tests can compare the front with the documented dates.
- Between places the line is an estimate. The interface says so.
- A place that changes hands twice needs a second `advance`.
