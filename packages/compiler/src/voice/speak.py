"""Records sentences with Piper. Gets one job as JSON on stdin, see record.ts."""

import io
import json
import subprocess
import sys
import wave

import numpy as np
from piper_tts import PiperVoice, SynthesisConfig

LOUDNESS = 0.11  # of speech without its pauses, as a share of full scale
PEAK = 0.89
QUIET = 0.008  # of the loudest moment; the end of a word fades far below its beginning
EDGE = 0.04  # seconds of quiet that stay before and after a sentence


def level(sound: np.ndarray, rate: int) -> np.ndarray:
    """Cuts the quiet at both ends and makes all sentences equally loud."""
    frame = rate // 100
    frames = sound[: len(sound) // frame * frame].reshape(-1, frame)
    energy = np.sqrt((frames**2).mean(axis=1))
    loud = np.flatnonzero(energy > energy.max() * QUIET)
    edge = int(EDGE * rate)
    start = max(0, loud[0] * frame - edge)
    end = min(len(sound), (loud[-1] + 1) * frame + edge)
    speech = np.sqrt((energy[energy > energy.max() * 0.1] ** 2).mean())
    gain = min(LOUDNESS / speech, PEAK / np.abs(sound).max())
    return sound[start:end] * gain


def main() -> None:
    job = json.load(sys.stdin)
    voice = PiperVoice.load(job["model"], config_path=job["config"])
    rate = voice.config.sample_rate
    how = SynthesisConfig(length_scale=job["pace"])
    for take in job["takes"]:
        parts = [chunk.audio_float_array for chunk in voice.synthesize(take["input"], how)]
        sound = level(np.concatenate(parts), rate)
        buffer = io.BytesIO()
        with wave.open(buffer, "wb") as out:
            out.setnchannels(1)
            out.setsampwidth(2)
            out.setframerate(rate)
            out.writeframes((sound * 32767).astype("<i2").tobytes())
        encode = "ffmpeg -v error -y -i pipe:0 -map_metadata -1 -c:a libmp3lame -q:a 4".split()
        subprocess.run([*encode, take["file"]], input=buffer.getvalue(), check=True)


main()
