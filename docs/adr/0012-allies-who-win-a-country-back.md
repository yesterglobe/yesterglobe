# 12. Allies who win a country back

**Status:** accepted, extends [0011](0011-land-that-is-won-back.md)

## Context

In Egypt, Libya and Tunisia between 1940 and 1943 almost nobody fought for a country of their own. Italians and
Germans marched into Egypt, British troops drove them out. The rule of ADR 11 knows only a state that wins back
its own land. It would have drawn the British in Egypt as occupiers, and coloured the land behind them that was
never lost. In Libya it is the other way round: there the British were the first to invade, and the Germans and
Italians drove them back.

## Decision

- An advance wins land back if its `actor` is the state whose country it is, or if it fights the `actor` of the
  earliest advance in that country. Two advances share a country when their `theatre` names the same dataset and a
  common entity.
- Land won back takes the colour of the country again, not the colour of the army that stands there. Where a front
  runs through several countries, as from Normandy to the Netherlands in 1944, each of them gets its own.
- A front that already stands when its chapter begins, see [0015](0015-a-campaign-on-a-standing-front.md), says anew who
  the occupier is. The advances of that chapter win land back if they fight its `actor`, whoever invaded the country
  years before. In July 1943 the Allies landed in Sicily as invaders of an enemy. In January 1944 the Germans held
  Italy as occupiers, and the same armies freed it. (Added with the front in Italy in 1944.)
- The compiler works this out from all records together. The data format has no new field.

## Consequences

- A country that changes hands many times needs one record for each direction and phase. Libya has five.
- The first record decides who is the invader. If it is missing or its first day is wrong, all later fronts in
  that country up to the next standing front have the wrong meaning.
- An army that drives out an invader and then stays as an occupier itself is not told apart. The borders have to
  say so, as they do for Libya from February 1943.
