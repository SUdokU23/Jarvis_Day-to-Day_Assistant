"""One local utterance per process. Audio never needs a temporary file."""
import io
import json
import sys
from pathlib import Path

from faster_whisper import WhisperModel
from faster_whisper.audio import decode_audio

model_dir = Path(__file__).resolve().parents[1] / ".runtime" / "whisper"
audio = decode_audio(io.BytesIO(sys.stdin.buffer.read()))
if not 4000 <= len(audio) <= 31 * 16000:
    print("{}")
    sys.exit()

model = WhisperModel(str(model_dir), device="cpu", compute_type="int8",
                     local_files_only=True)
segments, _ = model.transcribe(audio, language="en", vad_filter=True,
                               condition_on_previous_text=False, temperature=0,
                               word_timestamps=True)
segments = list(segments)
text = "".join(s.text for s in segments).strip()
confident = bool(text) and all(
    s.no_speech_prob < 0.3 and s.avg_logprob >= -0.5 and s.words
    and all(w.probability >= 0.6 for w in s.words)
    for s in segments
)
print(json.dumps({"text": text, "confident": bool(confident)}))
