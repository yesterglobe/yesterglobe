# 7. Visitors only talk to us

**Status:** accepted

## Context

Pictures, article summaries and terrain come from other services. Loading them directly would tell
those services who reads about what, and the atlas would break when one of them changes.

## Decision

The API fetches them, checks that a picture has a free licence, and keeps a copy. It only fetches files
that a record names, so it cannot be used as an open proxy. Fonts are part of the app.

## Consequences

- No consent banner is needed for third parties.
- The server needs outgoing access and some disk space.
- If an upstream is down, the atlas works without that picture. If it asks for a pause, we keep it.
