"""Emit a base64 PCM line per sentence and a blank end marker."""
import base64
import sys
from pathlib import Path
from piper_tts import PiperVoice

model = Path(__file__).resolve().parents[1] / ".runtime" / "jarvis-voice" / "jarvis-high.onnx"
voice = PiperVoice.load(model)
for line in sys.stdin.buffer:
    for chunk in voice.synthesize(line.decode("utf-8").strip()):
        if chunk.sample_rate != 22050 or chunk.sample_width != 2 or chunk.sample_channels != 1:
            raise ValueError("Unexpected voice format")
        if chunk.audio_int16_bytes:
            print(base64.b64encode(chunk.audio_int16_bytes).decode("ascii"), flush=True)
    print(flush=True)
