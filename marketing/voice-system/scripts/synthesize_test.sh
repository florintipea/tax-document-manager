#!/usr/bin/env bash
# Synthesize a quick German smoke test.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck disable=SC1091
source "$ROOT/.venv/bin/activate"
cd "$ROOT"
mkdir -p out
python -m taxdoc_voice.cli synthesize \
  -t "Hallo, das ist ein kurzer TaxDoc Sprachtest auf Deutsch." \
  -o out/smoke-test.wav
echo "OK: $ROOT/out/smoke-test.wav"
