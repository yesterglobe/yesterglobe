# 6. Dates as people write them

**Status:** accepted

## Context

ISO 8601 counts Gregorian dates backwards for ever. By that rule the battle of Hastings was on
20 October 1066, which no book says. Many dates are known only to the year or the century.

## Decision

Text dates follow EDTF. Before 15 October 1582 they are read and shown as Julian dates. Inside the
program a moment is a number of days since 1970, and a date is the interval of moments its text
allows. The precision travels with the record, and the interface never shows more than it.

## Consequences

- Records can be compared with books directly.
- "722" stays "722" and does not become 1 January 722.
- EDTF tools read our early dates as Gregorian. This is the one deviation from the standard.
