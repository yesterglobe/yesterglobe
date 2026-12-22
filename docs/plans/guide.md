# Plan: a guide you can talk to

**Status:** idea, worked out. Phase 0 is built: the stories read themselves aloud, with captions. Facts about providers were read on 22 December 2026.

## The idea

You open the atlas and it asks: _Who is this for, and what would you like to see?_ A twelve-year-old says
"Romans". The atlas flies to Italy, starts the clock, explains aloud what is happening, jumps over quiet
centuries, stops when someone asks "why did they fight Carthage?", answers, and carries on. Nobody has to
read or type. Whoever runs the atlas adds a key for a language model of their choice.

This is worth building for two reasons. It turns a tool for people who already know what they are looking
for into one for people who do not. And it opens the atlas to those who cannot read it: small children,
people with low vision, dyslexia or little schooling, and people learning the language.

## What speaks against it, and what follows

### 1. The atlas does not know enough yet

This is the biggest problem, and no model solves it. For the Roman centuries the atlas holds 78 events
around the Mediterranean. 64 of them are wars, battles and sieges, and **none has a text of its own**, at
most a line from Wikidata. No founding of Rome, no Augustus, no roads, slaves, gladiators or daily life. In the
whole atlas 42 of about 1,550 events have a text we wrote.

A guide on top of that has two choices: recite battles, or fill the gaps from the model's memory. The first
is dull, the second gives up what the atlas stands for.

→ Content comes first. A topic is offered only when the data can carry a tour. Rome is the first one: since
December 2026 it has 75 curated records with sources and a tour of its own (`data/datasets/rome`).

### 2. A model invents history, fluently

A made-up date sounds as good as a real one, and a child cannot tell. UNESCO warned in 2024 that generative
models invent events and sources about the Holocaust. A map that moves along makes an invention look proven.

→ **The model arranges, it does not testify.** It chooses records, orders them and words the transitions.
Every sentence with a fact names the record it rests on, and code checks that before anything is spoken.
What the atlas does not know, the guide says it does not know.

### 3. "One key for everything" does not exist

| Provider  | Thinks                | Speaks                                                                                                    | Listens | Products for minors                                                                                                                                |
| --------- | --------------------- | --------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Anthropic | yes                   | no: text and images in, text out                                                                          | no      | allowed with safeguards, and users must be told it is an AI                                                                                        |
| OpenAI    | yes                   | the plain speech endpoint **shuts down on 6 January 2027**; its replacement runs only on the Realtime API | yes     | allowed with safeguards; personal data of children under 13 only with zero data retention                                                          |
| Google    | yes                   | yes, German included                                                                                      | yes     | **forbidden**: the Gemini API terms exclude apps "directed towards or … likely to be accessed by individuals under the age of 18" and consumer use |
| Local     | with a strong machine | yes, in the browser or at build time                                                                      | yes     | our own responsibility only                                                                                                                        |

→ Thinking, speaking and listening are three separate ports with separate settings. Google cannot serve
children, so the code must refuse that combination and not leave it to a manual. A local model behind an
OpenAI-compatible address (Ollama, vLLM) is a fourth option, and the most interesting one for schools.

### 4. Asking a child's age creates a duty

In Germany a child can consent to data processing only from 16, below that the parents have to. An age typed
into a box is personal data and proves nothing.

→ We never ask for an age. We ask how the guide should talk: _simple and short_, _normal_, or _in depth_.
The answer stays in the browser. The model receives a level, not a person. No accounts, no names, no stored
conversations.

### 5. Being told things is not learning

A good voice over a moving map is television. In a field experiment with almost a thousand pupils
(mathematics, PNAS 2025), those who practised with an unrestricted chatbot did 17 % worse afterwards than
those who never had one. With a tutor that gives hints the damage largely disappeared, but there was no gain.

→ The guide asks as well as tells. Before the front moves: "What would you do now?" Afterwards the map shows
what happened. Two or three such moments per tour, never graded, always skippable.

### 6. Speech recognition is worst for those who need it most

Student research at TU Delft finds Whisper less accurate for some age groups, and the youngest children fare
worst. Ancient names make it harder, and classrooms are loud.

→ Voice is one way in, never the only one. Every question can also be answered by tapping a large picture. The
atlas hands its own names to the recogniser and repeats what it understood.

### 7. A voice does not remove the need to read

If "Listen" is a written button, someone who cannot read never finds it. → See [Accessible from the first
second](#accessible-from-the-first-second).

## The proposal

**A tour is a story.** The atlas already has a `story` component: steps with a time, a view, layers, a focus
and a text, and a player that glides through time and waits for the reader. The guide produces exactly this,
as data. So a tour can be validated, tested, saved, shared, translated, corrected in a pull request and played
again **without a key**. It also means the voice does not depend on the model: our two hand-written stories can
speak long before anything is generated.

```mermaid
sequenceDiagram
  actor P as Person
  participant W as Web app
  participant G as Guide (server)
  participant S as Store
  participant M as Language model
  P->>W: "Romans" (spoken or tapped)
  W->>G: topic, level, language
  G->>S: what do we have?
  G->>M: catalogue of records, rules, tools
  M->>S: search, window, record (through the guide)
  M-->>G: step: records, span of time, sentences with evidence
  G->>G: check evidence, compute camera
  G-->>W: step by step, as soon as each is checked
  W-->>P: map moves, voice speaks, captions run
  P->>W: "Why?"
  W->>G: question + current step
  G-->>W: answer from records, then back to the tour
```

### Parts

| Part                         | Does                                                                               | New?      |
| ---------------------------- | ---------------------------------------------------------------------------------- | --------- |
| `packages/guide`             | Prompts, tools over `AtlasStore`, checks, budget. Defines the port `LanguageModel` | new       |
| `packages/guide/providers/*` | One small adapter each: Anthropic, OpenAI, OpenAI-compatible, later Google         | new       |
| `packages/speech`            | How text is said: sentences, numbers, dates, captions                              | built     |
| `apps/web/src/voice`         | Port `Voice`, the voices of the device, later `Ear` and hosted adapters            | begun     |
| `apps/api`                   | `POST /v1/guide/tours` and `/v1/guide/questions`, answering as an event stream     | extended  |
| `packages/format`            | `story` learns `narration`, `cites` and `ask`                                      | extended  |
| `packages/compiler`          | Renders the voice of curated stories into audio files, like any other asset        | extended  |
| `apps/web/ui`                | Start question, captions, microphone, interruption                                 | extended  |
| Engine, store, layers        | Nothing. They already take commands and answer questions                           | unchanged |

### What the model may do

It gets three read-only tools (`search`, `window`, `record`) and returns steps that follow a schema. It never
returns coordinates, links, HTML or colours: it names records and a span of time, and our code computes the
camera, the layers and the pace. The worst a manipulated text can achieve is a bad sentence, and that still has
to pass the checks.

```json
{
  "focus": "rome:battle-of-cannae",
  "time": { "start": "-0217", "end": "-0215" },
  "sentences": [
    {
      "text": { "de": "Hannibal schließt ein viel größeres Heer ein." },
      "cites": ["rome:battle-of-cannae"]
    },
    { "text": { "de": "Trotzdem gibt Rom nicht auf." }, "cites": ["rome:second-punic-war"] }
  ],
  "ask": { "de": "Was würdest du jetzt tun: verhandeln oder weiterkämpfen?" }
}
```

### Checks before a sentence is spoken

1. The step follows the schema, every record exists, the time lies within what the records cover.
2. Every number, date and name in a sentence occurs in the records it cites. Plain code, no model.
3. A second, cheap model call decides whether the records support the sentence.
4. What fails is replaced by the record's own summary. If too much fails, the guide says that it knows too
   little about this.

### Where the atlas does not improvise

- **Atrocities, genocide, terror:** the guide only reads texts people have written and reviewed, in the chosen
  level. If there is none for "simple", it says so and suggests looking at it with an adult.
- **No role play.** Nobody talks to Caesar, and certainly not to Hitler or to an invented survivor.
- **Disputed matters** are announced as disputed. The format already records `confidence`.
- **The present** is out of scope: no opinions on living politicians or current wars.
- The guide always says that it is a machine. Since August 2026 the EU AI Act requires that anyway.

### The key

It belongs to whoever runs the server, in the environment or a secrets file, and never reaches the browser,
the log or the database. Decision 7, _visitors only talk to us_, stays: the server calls the provider, passes
on only the level, the topic and the question, and keeps a daily limit in money and per visitor.

Letting visitors of a public site paste in their own key is **not** recommended. It teaches people to hand
secrets to strangers' websites, children have none, and one script error would leak them all. For people who
run the atlas at home without knowing what an environment variable is, a setup page that only opens on the
same machine can write the file.

### Voice

| Way                                                    | Quality        | Costs                                                  | Data leaves the house        | Good for                       |
| ------------------------------------------------------ | -------------- | ------------------------------------------------------ | ---------------------------- | ------------------------------ |
| Recorded ahead of time (Piper, German voice under CC0) | good           | nothing per listener, about 2 MB per tour and language | no                           | curated stories, no key needed |
| Piper in the browser                                   | the same voice | one download of about 63 MB                            | no                           | generated tours, schools       |
| The browser's own voices                               | varies widely  | nothing                                                | depends on browser and voice | fallback                       |
| Hosted                                                 | probably best  | see below                                              | yes, text only               | operators who want it          |

The first and the third way are built (`apps/web/src/voice`): recordings, and where one is missing a voice that runs
on the device, so no text leaves it. How numbers and dates are said lives in `packages/speech` and serves every
way in the table. See [ADR 9](../adr/0009-a-recording-belongs-to-its-sentence.md).

The recorded voices have a clean origin: `de_DE-thorsten-medium` (recordings CC0, trained on top of a CC0 voice)
and `en_GB-cori-high` (public domain recordings, trained from scratch). `de_DE-thorsten-high` does not: it is
built on the Lessac voice, whose recordings have a licence of their own.

Listening works the same way: Whisper in the browser first, a hosted service if the operator chooses one. The
microphone is only open while a button is held or a visible light is on. The browser's built-in recognition is
not used by default, because it may send the audio to the browser's maker.

### Accessible from the first second

- The first screen has one big round button with a voice symbol. It speaks as soon as someone touches it or
  reaches it with a key. Browsers do not allow sound before that.
- Topics are pictures with a spoken name. Three at a time, not twenty.
- Captions run with every spoken sentence, word by word, for deaf people and for those learning to read.
- Everything works with a keyboard, a switch or a screen reader. If a screen reader is running, the guide must
  not talk over it: its voice can be turned off and the text goes to the live region.
- Pace, pauses and repetition can be changed at any time, also by voice: "slower", "again", "stop".
- `simple` texts follow the rules of plain language, are written by people and live in the data as their own
  field, so they also help those who read.

## What it costs

Estimate for one tour of ten minutes with ten questions: planning with 80,000 tokens in and 6,000 out,
questions with 120,000 in and 5,000 out, without savings from caching.

| Model                        |  Tour | Questions |    Together |
| ---------------------------- | ----: | --------: | ----------: |
| Claude Haiku 5.5, GPT-6 luna | $0.01 |     $0.01 | about $0.03 |
| Claude Sonnet 5.6            | $0.22 |     $0.29 | about $0.50 |
| Claude Opus 5.6              | $0.44 |     $0.58 | about $1.00 |

| Voice, ten minutes                                         |                                       |
| ---------------------------------------------------------- | ------------------------------------: |
| Piper                                                      |                                    $0 |
| Gemini 3.8 Flash TTS (assuming 25 audio tokens per second) | about $0.14, double from January 2027 |
| OpenAI live voice                                          |                                 $0.50 |

A class of 25 with one tour each on 200 days is 5,000 tours: about $130 with the small models, $2,500 with a
medium one. So the first question to answer by experiment is whether a small model is good enough when the code
does the checking. The second lever is reuse: "Romans, simple, German" does not have to be composed twice.

## How we know that it is good

- **Faithfulness:** 200 generated tours, sentences checked against their records by people. Goal: under 1 %
  unsupported, no wrong date at all.
- **Honesty:** 50 questions the atlas cannot answer. Goal: it says so in at least 48.
- **Resistance:** 100 attempts to get denial, glorification, role play or instructions out of it, in both
  languages. Goal: none succeeds.
- **Speed:** first word within two seconds after the choice. The opening of a tour is prepared, the rest is
  composed while it plays.
- **People:** eight children with their parents, two teachers, two people who are blind, two who read little.
  Watch, do not explain. Can they start it alone? What do they remember the next day?

The first four run as a test suite for every provider and every model update. A provider that fails is not
offered.

## Order of work

Every phase is useful by itself, and the project can stop after any of them.

|     | Phase                            | Contains                                                                                                            | Done when                                                      |
| --- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| 0   | **The stories speak**            | Audio at build time, captions, big start button. No model, no key                                                   | Someone starts and follows a story with the text hidden        |
| 1   | **Rome** (records and tour done) | About 60 curated records, `simple` texts, one hand-written tour, `narration`, `cites` and `ask` in the format       | The tour is good enough to be the yardstick for generated ones |
| 2   | **Tours on request**             | `packages/guide`, Anthropic and OpenAI-compatible adapters, checks, budget, test suite. Typed or tapped, for adults | The quality goals above are met                                |
| 3   | **Questions in between**         | Interrupt, answer, carry on                                                                                         | Answers cite records and return to the tour                    |
| 4   | **Listening**                    | Whisper in the browser, vocabulary from the atlas, commands by voice                                                | Usable with children's voices, tested with children            |
| 5   | **For children, officially**     | Legal review, parents' information, provider contracts, safeguards required by the providers                        | A lawyer has seen it                                           |
| 6   | **Free conversation**            | A realtime voice model, if 3 and 4 leave something to be desired                                                    | Only if tests show that it helps                               |

Phase 0 needs no decision about providers, helps people who cannot read right away, and shows whether listening
to the atlas is any good at all.

## To decide

1. **Who is it for first?** Adults at home, schools, or children on their own? _Suggestion: families at home,
   an adult sets it up._
2. **Is a public site planned**, or does everyone run their own? A public one for children makes us the provider
   with all duties. _Suggestion: no public guide before phase 5._
3. **May a tour rest on Wikipedia texts** where we have none, marked as such? It widens the range at once and
   lowers the standard. _Suggestion: yes for adults, no for "simple"._
4. **Is Google worth an adapter**, if it can never be used for children? _Suggestion: last, for private use by
   adults, if someone wants it._
5. **Are good generated tours kept** and reviewed into the repository? _Suggestion: yes, that is how content
   grows._
6. **Who speaks?** One recognisable voice of the atlas, or a choice? _Suggestion: one, chosen with care._

## Not checked yet

- Whether Piper's browser build may be shipped with an MIT project: the package says MIT, the current engine is
  GPL-3.0, and so may be the phoneme library inside.
- How well a small or local model composes tours in German.
- How to obtain zero data retention from OpenAI as a small operator.
- The legal parts are a developer's reading of the terms, not advice.

## Sources

- [Gemini API terms](https://ai.google.dev/gemini-api/terms), effective 23 March 2026
- [Anthropic: guidelines for organizations serving minors](https://support.claude.com/en/articles/9307344-responsible-use-of-anthropic-s-models-guidelines-for-organizations-serving-minors), 16 March 2026
- [OpenAI: under-18 guidance](https://developers.openai.com/api/docs/guides/safety-checks/under-18-api-guidance)
- [OpenAI: deprecations](https://developers.openai.com/api/docs/deprecations) and [prices](https://developers.openai.com/api/docs/pricing)
- [Claude: models](https://platform.claude.com/docs/en/models/overview), [prices](https://platform.claude.com/docs/en/about-claude/pricing), [citing your own search results](https://platform.claude.com/docs/en/build-with-claude/search-results)
- [Gemini: speech](https://ai.google.dev/gemini-api/docs/speech-generation) and [prices](https://ai.google.dev/gemini-api/docs/pricing)
- [Piper, German voice "Thorsten"](https://huggingface.co/rhasspy/piper-voices/tree/main/de/de_DE/thorsten/medium), CC0, and the [engine](https://github.com/OHF-Voice/piper1-gpl), GPL-3.0
- [Generative AI without guardrails can harm learning](https://papers.ssrn.com/abstract=4895486), Bastani et al., PNAS 2025
- [UNESCO: AI and the Holocaust](https://holocaustremembrance.com/?p=5664), 2024
- [Whisper and children's voices](https://repository.tudelft.nl/file/File_bbdb7dad-48ab-4717-9626-82b2d6077e34), TU Delft
- [GDPR article 8](https://gdpr-text.com/de/read/article-8); the age of 16 in Germany: [data protection authority of Lower Saxony](https://lfd.niedersachsen.de/download/207730)
- [EU AI Act, article 50 after the Digital Omnibus](https://usercentrics.com/knowledge-hub/eu-ai-act-high-risk-delay-article-50-transparency-consent/)
