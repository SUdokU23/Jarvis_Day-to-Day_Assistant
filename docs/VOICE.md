# Push-to-talk verification for #55

On Windows x64, Electron 45 and the CPU int8 tiny.en model transcribed
“What's on my agenda today?” in **2.61 s** for F8 dictation and **2.67 s**
for a microphone button command. Each measurement starts at release and
ends when the transcript appears, including a fresh Python process and model
load. These are individual synthetic microphone measurements on the development
machine. The chat handler was a local fixture. No calendar lookup was tested.

## Repeat the measurement

Follow [local voice setup](../README.md#local-voice-setup-on-windows).
In Windows PowerShell, generate the test sentence and run the isolated
Electron window. Keep it focused until it exits.

```powershell
Add-Type -AssemblyName System.Speech
$speech = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $speech.SetOutputToWaveFile("$PWD\.runtime\agenda.wav")
  $speech.Speak("What's on my agenda today?")
} finally {
  $speech.Dispose()
}
npm.cmd run build
node_modules/.bin/electron.cmd scripts/voice-smoke.cjs
```

The test denies idle microphone access, injects a synthetic audio device,
checks editable dictation and exactly one submission, then switches chats
during another transcription. The synthetic WAV stays in the ignored runtime
folder for repeat runs. Jarvis does not write recordings there.

Run `node --test electron/voice.test.cjs` for cancellation, permission boundaries,
late results, model failure, device denial and missing hardware simulations.
Two seconds of silent PCM through the local worker also returned empty text
and false confidence. The worker uses voice activity detection and requires
every segment to have no-speech probability below 0.3, average log probability
at least −0.5 and every word probability at least 0.6 before auto-submission.

## Physical device checks still pending

1. Hold F8 with a real microphone. Release, edit the draft and send. Verify
   the Windows microphone indicator clears on release and on Escape.
2. Select Command and speak once. Confirm one user message and one reply.
   Try silence, cancel during processing and switch chats. Verify no new message.
3. Disable microphone access or disconnect the input. Verify the inline
   message and send a typed prompt, then restore the device settings.

## Spoken replies (#56)

Select **Enable spoken replies** in the composer. Jarvis tries the optional
Piper model first. If synthesis cannot start, Jarvis uses an installed
local Windows voice, preferring Microsoft George, then another British voice,
then another English voice. Playback requests a slightly lower pitch and
94% of the default speed. The setting starts off and persists
on this device. **Mute replies** also stops current playback. If a local voice
is unavailable, the text stays in chat.

Command submissions and sent dictations can trigger speech. Typed prompts
stay silent. **Replay reply** reads the latest answer on demand. **Stop**,
Escape, starting a new recording, sending a new prompt or switching chats
interrupts playback. Returning to an old chat does not start speech.

Automatic speech summarizes Gmail by count or open status. Use **Read email
aloud** inside a thread or **Read note aloud** in the note editor for private
text. Replies that use a selected note or its follow-up context require
**Read private reply aloud**. Speech skips links and formatting and limits
summaries to about 420 characters and explicit mail or note readings to
about 2,000 characters.

Run the Windows test above with a local English voice installed. It also checks
the playback start event, interruption by F8 and a muted reload. Run
`node --test electron/playback.test.cjs` for missing voices, replacement,
mute persistence and privacy checks. For a physical check, use speakers and
a real microphone, listen for a single reply, then hold F8 during playback
and verify the next transcript contains only your own words.

## Piper on Windows

The optional [Jarvis high voice](https://huggingface.co/jgkawell/jarvis)
and [Piper](https://github.com/OHF-Voice/piper1-gpl) stay in the ignored
`.runtime` directory. These instructions are for local use. The voice is
unofficial. Review voice permissions and engine licensing separately before
redistribution.

From the project root on a fresh installation with Python 3.12, run

```powershell
py -3.12 -m venv .runtime/piper
.runtime/piper/Scripts/python.exe -m pip install --only-binary=:all: piper-tts==1.9.2
New-Item -ItemType Directory -Force .runtime/jarvis-voice
$base = 'https://huggingface.co/jgkawell/jarvis/resolve/main/en/en_GB/jarvis/high'
foreach ($file in 'jarvis-high.onnx.json', 'jarvis-high.onnx') {
  curl.exe -fsSL "$base/$file" -o ".runtime/jarvis-voice/$file"
  if ($LASTEXITCODE) { throw "Download failed for $file" }
}
```

The tested model SHA-256 is
`9791877d9c099fabbf30be2825e011451c39b3431e21e81e866f5b6507e72993`.
The first request loads the model. The worker stays available for five
minutes after synthesis. It receives text over stdin and emits mono 22,050 Hz
audio in memory. No speech service or API key is required. During playback
the composer shows **Jarvis · Piper** or **Windows voice**.

After building and preparing the test recording above, run
`node_modules/.bin/electron.cmd scripts/voice-smoke.cjs --piper` to check
audible output and interruption. Omit `--piper` to test Windows fallback.
