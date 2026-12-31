# 22. Islands are groups with days

**Status:** accepted

## Context

The source of our borders has no outline for Samoa, Tonga, Tahiti, Nauru, Kiribati, Tuvalu and the Marshall Islands. It
draws other groups by halves: a few of the islands of Micronesia, a third of those of Vanuatu. Most of the Pacific
never had a colour or a name on the map, not even as states of today.

Outlines are not the problem. The coastline of Natural Earth, which we use for the sea, has more than 800 islands
there. Two other things were missing. Nobody had written down who held which group from which day on. And an island of
thirty square kilometres is smaller than a pixel until one stands right above it, so a colour alone changes nothing.

## Decision

- **We write down groups and days, not shapes.** `import.json` of `borders-pacific-islands` has a list of island groups:
  a few boxes on the map, and one line for each holder with its day, its source and the passage there.
  `npm run atlas -- import islands borders-pacific-islands` cuts the outlines out of the coastline. It stops when a box is empty,
  when an island belongs to two groups or when a day is out of order.
- **Colonies have names of their own**, with the power in brackets, and its colour. The coarse source has one "British
  Colonial Empire" for half of the ocean. Mandates and trust territories carry the name of those who administered them.
- **Only what is documented has a colour.** Kingdoms such as Tahiti, Huahine or Rarotonga are shown for the time that
  the sources name. Where people lived under many chiefs, the islands stay empty, and the dataset says that this does not mean
  uninhabited. A claim that no rule followed stays a note.
- **The more exact dataset wins.** From 1937 to 1952 the map of the war lies on top. Until now, small islands of a state
  were dropped when most of its land was replaced, because the coarse source draws them beside their true
  place. That is now true for the coarse source only. And where the coarse source gives an island away too early, such
  as all of the Solomon Islands to the German Empire in 1890, `renamed.json` takes it back (`to: null`).
- **Small islands in the open sea are drawn as dots.** The compiler marks every part of land that is an island of less than
  12,000 km² with no large land within 100 km (`partAtSea` in the pack of the territories). The globe draws a dot of a
  few pixels in the colour of the state until the island itself is larger. Islands beside a coast get none, because a
  dot there would look like a place.
- **A state of islands has its name on the sea.** Islands within 500 km of each other are one group. The name is
  as wide as the group and stands in its middle, or under the coast if the islands lie close together. Kiribati has its
  name three times, because its groups lie a thousand kilometres apart.
  The maps on the pages to read write such a name once, below the islands or above them.

## Consequences

- To correct a day, change one line of `import.json` and run the import. Nobody has to draw.
- The same import works for other seas: the Caribbean, the Indian Ocean, the Atlantic. The dots and names appear
  there already, for the islands the coarse source knows. `borders-ocean-islands` followed in December 2026. It also has
  peoples as holders, and islands that two shared, such as Saint Kitts.
- A few atolls are missing in the coastline itself, such as Vostok, Rimatara and Anuta.
- Within a group all islands change on one day, even if a ship took a week to raise its flag on each. The note says so.
- Most days come from Wikipedia and were compared with other sources. The dataset names the page and the section.
