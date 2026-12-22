# 9. A recording belongs to its sentence

**Status:** accepted

## Context

The stories should be heard, in the same voice for everyone, without a key and without asking another
service. Texts will be corrected all the time, by people who cannot record anything. A recording of a
whole page would then say something else than the page, and nobody would notice.

## Decision

- Every sentence is one file in `data/voice`. Its name is a hash of all that can be heard: the voice, its
  pace and the words, with names in the phonetic alphabet.
- `packages/speech` decides what is said. The compiler and the app use the same code, so both agree on
  where a sentence begins.
- The recordings are made with [Piper](https://github.com/OHF-Voice/piper1-gpl) before a commit, not during the
  build. Piper is under the GPL and needs Python, so it is a tool that is called from outside.
- Only voices whose recordings are free, down to the voice they were trained on.

## Consequences

- A changed sentence can never play an old recording. It has none until someone records it; the check says so,
  and until then a voice of the device steps in.
- Correcting how a name is said records only the sentences it occurs in.
- Git keeps old recordings in its history. A story takes about 2 MB per language.
- Words are highlighted at the pace of the sentence, not at the exact moment they are said.
