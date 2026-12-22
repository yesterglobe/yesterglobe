# 1. Records are made of components

**Status:** accepted

## Context

The atlas starts with borders and battles and should later show things nobody has planned yet. A
schema per type of event would need a change in every layer for each new idea.

## Decision

A record has an identity and a set of components. Components are defined once in
`packages/format`. The store and the API pass them through without looking inside. Unknown names are
rejected unless they start with `x-`.

## Consequences

- A new dimension touches the format and one visual layer.
- A typo in a component name is an error, not silent data loss.
- Rules across components ("a battle needs a place") cannot live in the type. They are listed in
  `data/ontology/kinds.json` and checked by the compiler.
