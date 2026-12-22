---

title: Develop: structure, setup and tests of the open source atlas
description: Run Yesterglobe on your own computer, understand its structure and open your first pull request. TypeScript, WebGL, MapLibre, SQLite and Node 24.
group: contribute
order: 5
---

# Develop

You need [Node.js](https://nodejs.org) 24 and Git. You need no database and no keys for other services.

## Your own atlas in five minutes

```sh
git clone https://github.com/yesterglobe/yesterglobe.git
cd yesterglobe
npm install
npm run data:build
npm run dev
```

Then everything runs on `http://localhost:5180`: the home page at `/`, the globe at `/atlas`. The first build downloads map data and takes a little longer.

After a change to the data run `npm run data:build` again. The running atlas picks it up by itself.

## How it all fits together

```
data/            history: JSON, written by people
  ↓  packages/compiler   checks, computes, packs
build/atlas      a SQLite database and finished files
  ↓  packages/store      answers questions: what happened when and where?
apps/api         hands out data, read-only
apps/site        pages to read, including this one
apps/web         the globe: engine draws with WebGL, ui is React
```

The data is the actual work. The globe is just one reader of it. The [architecture](../../architecture.md) and the [decisions](../../adr/0001-records-made-of-components.md) explain why.

| I want to …                       | Then look here                                               |
| --------------------------------- | ------------------------------------------------------------ |
| draw something on the globe       | `apps/web/src/engine/layers`                                 |
| change the controls               | `apps/web/src/ui`, texts in `i18n.ts`                        |
| improve a page to read            | `apps/site/src/pages`                                        |
| improve a guide                   | `docs/guide`, in both languages                              |
| introduce a new kind of statement | `packages/format/src/components`, then `npm run data:schema` |
| introduce a new kind of event     | `data/ontology/kinds.json` and `data/presentation`           |

## Checks

```sh
npm run check                       # style, types, tests and data
npm run format                      # puts the formatting in order
npm run build && npm run test:e2e   # tests in the browser, takes a few minutes
```

`npm run check` has to pass before you open a pull request. For the tests in the browser run `npx playwright install chromium` once.

## A few rules

- **The browser talks to our server only.** No foreign fonts, scripts or counters.
- **Few dependencies.** A few lines of our own are better than a package. Ask before you add one.
- **Both languages.** Every text of the interface is there in German and English. If one is missing, the compiler says so.
- **Years before our era are negative.** Test code for dates with them too.
- **A fixed bug gets a test** that failed before.

The full rules are in [CLAUDE.md](../../../CLAUDE.md). They apply to people and AI tools alike.

## Your first pull request

1. Pick something small, for example a [good first issue](https://github.com/yesterglobe/yesterglobe/labels/good%20first%20issue).
2. Work on a branch or a fork. `main` is protected.
3. Say in the first sentence what changes for readers or users.
4. One topic per pull request. That is quicker to review.

It is better to talk about larger changes in the [discussions](https://github.com/yesterglobe/yesterglobe/discussions) first. Changes to the data format stay open for at least seven days, because everybody's data depends on it.
