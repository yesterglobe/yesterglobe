# 20. A fire is calculated between known hours

**Status:** accepted as an experiment, extends [0016](0016-scenes-seen-from-close-by.md) and
[0019](0019-an-outbreak-house-by-house.md)

## Context

In September 1666 most of London burned down within four days. Many people wrote down what they saw: a diary, letters,
a sermon, the newspaper. Together they name a day or an hour for about forty places. Wenceslaus Hollar drew the ruins on
the order of the King, so the streets and the edge of the burnt ground are known too.

What nobody wrote down is what happened between these places, or where each of the 13,200 houses stood. A picture of the
fire has to fill both gaps. If it does so silently, it invents history.

## Decision

- A scene can have a **fire**: places with a time, the wind, the number of houses, and what else stood out. It is a part
  of `x-scene`, for the same reasons as the outbreak.
- **Only the places with a time are data.** The compiler works out the hours of the ground between them: a smooth
  surface that has exactly the known hour at every known place and never leaves the time between the first and the last.
  It invents no leap of the fire and no lull. To correct the fire, correct one hour.
- **Every such place has a ring on the map**, whether it has a text or not. So everybody sees how much is known, and
  where it is little. The legend says that the rest is calculated.
- Where sources disagree by hours, the place stays out of the calculation, or the difference is in its note. What
  somebody saw from afar is `seen` and says nothing about the ground.
- **One roof for each house that was counted.** The surveyors counted 13,200. The compiler lays them out in rows along
  the lanes inside the burnt blocks, always in the same way. The quarters that were spared were not counted. They only
  get one row of houses along the street.
- Churches stand where Hollar drew them. How they looked is a model, all of them alike. Only St Paul’s has the
  measures of its time, and no spire: it had burned a hundred years before.
- **The old calendar is that of the scene.** England was ten days behind. If `time` names a calendar, all dates of the
  scene are written in it, and close to the scene the clock, the timeline and the search read it too. A line above the
  date says so. There is no second field for it.
- Everything follows from the time alone, smoke and ruins too. Backwards the city comes back from the ashes.
- Nobody is shown as a figure. The dead are in the text, together with the reason why nobody knows how many there were.
- The pages to read print a map on which each day has a colour (`apps/site/src/fire.ts`).

## Consequences

- Our burnt ground measures about 335 acres, the surveyors wrote 436. We do not know where the difference comes from,
  and cite neither on the map.
- Most hours come from one letter. If it is wrong, the fire is wrong in the same way.
- A fire in another city needs a map of its blocks, a count of the houses, and hours for at least a handful of places.
  No code.
- With a third place, `x-scene` is still an experiment. Time, ground, camera and calendar are what all three share.
