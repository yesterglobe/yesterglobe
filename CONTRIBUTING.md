# Contributing

New here? The [guides](docs/guide/en/index.md) show every way to take part step by step, also
[in German](docs/guide/de/index.md). This page is the short version with all rules.

You do not need to program to improve the atlas. History lives in `data/datasets`, one JSON file per
event.

## Correct something

Not a developer? Fill in the
[correction form](https://github.com/yesterglobe/yesterglobe/issues/new?template=correction.yml), that is enough.
To change it yourself:

1. Find the file. The web app shows the id of every record in its address, for example
   `r=ww2:battle-of-wizna`, and the file has the same name.
2. Change the value and add or replace the source that supports it.
3. Run `npm run data:validate`. It names the file and the field if something is wrong.
4. Open a pull request.

Imported events (`world-events`) are overwritten by the next import. Put corrections for them into
`corrections.json` in the same folder, with a reason.

## Add something

Copy a similar file and change it. Editors that know JSON Schema complete the fields if the file
starts with `"$schema": "../../../schema/record.schema.json"`. The [data format](docs/data-format.md)
explains every part.

## Rules for content

- **Every curated record needs a source** that a reader can open. Prefer research literature and
  archives; Wikipedia is a start, not the goal.
- **Write your own words.** Do not copy sentences from sources.
- **Say what is uncertain.** Use `confidence` and `note`, give ranges for numbers, and write `1450~`
  if the year is approximate.
- **German and English are required**, other languages are welcome.
- **Name victims as people and crimes as crimes.** No glorification, no euphemisms from the time
  without marking them.
- **No looks in the data.** Colours, icons and animations belong to `data/presentation`.
- Pictures must be on Wikimedia Commons under a free licence that also allows commercial use.

## Change the code

`npm run check` runs lint, types, tests and data validation. `npm run test:e2e` drives the app in a
browser. Decisions that shape more than one package get a short record in `docs/adr`.

`main` is protected. Work on a branch or in a fork and open a pull request; the same checks run there.

## Record a story

Stories are read by an artificial voice, one file per sentence in `data/voice`. If you change the text of a
story, you do not have to record anything: `npm run check` warns about sentences without a recording, and we
add it. To do it yourself you need Python, [ffmpeg](https://ffmpeg.org) and Piper:

```sh
python3 -m venv .cache/piper
.cache/piper/bin/pip install piper-tts==1.9.2
PIPER_PYTHON=.cache/piper/bin/python npm run data:voice
```

The first run downloads two voices, about 180 MB. Listen to the new files before you commit them. If a name
sounds wrong, correct it under `names` in `data/voice/voices.json` and run the command again.

## Licence and conduct

Code you contribute is under the [MIT licence](LICENSE), curated data under
[CC BY 4.0](data/LICENSE.md). You keep the copyright. Everyone here follows the
[Code of Conduct](CODE_OF_CONDUCT.md), and [Governance](GOVERNANCE.md) says how decisions are made.
