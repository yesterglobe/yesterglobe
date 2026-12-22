# To research: connections, graphs and discovery

**Status:** open question. Nothing here has been researched yet. The first step is a deep look at what exists,
before anyone picks a technology or writes code.

## The idea

History is a web of causes, people, places, goods and ideas, and the atlas shows it as separate marks on a map.
If it knew very many connections, it could

- answer other questions: _what led to this, what followed, who knew whom, what happened at the same time
  elsewhere?_
- make connections visible that nobody notices in a list,
- and support research: people, and AI, could look for patterns nobody has described yet.

The question behind it: do we need another kind of database for this, such as a graph database, or several?

## Where we stand

|                                        |                                                 |
| -------------------------------------- | ----------------------------------------------- |
| Kinds of connection in the format      | 4: `part-of`, `caused-by`, `follows`, `about`   |
| Connections in the data                | 80, all between curated records. `caused-by`: 4 |
| Connections with a source of their own | 0, although the format allows it                |
| Imported events with any connection    | 0 of 1,421                                      |
| Stored as                              | a table in SQLite, readable in both directions  |

So the first bottleneck is not the database. A graph database would hold 80 lines today. What is missing are
connections, good kinds of connection, and sources for them.

One thing makes the choice easier later: the JSON files in Git are the source, and every database is built from
them ([decision 4](../adr/0004-git-is-the-database.md)). A graph index can be added next to SQLite, tried and
thrown away again without touching the data.

## What the research has to answer

**1. What exists already?** Projects, datasets and vocabularies that connect historical events. What works, what
was abandoned and why, and what may we reuse under its licence? Leads from memory, all still to be checked:

- data: Wikidata's own statements (cause, effect, part of, participant), EventKG, Seshat, FactGrid, World
  Historical Gazetteer, Pelagios
- vocabularies: CIDOC CRM, Simple Event Model, PeriodO
- tools and projects: nodegoat, histograph, Six Degrees of Francis Bacon, Venice Time Machine

**2. What do historians need?** Talk to some, do not guess. How do they search today, what costs them time, what
would they never trust? What must an export contain so that it can be cited?

**3. What do other visitors get out of it?** Pupils, teachers, curious people. A graph full of lines impresses and
often explains nothing. Which three questions should the atlas be able to answer that it cannot answer today?

**4. Which connections do we want to state at all?** "Followed" is easy, "caused" is an interpretation and often
disputed. How do we record who claims it, on what grounds, and who disagrees? Do we need people, places, goods and
ideas as records of their own first?

**5. Which technology, if any?** Compare with real questions and a realistic amount of data (say 100,000 records
and a million connections):

| Candidate                                                 | Would be good at                                                                   |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| SQLite as it is, with recursive queries                   | Few steps, no new part to run                                                      |
| A property graph (Neo4j, Memgraph, Apache AGE and others) | Long paths, patterns, graph algorithms                                             |
| An RDF store with SPARQL (Oxigraph and others)            | Linking with Wikidata and other research data                                      |
| A vector index                                            | Similar in meaning: "revolts like this one". Also useful for the [guide](guide.md) |
| An analytical engine such as DuckDB                       | Statistics over everything                                                         |

To measure: speed, size, memory, effort for someone who runs the atlas at home, licence, and how alive the project
is. One process and `npm start` is a strength worth keeping.

**6. Can one do research with it?** Finding patterns in this data has a trap. The atlas knows what Wikidata and
we have written down: much about Europe, wars and the last 200 years, little about the rest. A pattern may say more
about the collection than about the past. Which questions can be answered honestly in spite of that, and which
cannot? How have others dealt with it?

**7. What may AI do?** Suggest connections, never state them. A suggestion is stored apart from the data, names the
records and passages it rests on, and becomes a connection only when a person has checked it and added a source.
How many of its suggestions are right, how many trivial, how many wrong? Test with connections that are known and
were hidden from it.

## What should come out

1. A survey of the existing work with sources and licences.
2. Notes from talks with at least three historians and two teachers.
3. Ten questions the atlas should be able to answer, as a yardstick.
4. A small experiment: import the connections Wikidata already has between our 1,421 events, answer the ten
   questions with SQLite and with two of the candidates, and measure.
5. A decision record: which technology, or none, and why.

The import in step 4 is worth doing in any case. It may give the atlas its first large set of connections for
little work.
