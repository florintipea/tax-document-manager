# TaxDoc Voice System

Free **local** text-to-speech for TaxDoc marketing reels. Same workflow as cloud TTS
(text in → natural speech WAV/MP3 out) using **Kokoro** (preferred) or **Piper** (fallback).
**No paid API keys** on the default path.

## Requirements

- macOS (Apple Silicon or Intel) with Python 3.11+
- Network once for model download (Kokoro German ≈ **300–320 MB**; Piper ≈ **60–100 MB**)
- `ffmpeg` optional system-wide; otherwise `imageio-ffmpeg` ships a binary

## Install

```bash
cd /Users/liviuflorintipea/taxdoc-voice-system
bash scripts/setup.sh
```

This creates `.venv`, installs Kokoro (`pykokoro`), and records the engine in `.tts_engine.json`.
If Kokoro fails, `scripts/install_piper.sh` downloads Piper + a German voice.

## Synthesize (CLI)

```bash
source .venv/bin/activate

# From text → WAV
python -m taxdoc_voice.cli synthesize -t "Hallo TaxDoc." -o out/hello.wav

# From script file → MP3
python -m taxdoc_voice.cli synthesize -f assets/scripts/01-grenzgaenger.txt -o out/vo-01.mp3

# Or helper
bash scripts/synthesize_test.sh
```

Installed entry point (after `pip install -e .`):

```bash
taxdoc-synthesize synthesize -t "Test." -o out/test.wav
```

## Batch TaxDoc reels

Reads short German VO scripts under `assets/scripts/`, synthesizes speech, mixes with the
Mixkit piano bed from TaxDoc marketing (`tax-document-manager/marketing/audio/`), ducks the
bed **−12 to −18 dB** under voice (default **−15 dB**), and muxes onto
`marketing/reel-hook-01..05` base videos.

```bash
bash scripts/batch_reels.sh
# or
python -m taxdoc_voice.cli batch-reels --duck-db -15 --open-first
```

Outputs:

| Project | Desktop copy |
|---------|----------------|
| `out/reel-voice-01.mp4` | `~/Desktop/taxdoc-voice-01.mp4` |
| `out/reel-voice-02.mp4` | `~/Desktop/taxdoc-voice-02.mp4` |
| … | … |
| `out/reel-voice-05.mp4` | `~/Desktop/taxdoc-voice-05.mp4` |

The first reel is **copied to Desktop and opened** in QuickTime (`open`) as soon as it is ready.

### Scripts (5 hooks, ~8–12 s)

1. **Grenzgänger** — from `VIDEO-1-GRENZGAENGER.md` (shortened)
2. **Belege-Scan** — Schuhkarton → ein Ort
3. **Steuerprofil** — Selbstständig / ganzjährig
4. **Soft-CTA** — Wer sortiert eure Belege?
5. **Masse-Abo** — from `VIDEO-2-MASSE-ABO.md` (shortened)

## Voices

- **Kokoro (working default on this Mac):** German **Martin** v1.2 (`lang=de`, clear neutral). First run downloads ≈ **311 MB** into `~/.cache/pykokoro`. Also tries `gf_maria` / `df_eva` first if available. Override: `TAXDOC_VOICE=martin`.
- **Piper fallback:** `de_DE-thorsten-high` (clear German) via `scripts/install_piper.sh`.

## Project layout

```
taxdoc-voice-system/
  assets/scripts/     # VO text files
  assets/audio/       # optional local bed copy
  out/                # WAV/MP3 + reel-voice-*.mp4
  scripts/setup.sh
  scripts/synthesize_test.sh
  scripts/batch_reels.sh
  src/taxdoc_voice/   # CLI + engine + mux
```

## Legal / product notes

- Hilfsmittel, keine Steuerberatung.
- Marketing assets are read from TaxDoc; this repo does not modify the TaxDoc app.

## Git note

If `git init` fails with an Xcode license error, run `sudo xcodebuild -license` once in Terminal, then `git init` here.
