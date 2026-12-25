# 13. States made of parts

**Status:** accepted

## Context

The history of the United States is one of new states and territories. Without them the map cannot show how the
country grew, nor which states left it in 1861. But the United States is one country. Seen from afar it needs one
name, and whoever asks for the states of the world in 1850 does not expect Vermont between Venezuela and
Vietnam.

## Decision

- In a dataset of borders `entity` says who holds the land and `name` what the land is called. That was so before:
  occupied Poland belongs to `german-reich` and has a name of its own.
- Where **every** piece a state holds has a name of its own, and none the name of the state, the pieces are its
  **parts**. The state takes its name from the record `state:<entity>`. The data format has no new field.
  A piece that was once all the state held is the state itself, even if its record has another name: France with
  its zone of occupation next to it stays "France" and does not become the Third Republic.
- The compiler joins the parts to a whole. An arc between two parts is used twice and disappears, what remains is
  the edge. The whole has rows of its own and is what the API, the pages and the fronts see. Parts are marked and
  only the map draws them.
- Parts have the colour of their state in slightly different tones. The map finds borders where two colours meet,
  so this alone makes a thin line.
- The name of the state gives way to the names of the parts at the zoom level at which half of them have room.
- A more precise dataset replaces a coarser one only on the days on which it shows something in that place. Before,
  it did so for its whole time. A dataset about one country can now stand beside its neighbours. Land the precise
  one does not know stays too, except for small islands of a state it replaces.

## Consequences

- Other countries can get parts in the same way, for example the states of Germany or the republics of the Soviet
  Union.
- A piece with the name of the state among the others turns the parts back into states. That is the price for
  doing without a new field.
- `GET /v1/borders` does not give out the parts. They are in the file of the dataset.
- States and territories show what the United States claimed. The peoples who lived there are missing from this
  dataset. Its description says so, and the map has to learn to show them.
