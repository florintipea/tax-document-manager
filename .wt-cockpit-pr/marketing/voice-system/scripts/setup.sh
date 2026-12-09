#!/usr/bin/env bash
# Setup TaxDoc voice system: venv + Kokoro (preferred) or Piper fallback.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PYTHON="${PYTHON:-python3}"
echo "==> Project: $ROOT"
echo "==> Python: $($PYTHON --version)"

if [[ ! -d .venv ]]; then
  echo "==> Creating .venv"
  "$PYTHON" -m venv .venv
fi
# shellcheck disable=SC1091
source .venv/bin/activate
python -m pip install --upgrade pip wheel setuptools

echo "==> Installing requirements (Kokoro / pykokoro)"
if pip install -r requirements.txt; then
  echo "==> Editable install"
  pip install -e .
  # Warm import / detect
  if python -c "import pykokoro; print('pykokoro OK')" 2>/dev/null; then
    echo "kokoro" > .tts_engine.name
    python - <<'PY'
import json
from pathlib import Path
Path(".tts_engine.json").write_text(
    json.dumps({"engine": "kokoro", "detail": "installed via setup.sh"}, indent=2) + "\n"
)
print("Engine: kokoro (first synthesize downloads ~300MB German model if needed)")
PY
    echo "==> Setup complete (Kokoro)."
    exit 0
  fi
fi

echo "==> Kokoro install/import failed — trying Piper fallback"
bash scripts/install_piper.sh
echo "piper" > .tts_engine.name
python - <<'PY'
import json
from pathlib import Path
Path(".tts_engine.json").write_text(
    json.dumps({"engine": "piper", "detail": "fallback via install_piper.sh"}, indent=2) + "\n"
)
print("Engine: piper")
PY
echo "==> Setup complete (Piper fallback)."
