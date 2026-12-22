# 2. Fronts are computed from dated places

**Status:** accepted

## Context

Front lines are usually drawn by hand, one polygon per day. That is a lot of work, jumps from day to
day, cannot be checked against sources and often copies somebody's map.

## Decision

The data lists places, the time control passed, and a source for each. The compiler treats these as
samples of a function "time of arrival", interpolates it with radial basis functions, and stores it as
a raster of 384 columns. The shader draws the line where arrival time equals now. Pockets and a limit
of advance change the raster locally.

## Consequences

- One corrected date moves the front, and a pull request shows exactly what changed and why.
- The front moves continuously at any speed, and costs 60 KB for a campaign.
- Tests can compare the front with the documented dates.
- Between places the line is an estimate. The interface says so.
- A place that changes hands twice needs a second `advance`.
