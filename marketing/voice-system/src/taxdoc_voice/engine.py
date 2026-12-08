"""TTS engine detection and synthesis (Kokoro → Piper fallback)."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import wave
from pathlib import Path
from typing import Literal

EngineName = Literal["kokoro", "piper"]

PROJECT_ROOT = Path(__file__).resolve().parents[2]
STATE_FILE = PROJECT_ROOT / ".tts_engine.json"


def _write_state(engine: EngineName, detail: str) -> None:
    STATE_FILE.write_text(
        json.dumps({"engine": engine, "detail": detail}, indent=2) + "\n",
        encoding="utf-8",
    )


def load_state() -> dict | None:
    if STATE_FILE.exists():
        return json.loads(STATE_FILE.read_text(encoding="utf-8"))
    return None


def detect_engine() -> EngineName:
    state = load_state()
    if state and state.get("engine") in ("kokoro", "piper"):
        return state["engine"]  # type: ignore[return-value]
    try:
        import pykokoro  # noqa: F401

        return "kokoro"
    except ImportError:
        pass
    if shutil.which("piper") or (PROJECT_ROOT / "bin" / "piper").exists():
        return "piper"
    raise RuntimeError(
        "No TTS engine found. Run: bash scripts/setup.sh"
    )


def synthesize_kokoro(
    text: str,
    out_wav: Path,
    *,
    voice: str | None = None,
    speed: float = 1.125,
    lang: str = "de",
) -> float:
    """Synthesize with pykokoro German profile. Returns duration seconds."""
    from pykokoro import GenerationConfig, KokoroPipeline, PipelineConfig

    # Prefer German female (gf_maria / df_eva), then clear Martin v1.2.
    preferred = voice or os.environ.get("TAXDOC_VOICE", "gf_maria")
    out_wav.parent.mkdir(parents=True, exist_ok=True)

    attempts: list[tuple[str, str, float]] = [
        (preferred, lang if preferred != "gf_maria" else "de-de", speed),
        ("gf_maria", "de-de", speed),
        ("df_eva", "de", speed),
        ("martin", "de", 1.125),
    ]
    seen: set[str] = set()
    last_err: Exception | None = None
    for candidate, use_lang, use_speed in attempts:
        key = f"{candidate}:{use_lang}"
        if key in seen:
            continue
        seen.add(key)
        try:
            config = PipelineConfig(
                voice=candidate,
                generation=GenerationConfig(lang=use_lang, speed=use_speed),
            )
            with KokoroPipeline(config) as pipe:
                result = pipe.run(text.strip())
            audio = result.audio
            sr = getattr(result, "sample_rate", None) or getattr(result, "sr", None) or 24000
            _write_wav_float(out_wav, audio, int(sr))
            _write_state("kokoro", f"voice={candidate} lang={use_lang}")
            return _wav_duration(out_wav)
        except Exception as e:  # noqa: BLE001 — try next voice
            last_err = e
            continue
    raise RuntimeError(f"Kokoro synthesis failed: {last_err}")


def synthesize_piper(
    text: str,
    out_wav: Path,
    *,
    model: Path | None = None,
) -> float:
    """Synthesize with Piper CLI. Returns duration seconds."""
    piper_bin = PROJECT_ROOT / "bin" / "piper"
    if not piper_bin.exists():
        piper_bin = Path(shutil.which("piper") or "")
    if not piper_bin or not piper_bin.exists():
        raise RuntimeError("Piper binary not found. Run scripts/install_piper.sh")

    model_path = model or Path(
        os.environ.get(
            "PIPER_MODEL",
            str(PROJECT_ROOT / "models" / "de_DE-thorsten-high.onnx"),
        )
    )
    if not model_path.exists():
        # common female-ish / clear alternatives
        for alt in (
            PROJECT_ROOT / "models" / "de_DE-kerstin-medium.onnx",
            PROJECT_ROOT / "models" / "de_DE-thorsten-medium.onnx",
        ):
            if alt.exists():
                model_path = alt
                break
    if not model_path.exists():
        raise RuntimeError(f"Piper model missing: {model_path}")

    out_wav.parent.mkdir(parents=True, exist_ok=True)
    proc = subprocess.run(
        [str(piper_bin), "--model", str(model_path), "--output_file", str(out_wav)],
        input=text.strip() + "\n",
        text=True,
        capture_output=True,
        check=False,
    )
    if proc.returncode != 0 or not out_wav.exists():
        raise RuntimeError(
            f"Piper failed ({proc.returncode}): {proc.stderr or proc.stdout}"
        )
    _write_state("piper", f"model={model_path.name}")
    return _wav_duration(out_wav)


def synthesize(text: str, out_wav: Path, engine: EngineName | None = None) -> float:
    eng = engine or detect_engine()
    if eng == "kokoro":
        return synthesize_kokoro(text, out_wav)
    return synthesize_piper(text, out_wav)


def _write_wav_float(path: Path, audio, sample_rate: int) -> None:
    import numpy as np
    import soundfile as sf

    arr = np.asarray(audio, dtype=np.float32)
    if arr.ndim > 1:
        arr = arr.squeeze()
    sf.write(str(path), arr, sample_rate, subtype="PCM_16")


def _wav_duration(path: Path) -> float:
    with wave.open(str(path), "rb") as w:
        return w.getnframes() / float(w.getframerate())
