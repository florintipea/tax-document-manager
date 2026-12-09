"""Five short German TaxDoc beta VO scripts (≈8–12 s spoken)."""

from __future__ import annotations

from pathlib import Path

# Exact VO from TaxDoc marketing where available; shortened hooks for reel length.
REEL_SCRIPTS: list[dict] = [
    {
        "file": "01-grenzgaenger.txt",
        "title": "Grenzgänger",
        "hook_folder": "reel-hook-01",
        "text": (
            "Wohnst du in Deutschland und arbeitest in der Schweiz oder Österreich? "
            "Grenzgänger: Auslandsbelege an einem Ort mit TaxDoc. "
            "Kommentier GRENZE für die kostenlose Beta."
        ),
        "source": "VIDEO-1-GRENZGAENGER.md (gekürzt für 8–12s)",
    },
    {
        "file": "02-belege-scan.txt",
        "title": "Belege-Scan",
        "hook_folder": "reel-hook-02",
        "text": (
            "Vorher: Schuhkarton. Nachher: ein Ort. "
            "TaxDoc Beta — Upload, KI, Überblick. "
            "Fair: du prüfst selbst. Beta gratis. Link in der Bio."
        ),
        "source": "reel-hook-02 / generate_macos_voice_reels.py",
    },
    {
        "file": "03-steuerprofil.txt",
        "title": "Steuerprofil",
        "hook_folder": "reel-hook-03",
        "text": (
            "Selbstständig und Belege überall? Ganzjährig — nicht nur im März. "
            "TaxDoc Beta hält Unterlagen zusammen. "
            "Kein Steuerberater-Ersatz. Link in der Bio."
        ),
        "source": "reel-hook-03 CAPTION (VO)",
    },
    {
        "file": "04-soft-cta.txt",
        "title": "Soft-CTA",
        "hook_folder": "reel-hook-04",
        "text": (
            "Wer sortiert eigentlich eure Belege? Genau. Niemand. "
            "Deshalb: TaxDoc Beta — hochladen, KI sortiert, Überblick. "
            "Beta gratis. Link in der Bio."
        ),
        "source": "reel-hook-04 / generate_macos_voice_reels.py",
    },
    {
        "file": "05-masse-abo.txt",
        "title": "Masse-Abo",
        "hook_folder": "reel-hook-05",
        "text": (
            "Warum für die Beleg-Ablage ein teures Jahres-Abo abschließen? "
            "TaxDoc: Foto hochladen, KI-Übersicht, kein Abo-Zwang. "
            "Beta kostenlos — Link in der Bio."
        ),
        "source": "VIDEO-2-MASSE-ABO.md (gekürzt für 8–12s)",
    },
]


def ensure_script_files(dest: Path) -> None:
    dest.mkdir(parents=True, exist_ok=True)
    for item in REEL_SCRIPTS:
        path = dest / item["file"]
        if not path.exists():
            path.write_text(item["text"].strip() + "\n", encoding="utf-8")
