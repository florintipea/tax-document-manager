"""ffmpeg helpers: convert audio, duck bed under voice, mux reels."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path


def ffmpeg_exe() -> str:
    path = shutil.which("ffmpeg")
    if path:
        return path
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception as e:  # noqa: BLE001
        raise RuntimeError(
            "ffmpeg not found. Install system ffmpeg or: pip install imageio-ffmpeg"
        ) from e


def run_ffmpeg(args: list[str]) -> None:
    cmd = [ffmpeg_exe(), "-y", *args]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(
            f"ffmpeg failed ({r.returncode}): {' '.join(cmd)}\n{r.stderr[-2000:]}"
        )


def wav_to_mp3(wav: Path, mp3: Path, bitrate: str = "192k") -> None:
    mp3.parent.mkdir(parents=True, exist_ok=True)
    run_ffmpeg(["-i", str(wav), "-codec:a", "libmp3lame", "-b:a", bitrate, str(mp3)])


def polish_voice(wav_in: Path, wav_out: Path) -> None:
    """Light polish for natural German VO."""
    af = (
        "highpass=f=80,"
        "lowpass=f=14000,"
        "acompressor=threshold=-18dB:ratio=2.2:attack=12:release=180:makeup=2.5,"
        "equalizer=f=3200:t=q:w=1.2:g=1.5"
    )
    wav_out.parent.mkdir(parents=True, exist_ok=True)
    run_ffmpeg(
        [
            "-i",
            str(wav_in),
            "-af",
            af,
            "-acodec",
            "pcm_s16le",
            "-ar",
            "44100",
            "-ac",
            "1",
            str(wav_out),
        ]
    )


def mux_reel(
    video: Path,
    voice_wav: Path,
    bed: Path | None,
    out_mp4: Path,
    *,
    duck_db: float = -15.0,
    voice_gain: float = 1.05,
) -> None:
    """Mux silent/base video + voice + optional piano bed with ducking.

    duck_db: bed level relative to unity while voice plays (e.g. -15 ≈ mid of −12…−18).
    """
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    # Convert dB to linear amplitude: 10^(db/20)
    bed_lin = 10 ** (duck_db / 20.0)

    if bed and bed.exists():
        # duration from voice; loop bed; fade bed in/out
        # Use voice length via apad on bed mix with duration=first (voice)
        fc = (
            f"[1:a]volume={voice_gain},apad=pad_dur=0.35[vox];"
            f"[2:a]volume={bed_lin:.6f},"
            f"afade=t=in:st=0:d=0.5,"
            f"afade=t=out:st=0:d=0[bedtmp];"
            f"[bedtmp][vox]amix=inputs=2:duration=first:dropout_transition=0,"
            f"alimiter=limit=0.95[a]"
        )
        # Better fade-out: probe voice duration and set fade
        dur = _probe_duration(voice_wav)
        fade_out_start = max(0.4, dur - 1.0)
        fc = (
            f"[1:a]volume={voice_gain},apad=pad_dur=0.35[vox];"
            f"[2:a]volume={bed_lin:.6f},"
            f"afade=t=in:st=0:d=0.5,"
            f"afade=t=out:st={fade_out_start:.2f}:d=0.9[bed];"
            f"[bed][vox]amix=inputs=2:duration=first:dropout_transition=0,"
            f"alimiter=limit=0.95[a]"
        )
        total = dur + 0.35
        run_ffmpeg(
            [
                "-i",
                str(video),
                "-i",
                str(voice_wav),
                "-stream_loop",
                "-1",
                "-i",
                str(bed),
                "-filter_complex",
                fc,
                "-map",
                "0:v",
                "-map",
                "[a]",
                "-t",
                f"{total:.2f}",
                "-c:v",
                "copy",
                "-c:a",
                "aac",
                "-b:a",
                "160k",
                "-movflags",
                "+faststart",
                str(out_mp4),
            ]
        )
    else:
        run_ffmpeg(
            [
                "-i",
                str(video),
                "-i",
                str(voice_wav),
                "-map",
                "0:v",
                "-map",
                "1:a",
                "-c:v",
                "copy",
                "-c:a",
                "aac",
                "-b:a",
                "160k",
                "-shortest",
                "-movflags",
                "+faststart",
                str(out_mp4),
            ]
        )


def _probe_duration(path: Path) -> float:
    import wave

    with wave.open(str(path), "rb") as w:
        return w.getnframes() / float(w.getframerate())
