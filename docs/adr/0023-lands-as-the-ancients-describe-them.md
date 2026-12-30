# 23. Lands as the ancients describe them

**Status:** accepted

## Context

Before Rome the map of Europe was empty. The source of our borders knows states, and it counts the Etruscans, Carthage and
the Scythians among them, but not the Gauls, the Iberians, the Samnites or the Dacians. OpenHistoricalMap has almost
none of them either. The maps that show them are drawings under licences we cannot use, or do not say where a line
comes from.

No border of these peoples was ever drawn while they lived. But several were described. Caesar begins his book with them:
the Garonne parts the Gauls from the Aquitani, Marne and Seine part them from the Belgae. Strabo, Pliny, Livy and
Ptolemy do the same for Spain, the valley of the Po and the lower Danube.

## Decision

- **We write down edges, not shapes.** `import.json` of `lands-early-europe` has a list of edges: the course of a
  river between two places, a range of mountains or a line between towns, or the coast. All but the coast have a source, the passage
  there and what it says. A land is a row of edges.
- `npm run atlas -- import peoples lands-early-europe` follows the rivers and cuts the coast out of Natural Earth,
  which the globe uses anyway. It stops when two edges do not meet, when a river is not where it should
  be or when an edge belongs to no land. Neighbours share an edge, so no gap opens between them.
- **They are lands of peoples**, as in [ADR 14](0014-land-of-peoples-across-states.md): stripes and a leaning name, no
  state. A state may count the same ground as its own. Rome often did so long before it held it.
- **A land begins when a source first places the people there**, and ends with the conquest a source tells of. We
  do not write "since always". The year of the conquest still counts, because Numantia did not fall on 1 January. Both years
  have a reason next to them.
- **The allies of Rome in Italy keep theirs** until the Social War. Samnites, Umbrians and Lucanians had to submit
  long before, but they kept land, laws and armies of their own by treaty.
- **What is doubtful is written down** in the list `doubts` of the same file.
- **What no source describes stays empty.** The dataset says that this does not mean uninhabited.
- The line that explains the stripes speaks of Indigenous peoples only after 1492. Before that it says that the
  borders are approximate.
- **The name of a people steps aside** when the large name of a state stands in the middle of its land. Without that the Samnites
  had no name, because the Roman Republic lay on it.

## Consequences

- Whoever knows a better passage changes one edge, and both neighbours follow.
- The rivers are those of today. The mouths of the Po and the Rhine lay elsewhere, and the coast has moved.
- Strabo and Ptolemy wrote when most of these peoples had been under Rome for generations. Their borders stand for an earlier time,
  because there is nothing better.
- The authors were Greeks and Romans. The names of these peoples are the ones their opponents used.
- Britain, Ireland, Germania and the North can follow in the same way.
