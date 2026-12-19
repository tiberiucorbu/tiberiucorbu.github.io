# Voice Selector (tc-voice-selector)

## Overview

Single-button voice quality toggle and centralized Text-to-Speech manager for all voice-enabled apps and games across tibi.rocks.

## Features

- **Single-Button Toggle**: Clicking the button cycles seamlessly between:
  1. `✨ Premium / Natural`: Auto-prioritizes high-definition neural voices (Azure Natural, Google Cloud voices, Apple Siri Enhanced).
  2. `🎙️ Piper Neural (Demo)`: Calibrated neural prosody and deep articulate tone modeled on Piper Neural TTS (e.g. Thorsten/Ryan).
  3. `🤖 System Standard`: Default local synthesizer voice.
- **Audible Preview**: Speaks a crisp, friendly 1-second sample on toggle so the user immediately hears the difference.
- **Cross-Component Sync**: Synchronizes via `localStorage` and `BroadcastChannel('tc-voice-sync')`.
- **API Helpers**: Exports `getActiveVoice(lang)` and `speakWithActiveVoice(text, lang, options)` for simple integration.
