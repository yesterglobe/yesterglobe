# 17. A voyage leaves the map

**Status:** accepted as an experiment, extends [0016](0016-scenes-seen-from-close-by.md)

## Context

The first landing on the Moon is the best known event of the century, and on a globe it was a mark in Florida. What
people remember happened 380,000 kilometres away: twelve minutes of descent with a computer that raises the alarm, two
and a half hours in the dust, one man alone in orbit. The map cannot show any of it. It ends a few kilometres above the
ground, and it knows no other body than the Earth.

A film or an animation could show it, but nobody can correct a film.

## Decision

- A record can have a **voyage**: the points at which NASA states where a ship was, how fast and in which direction, and
  what happened in which second. Each has its source. The component is called `x-voyage` and is checked like all others,
  but it is not part of the published schema yet.
- **The compiler works out what lies between the points.** Without an engine a ship falls freely between Earth, Moon and
  Sun, and that can be calculated. Where the calculated path misses the next stated point, the small difference is
  spread over the way. With an engine it follows a smooth curve through the points. Tests hold the result against
  facts that are not in the record: the height of the Sun at the landing, the distance at which the Moon pulls harder.
- Where no source states a height, the record holds points that we worked out ourselves, and a `note` says from what. That
  is the case for eight minutes of the return through the air. The compiler refuses a path that leads below the ground.
- Where Moon and Sun stood comes from JPL Horizons and lies next to the record in `sky.json`.
- **The voyage has a canvas and a camera of its own**, above the map. It counts in kilometres from the middle of the
  Earth or of the Moon. While one flies, the map rests. Everything else stays: the clock, the timeline, stories, links.
- Sizes and distances are **true to scale**, the Moon is as small and as far away as it is. Only ships that would be
  smaller than a point are shown as a light.
- **The camera follows from the time alone**, as the lights of a scene do. A voyage can be paused, run backwards and be
  joined at any second, and everybody sees the same. By hand one can look around at any time.
- The ground of the Moon is a photograph made from orbit. From close by the engine adds hollows and grains that no
  photograph shows, always smaller than what could be seen on the picture of that place. Ships and people are models
  drawn after photographs, without faces. **The legend says that both are drawn.**
- Where two astronauts walked is known at the instruments and from the radio, not between them. The way leads straight
  there and is marked as approximate.
- Each part has a pace of its own, because three days of coasting and four minutes of landing do not fit one timeline.

## Consequences

- Another voyage with the same kinds of ships needs a record, a `sky.json` and pictures, but no code. Another ship needs
  a model in `apps/web/src/engine/voyage/forms.ts`.
- Pictures belong into the folder of the dataset, reduced to what one can see. The Moon weighs 2.5 MB and is only
  fetched by those who fly.
- The code for it is loaded with the first voyage, so the atlas does not get slower for anybody else.
- Statements can contradict each other. The report on the mission says 12 kilometres in a table and 15 in the text for
  the height at which the landing began. The record takes one and says so in a `note`.
- Clock times are still those of Central Europe, and the date now says so.
