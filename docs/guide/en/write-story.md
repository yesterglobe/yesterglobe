---

title: Write a guided story for the atlas
description: Guided stories combine text, map and voice. How to plan the steps, choose time and view, and have the text read aloud.
group: contribute
order: 3
---

# Write a story

A story leads through time and space. In each step the globe flies to a place, time moves on a little, and a voice reads aloud.

## Before you begin

A story is only as good as the events it rests on. If they are missing, [add them first](add-event.md). Tell us about your idea in the [discussions](https://github.com/yesterglobe/yesterglobe/discussions), so that two people do not write the same thing.

## How it is built

All steps are in one file in the folder `stories` of the topic. A step looks like this:

```json
{
  "time": { "start": "1939-09-01", "end": "1939-09-06" },
  "seconds": 12,
  "view": { "center": [19.5, 51.8], "zoom": 5.4, "pitch": 30 },
  "focus": "ww2:invasion-of-poland",
  "heading": { "de": "Der Angriff", "en": "The attack" },
  "text": { "de": "Am 1. September …", "en": "On 1 September …" }
}
```

| Field     | Meaning                                                          |
| --------- | ---------------------------------------------------------------- |
| `time`    | This period passes while the step is on screen.                  |
| `seconds` | It takes at least this long. The voice gets more if it needs it. |
| `view`    | Centre, zoom and tilt of the map.                                |
| `focus`   | An event that is highlighted.                                    |
| `layers`  | What is shown, if it should not be everything.                   |

The easiest way to find a view is the atlas itself. Set it up there and read the numbers from the address: `at=51.80,19.50,5.40` means latitude, longitude and zoom. In the file the longitude comes first.

## Telling it well

- Five to fifteen steps, each with one thought.
- Write for the ear: short sentences, few numbers, no brackets.
- Say what can be seen on the map while you speak.
- Here too every fact has a source.

## The voice

Every sentence is a recording of its own. If a sentence changes, only this one is spoken again. You do not have to record anything, we do that. If you want to do it yourself, [CONTRIBUTING.md](../../../CONTRIBUTING.md#record-a-story) explains the setup.

If a name sounds wrong, its pronunciation can be set in phonetic script in `data/voice/voices.json`.
