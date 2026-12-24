# 10. Pages from the same records

**Status:** accepted

## Context

The atlas was one screen behind one address. Everything after `#` stays in the browser, so a search engine saw
an empty page, a messenger showed no preview, and a language model could cite nothing. People who wanted to
help found their way only through the repository.

Three groups have to find the same knowledge: people who search, services that index, and models that read.

## Decision

- `apps/site` writes a page for every curated event and story, for topics, datasets, chosen years and the
  guides in `docs/guide`. It uses the store, like the API. There is no second copy of any text.
- Pages are HTML from the server, in German and English, each with its twin named in the head. They need no
  script. Maps are SVG, drawn from the borders of that day.
- Every page is also Markdown at the same address with `.md`. `llms.txt` lists them, `openapi.json` describes
  the data. `/mcp` answers assistants in the Model Context Protocol, without sessions, keys or a package for it.
- The app moves to `/atlas`. Old links to `/#…` lead there.
- **Imported events get no page.** They have a title and a date and nothing to read. 1,400 of them would hide
  what is worth reading, and search engines rightly treat such pages as spam. Curated events with only a
  sentence have a page but ask not to be indexed. Every year has a page on request. Listed are years people
  look for and those with at least two events of our own.
- The site has its own small layout code instead of a framework or a documentation tool. The pages have to know
  the records, and none of the tools does.

## Consequences

- A corrected date is corrected everywhere at once, on the globe, on its page and for machines.
- A new record or guide appears in the sitemap and in `llms.txt` by itself.
- The API process also renders pages. A year takes about 30 milliseconds, everything else less than ten.
- `e2e/site.spec.ts` walks through all pages and fails on a dead link, a missing translation or a preview that
  is too large.
- The preview pictures are committed files. When the globe looks different, someone has to run
  `npm run pictures`.
