#!/usr/bin/env bash
# Piper TTS fallback for macOS arm64/x86_64 — free local German voice.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
mkdir -p bin models

ARCH="$(uname -m)"
OS="$(uname -s | tr '[:upper:]' '[:lower:]')"
# Piper releases: https://github.com/rhasspy/piper/releases
VER="2023.11.14-2"
if [[ "$OS" == "darwin" && "$ARCH" == "arm64" ]]; then
  ASSET="piper_${VER}_macos_aarch64.tar.gz"
elif [[ "$OS" == "darwin" ]]; then
  ASSET="piper_${VER}_macos_x64.tar.gz"
else
  echo "Unsupported platform for auto Piper download: $OS $ARCH" >&2
  exit 1
fi

URL="https://github.com/rhasspy/piper/releases/download/${VER}/${ASSET}"
TMP="$(mktemp -d)"
echo "==> Downloading Piper $ASSET"
curl -fsSL -o "$TMP/$ASSET" "$URL"
tar -xzf "$TMP/$ASSET" -C "$TMP"
# binary may be nested
FOUND="$(find "$TMP" -type f -name piper | head -1)"
cp "$FOUND" "$ROOT/bin/piper"
chmod +x "$ROOT/bin/piper"

# German high-quality voice (Thorsten — clear neutral male; Kerstin if available)
# Voices from HuggingFace rhasspy/piper-voices
MODEL_BASE="https://huggingface.co/rhasspy/piper-voices/resolve/main/de/de_DE/thorsten/high"
echo "==> Downloading German Piper model de_DE-thorsten-high (~60–100MB)"
curl -fsSL -o models/de_DE-thorsten-high.onnx "${MODEL_BASE}/de_DE-thorsten-high.onnx"
curl -fsSL -o models/de_DE-thorsten-high.onnx.json "${MODEL_BASE}/de_DE-thorsten-high.onnx.json"

echo "==> Piper ready: bin/piper + models/de_DE-thorsten-high.onnx"
rm -rf "$TMP"
