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
