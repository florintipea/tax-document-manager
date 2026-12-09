"""CLI: synthesize text/file → WAV/MP3; batch TaxDoc reels."""

from __future__ import annotations

import shutil
import sys
from pathlib import Path

import click

from taxdoc_voice.audio import mux_reel, polish_voice, wav_to_mp3
from taxdoc_voice.engine import PROJECT_ROOT, detect_engine, load_state, synthesize

# Sibling TaxDoc marketing (read-only)
TAXDOC_MARKETING = Path("/Users/liviuflorintipea/tax-document-manager/marketing")
DESKTOP = Path.home() / "Desktop"


@click.group()
def main() -> None:
    """TaxDoc local voice system (Kokoro / Piper) — no paid API keys."""


@main.command("synthesize")
@click.option("--text", "-t", default=None, help="Text to speak (German).")
@click.option(
    "--file",
    "-f",
    "script_file",
    type=click.Path(path_type=Path, exists=True),
    default=None,
    help="UTF-8 script file.",
)
@click.option(
    "--out",
    "-o",
    type=click.Path(path_type=Path),
    default=None,
    help="Output path (.wav or .mp3).",
)
@click.option(
    "--engine",
    type=click.Choice(["auto", "kokoro", "piper"]),
    default="auto",
)
@click.option("--no-polish", is_flag=True, help="Skip light ffmpeg voice polish.")
def synthesize_cmd(
    text: str | None,
    script_file: Path | None,
    out: Path | None,
    engine: str,
    no_polish: bool,
) -> None:
    """Synthesize natural German speech to WAV or MP3."""
    if not text and not script_file:
        raise click.UsageError("Provide --text or --file")
    if text and script_file:
        raise click.UsageError("Use either --text or --file, not both")
    body = text if text else script_file.read_text(encoding="utf-8")
    body = body.strip()
    if not body:
        raise click.UsageError("Empty text")

    out = out or (PROJECT_ROOT / "out" / "speech.wav")
    out.parent.mkdir(parents=True, exist_ok=True)

    eng = None if engine == "auto" else engine  # type: ignore[assignment]
    if eng is None:
        eng = detect_engine()

    click.echo(f"Engine: {eng}")
    work = out_dir_temp(out)
    dur = synthesize(body, work, engine=eng)  # type: ignore[arg-type]
    final_wav = work
    if not no_polish:
        polished = work.with_name(work.stem + ".polished.wav")
        polish_voice(work, polished)
        work.unlink(missing_ok=True)
        final_wav = polished

    if out.suffix.lower() == ".mp3":
        wav_to_mp3(final_wav, out)
        final_wav.unlink(missing_ok=True)
        click.echo(f"Wrote {out} ({dur:.1f}s speech)")
    else:
        if final_wav != out:
            shutil.move(str(final_wav), str(out))
        click.echo(f"Wrote {out} ({dur:.1f}s)")


def out_dir_temp(out: Path) -> Path:
    out.parent.mkdir(parents=True, exist_ok=True)
    return out.parent / f".tmp-{out.stem}.wav"

@main.command("batch-reels")
@click.option(
    "--marketing",
    type=click.Path(path_type=Path, exists=True),
    default=TAXDOC_MARKETING,
    help="TaxDoc marketing/ folder (read-only).",
)
@click.option("--duck-db", default=-15.0, show_default=True, help="Bed duck level in dB (−12…−18).")
@click.option(
    "--open-first/--no-open-first",
    default=True,
    help="Copy + open first reel on Desktop when ready.",
)
def batch_reels(marketing: Path, duck_db: float, open_first: bool) -> None:
    """Build 5 TaxDoc voice reels: synthesize VO → mux video + ducked piano."""
    from taxdoc_voice.scripts_data import REEL_SCRIPTS, ensure_script_files

    ensure_script_files(PROJECT_ROOT / "assets" / "scripts")
    bed = _resolve_bed(marketing)
    eng = detect_engine()
    click.echo(f"TTS engine: {eng}  |  bed: {bed or 'none'}  |  duck: {duck_db} dB")

    out_dir = PROJECT_ROOT / "out"
    out_dir.mkdir(parents=True, exist_ok=True)
    first_opened = False

    for i, item in enumerate(REEL_SCRIPTS, start=1):
        num = f"{i:02d}"
        script_path = PROJECT_ROOT / "assets" / "scripts" / item["file"]
        text = script_path.read_text(encoding="utf-8").strip()
        voice_raw = out_dir / f"vo-{num}.wav"
        voice = out_dir / f"vo-{num}-polished.wav"

        click.echo(f"[{num}] Synthesizing: {item['title']} …")
        synthesize(text, voice_raw, engine=eng)
        polish_voice(voice_raw, voice)

        video = _resolve_video(marketing, i, item.get("hook_folder"))
        out_mp4 = out_dir / f"reel-voice-{num}.mp4"
        if not video or not video.exists():
            click.echo(f"  WARN: no base video for reel {num}; writing voice-only placeholder skip")
            # Still export voice wav
            continue

        click.echo(f"  Mux → {out_mp4.name} (video={video.name})")
        mux_reel(video, voice, bed, out_mp4, duck_db=duck_db)

        desktop_name = f"taxdoc-voice-{num}.mp4"
        desktop_path = DESKTOP / desktop_name
        try:
            shutil.copy2(out_mp4, desktop_path)
            click.echo(f"  Desktop: {desktop_path}")
        except OSError as e:
            click.echo(f"  WARN: could not copy to Desktop: {e}")
            desktop_path = out_mp4

        if open_first and not first_opened and i == 1:
            _open_mac(desktop_path if desktop_path.exists() else out_mp4)
            first_opened = True
            click.echo(f"  Opened for preview: {desktop_path}")

    state = load_state()
    click.echo(f"Done. Engine state: {state}")


def _resolve_bed(marketing: Path) -> Path | None:
    local = PROJECT_ROOT / "assets" / "audio" / "taxdoc-calm-piano.aac"
    if local.exists():
        return local
    for name in (
        "taxdoc-calm-piano.aac",
        "mixkit-piano-reflections.mp3",
        "taxdoc-calm-pad.aac",
    ):
        p = marketing / "audio" / name
        if p.exists():
            return p
    return None


def _resolve_video(marketing: Path, index: int, hook_folder: str | None) -> Path | None:
    # Prefer silent base (no music) so we control bed + duck
    folder = marketing / (hook_folder or f"reel-hook-{index:02d}")
    for name in (f"taxdoc-hook-{index:02d}.mp4", f"taxdoc-hook-{index:02d}-music.mp4"):
        p = folder / name
        if p.exists():
            return p
    # local assets copy
    for name in (f"taxdoc-hook-{index:02d}.mp4",):
        p = PROJECT_ROOT / "assets" / "video" / name
        if p.exists():
            return p
    return None


def _open_mac(path: Path) -> None:
    import subprocess

    subprocess.run(["open", str(path)], check=False)


if __name__ == "__main__":
    main()
