# 19. An outbreak is shown house by house

**Status:** accepted as an experiment, extends [0016](0016-scenes-seen-from-close-by.md)

## Context

In the late summer of 1854 more than 600 people died of cholera around one pump in Soho. John Snow marked on a map in
which house they had lived, and asked which water they had drunk. That map is in every book on the subject, but on paper
it stands still: it shows neither how fast it went, nor that it was nearly over when the handle came off the pump.

The sources are unusually good, and they do not fit together by themselves. The map knows the house, but not the day. The
list of the parish knows the day, but only the street. Snow counted 616 dead, the parish later 703.

## Decision

- A scene can have an **outbreak**: houses, days, wells, clues and a cut through the ground. It is a part of `x-scene`,
  because the place, the light and the camera are the same as at the Berlin Wall.
- **Houses and days stay two files, each as its source has it.** The compiler joins them. It spreads the days of a street
  over its houses, always in the same way, and uses the day of a single house where a source names it. Legend and text
  say that the day is known by street.
- **One light stands for one person who died.** It appears on the day on which they fell ill. From above the lights
  lie in rows as on the map of Snow, from the side they stand on top of each other.
- **The nearest well is computed, not drawn.** From all wells at once the compiler walks along the streets of that time,
  with their width. Snow drew such a line by hand. It is shown too, as dots, so that everybody can compare.
- The ground comes from the old map: blocks, streets and courts were traced from it and laid on the globe. Two narrow
  courts have no way through, because Snow writes that one had to go round there.
- Clues are places that told something, such as the brewery in which nobody died. Each has a source of its own.
- The well is drawn from the measures of the surveyor who had it opened, in his unit.
- A scene names the clock of its place. Until now it was always Central European Time.
- Nobody is shown as a figure. No name of a victim stands at a light.
- The pages to read draw the same quarter as a printed map (`apps/site/src/quarter.ts`), for the day that each part of
  the story tells about. A map of states would be empty so close to the ground.

## Consequences

- The scene shows what Snow himself wrote: many had fled, and the disease was fading before the pump was closed. The
  story does not turn it into the tale of a man who stopped it in one day.
- Any outbreak that somebody mapped by house can be shown with a record and three files, without code.
- How high the houses were nobody wrote down. They all have the same height, and the legend says so.
- Lights and days do not add up to one number, because the sources do not. The panel says what it counts.
- With a second place, what every scene needs is known: time, ground and camera. It can become part of the published
  format, which takes a proposal of its own.
