#!/usr/bin/env bash
# Batch 5 TaxDoc voice reels + copy to Desktop; opens first when ready.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck disable=SC1091
source "$ROOT/.venv/bin/activate"
cd "$ROOT"
python -m taxdoc_voice.cli batch-reels --open-first
echo "Outputs under $ROOT/out/reel-voice-01..05.mp4"
ls -la "$ROOT/out"/reel-voice-*.mp4 2>/dev/null || true
ls -la "$HOME/Desktop"/taxdoc-voice-*.mp4 2>/dev/null || true
