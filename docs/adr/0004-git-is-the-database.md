# 4. Git is the source, SQLite is a product

**Status:** accepted

## Context

Data should be correctable by anyone, with review and history. It should also be fast to query by
space, time and text.

## Decision

The files in `data/` are the truth. The compiler writes a SQLite database that the API opens
read-only. There is no way to write through the API. Access goes through the `AtlasStore` interface.

## Consequences

- Every change has an author, a reason and a review.
- Deploying is copying a folder, and going back is copying the previous one.
- An editor in the browser would create pull requests instead of writing to a database.
- If the data outgrows one file, a PostGIS store can take over behind the same interface.
