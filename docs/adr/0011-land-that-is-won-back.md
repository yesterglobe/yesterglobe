# 11. Land that is won back

**Status:** accepted, extends [0008](0008-campaigns-across-borders-and-halts.md), extended by
[0012](0012-allies-who-win-a-country-back.md)

## Context

In Norway in 1940 the front moved both ways. The Germans took Narvik on the first day, and Norwegian, French,
Polish and British troops won the area back in May. One surface of arrival times cannot say that, because every
place in it changes hands once.

## Decision

- A counterattack is a record of its own with its own `advance`, in the same `theatre` as the attack. The map
  draws all fronts of a theatre together, and the later arrival decides who holds a place.
- If the `actor` of an advance is the state whose country it moves through, it wins land back. Such a front counts
  only where an opponent had arrived before. Without this rule it would also colour the country behind it, which
  was never lost.
- The compiler works this out from the record. The data format has no new field.

## Consequences

- Attack and counterattack stay simple to correct: each has its own places, dates and sources.
- Land that is lost, won back and lost again needs a third record. Around Narvik we do without: the Germans
  returned on the evening of 8 June, two days before the end, and a note in the record says so.
- Troops who liberate the country of someone else are drawn as an ordinary advance. If a campaign needs more than
  that, for example Italy in 1943, this decision has to be extended.
