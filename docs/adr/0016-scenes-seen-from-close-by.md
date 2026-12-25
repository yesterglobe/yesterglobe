# 16. Some moments are seen from close by

**Status:** accepted as an experiment, extends [0001](0001-records-made-of-components.md)

## Context

On a globe the fall of the Berlin Wall is a mark on a city. Nothing between the countries changes that night, and
the border lies there until October 1990. What happened was decided in streets, at eleven o'clock here and at
midnight there. But the camera stopped where West Berlin is as large as a hand, the timeline ended at two days, and
the map has no streets.

A film or a 3D model of the place could show it. But nobody can correct a film, and a model says a thousand things
that no source says: which face, which car, which weather.

## Decision

- A record can have a **scene**: where people waited, where they got through, from which minute on, and how many were
  counted. Each of these has its own sources, as every other claim. The engine makes the picture out of them.
- The component is called `x-scene`. It is checked like all others, but it is not part of the published schema until
  a second scene shows what every scene needs.
- The ground is a file in the folder of the dataset: water, streets and walls with the dates between which they were
  there. `npm run atlas -- import ground <dataset>` reads it from the open maps of a city.
- **One light stands for ten people, and only where somebody counted.** Where nobody did, a thin row of lights shows
  that people walk there, always the same few. The legend says so.
- Every light follows from the time alone. A scene runs backwards, it can be paused at any minute, and everybody sees
  the same.
- Nobody is shown as a figure, and no light is one certain person.
- Near a scene the camera may come closer than elsewhere, and the timeline can show six hours. It gets dark when the
  sun is down at that place, and a list names the gates with the minute in which each one opened.
- Streets and water are those of today, because no free map of 1989 has them as data. The legend says that too.

## Consequences

- A new scene needs no code, only a record and a file with the ground.
- A place without open data on its streets has to do with walls and water, or with nothing but its gates.
- Colours and the look of the lights are part of the layer for now. With a second scene they belong in
  `data/presentation`.
- Whoever stays close when a scene is over is led back to where the map has something to show.
- Clock times are shown in Central European Time. A scene on another continent needs the time of its own place first.
