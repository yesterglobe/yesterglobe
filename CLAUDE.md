# Yesterglobe

An open atlas of world history: a globe, a timeline and every moment in between. The product is the data in
`data/`, plain JSON that anyone can correct. The app is one reader of it.

This file holds what you need in every session. The rest is written down once, elsewhere. Read it before you
work on that part:

- [docs/architecture.md](docs/architecture.md): the parts, what each may know, how to extend them
- [docs/data-format.md](docs/data-format.md): records, dates, components
- [docs/guide](docs/guide/en/index.md): guides for people who take part, also pages of the site
- [CONTRIBUTING.md](CONTRIBUTING.md): rules for content, recording a story
- [docs/hosting.md](docs/hosting.md): the image, the server, legal notice and privacy
- [docs/adr](docs/adr): why it is built this way. Do not undo a decision without a new record
- [docs/roadmap.md](docs/roadmap.md): what could come next

## Commands

Node 24. There is no build step for packages, Node runs the TypeScript files directly.

```sh
npm install
npm run data:build                       # data/ → build/atlas, the first run downloads base data
npm run dev                              # app on :5180, API on :4180; restarts itself after data:build
npm run check                            # lint, types, unit tests, data. Must pass before a pull request
npm run format                           # fixes formatting, also of JSON and Markdown
npm run data:validate                    # data only, takes a second
npm run pictures                         # preview pictures of the site, needs `npm start` running

npx vitest run packages/speech           # one folder
npx vitest run packages/speech -t "BCE"  # one test

npm run build && npm run test:e2e        # browser tests, takes minutes
npx playwright test -g "phone"           # one of them
```

- The browser tests drive the **production build** on port 4190. Without a fresh `npm run build` they test old
  code. They run in German, so they look for German labels.
- They need `npx playwright install chromium`, or `CHROMIUM=/path/to/chrome` for an installed one.
- The dev server shows changed data only after `npm run data:build`.

## Where things are

| Path                  | What                                                  | May use                                             |
| --------------------- | ----------------------------------------------------- | --------------------------------------------------- |
| `packages/chronology` | Dates, calendars, precision                           | nothing                                             |
| `packages/format`     | Zod schemas, the only definition of the data          | chronology                                          |
| `packages/speech`     | Written text → spoken text                            | chronology                                          |
| `packages/store`      | `AtlasStore` and its SQLite version                   | chronology, format                                  |
| `packages/compiler`   | Check, derive, pack, import. The command line `atlas` | all packages                                        |
| `apps/api`            | Read-only HTTP, cache for other services              | chronology, format, store, site                     |
| `apps/web/src/engine` | Clock, camera, WebGL layers. No React                 | chronology, format                                  |
| `apps/web/src/ui`     | React, texts in `i18n.ts`, all styles in `style.css`  | engine, voice, chronology, format, speech. No WebGL |
| `apps/web/src/voice`  | Reading stories aloud                                 | chronology, speech                                  |
| `apps/site`           | Pages to read, for search engines and models          | chronology, format, store                           |
| `deploy`              | Docker Compose, Caddy and the setup of a server       |                                                     |
| `data/datasets`       | One folder per dataset, one JSON file per record      |                                                     |

Generated, never edit by hand:

| File                                                                | Comes from                                                | Change instead             |
| ------------------------------------------------------------------- | --------------------------------------------------------- | -------------------------- |
| `data/schema/*`                                                     | `npm run data:schema`                                     | `packages/format`          |
| `data/datasets/world-events/events.ndjson`                          | `npm run atlas -- import events`                          | `corrections.json` there   |
| `data/datasets/borders-world/names.wikidata.json`                   | `npm run atlas -- import names`                           | `names.json` there         |
| `data/datasets/borders-{europe-1936,united-states}/borders.geojson` | `npm run atlas -- import borders <id>`                    | `import.json` there        |
| `data/datasets/lands-united-states/lands.geojson`                   | `npm run atlas -- import lands`                           | `import.json` there        |
| `data/datasets/lands-early-europe/lands.geojson`                    | `npm run atlas -- import peoples lands-early-europe`      | `import.json` there        |
| `data/datasets/borders-pacific-islands/borders.geojson`             | `npm run atlas -- import islands borders-pacific-islands` | `import.json` there        |
| `data/datasets/borders-ocean-islands/borders.geojson`               | `npm run atlas -- import islands borders-ocean-islands`   | `import.json` there        |
| `data/datasets/berlin-wall/ground.geojson`                          | `npm run atlas -- import ground berlin-wall`              | `import.json` there        |
| `data/datasets/moon-landing/sky.json`                               | `npm run atlas -- import sky moon-landing`                | the `x-voyage` record      |
| `data/voice/**/*.mp3`                                               | `npm run data:voice`                                      | the text, or `voices.json` |
| `apps/site/public/share/*`, `scene-*`, `globe.webp`, `front.jpg`    | `npm run pictures`                                        | `scripts/pictures.ts`      |
| `build/`, `.cache/`                                                 | any build                                                 | nothing, both are ignored  |

Imports ask other people's servers for a lot. Run one only if the task is about it.

## Working on data

This is a history project. A wrong fact that looks right is the worst bug it can have.

- **Never write a fact, number, date, quotation, link or file name from memory.** Open the source, find the
  passage, then cite it with a `url` and a `locator`. If you cannot open it, do not cite it, and say so.
- Check that pictures exist on Wikimedia Commons and copy author and licence from there. The licence must allow
  commercial use. A painting made centuries later is labelled as such in the caption.
- Where sources disagree, keep the range or name both sides. Use `confidence`, `note` and `low`/`high`.
- Own words, German **and** English, short sentences, no jargon. Both languages say the same.
- Victims are people and crimes are crimes. Terms of perpetrators are marked as such.
- Nothing about looks in `data/datasets`. Colours and icons belong to `data/presentation`.

What goes wrong easily:

- There is a year 0: 44 BCE is `-0043`, 753 BCE is `-0752`. English texts write "BCE".
- Positions are `[longitude, latitude]`.
- Ids are global and never change. Look for an existing actor (`state:…`) before you add one.
- `links.wikidata` makes a curated record replace the imported one about the same thing. Leave it out and the
  event may appear twice. A wrong id hides something else.
- With that id, the title in `links.wikipedia` becomes a second name of the event on its page and in search results.
  Is it a word of the perpetrators, or is the article about more than the event? Then add it to `NOT_OURS` in
  `apps/site/src/names.ts`.
- `salience` 5 is for events that changed the world. Compare with similar records before you choose.

To add a

- **record**: copy a similar file, keep `$schema`, name the file like the id without its prefix.
- **dataset**: a folder with `dataset.json`, found automatically. Add it to the tables in `README.md` and
  `data/LICENSE.md`.
- **kind**: `data/ontology/kinds.json` and `data/presentation/presentation.json`. A new `glyph` is drawn in
  `apps/web/src/ui/icons.tsx`.
- **component**: `packages/format/src/components`, with descriptions, then `npm run data:schema`. Nothing else
  notices a forgotten schema. The store and the API need no change.

### Stories

Every sentence of a story is one recording, named after its words
([ADR 9](docs/adr/0009-a-recording-belongs-to-its-sentence.md)). After a change to a text, `data:validate` warns
until the sentence is recorded, and a voice of the device reads it. If you cannot record it, ask for the
recording in the pull request.

A new story also needs pictures for its page and for sharing: add its scene to `STORIES` in
`scripts/pictures.ts`, then `npm run pictures -- story-ww2-… scene-ww2-…`.

## Working on pages

The site has a page for everything we wrote, see [ADR 10](docs/adr/0010-pages-from-the-same-records.md).

- A curated record gets its page, its place in the sitemap and in `llms.txt` by itself. Only what has a text of
  its own is offered to search engines.
- Guides are Markdown in `docs/guide/de` and `docs/guide/en`, with the same file names. `title` and
  `description` at the top are what a search result shows: at most about 60 and 160 characters, in the words
  people search for.
- An address that was once public keeps working. If a page moves, the old address leads to the new one.
- Every page needs a picture for previews. It works as a square too, because WhatsApp cuts it, and is smaller
  than 300 KB.
- No text only for search engines, no hidden words, no claims we cannot prove.

## Working on code

- TypeScript that Node can strip: no `enum`, no `namespace`, no parameter properties. Relative imports end in
  `.ts` or `.tsx`, types come in with `import type`.
- `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` are on. Handle the missing case instead of `!`,
  `any` or a cast.
- Named exports. Comments are short sentences that say why, not what.
- **The browser talks to our API only**, never to another service, not even for a font
  ([ADR 7](docs/adr/0007-visitors-only-talk-to-us.md)). The browser tests fail on any other request.
- What the site stores about visitors is promised in `apps/api/src/legal.ts`: nothing. A cookie, a log or a new
  entry in `localStorage` changes that text too.
- Every text in the interface is in `i18n.ts`, in both languages. A missing one is a type error.
- A layer reads components and draws them. It does not know other layers or the interface. `Frame.still` means
  that the visitor wants less motion.
- History before our era has negative years. Test date code with them, `%` and string slices break there.
- Dependencies are few on purpose. Prefer a few lines of our own, and ask before you add one.
- Tests lie next to the code as `*.test.ts`, and their names are sentences. A fixed bug gets a test that failed
  before.

Look at visible changes in a browser, on a narrow screen too. Tests do not see a label that covers another.

## Git and pull requests

- `main` is protected. Work on a branch or a fork, and let the checks pass.
- Commit messages are in English: what changes for the reader or the user in the first line, as an instruction
  ("Give the stories a voice of their own"), the reasons below it. No prefixes such as `feat:`.
- One topic per pull request. Fill in the template, sources included, and say what you did not check.
- Changes to the data format stay open for seven days ([GOVERNANCE.md](GOVERNANCE.md)). A decision that shapes
  more than one package gets a short record in `docs/adr`.
- Everything here is public: no keys, no private data, no paths of your own machine.
- Keep the docs true. If a change makes a sentence in `docs/`, `README.md` or this file wrong, correct it in the
  same pull request.
