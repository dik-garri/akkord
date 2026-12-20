#!/usr/bin/env python3
"""
Собирает data/chord-shapes.js из базы аппликатур @tombatossals/chords-db (MIT).

    npm pack @tombatossals/chords-db && tar xzf tombatossals-chords-db-*.tgz
    python3 tools/build_chord_shapes.py package/lib

Формат результата (компактный):
    window.CHORD_SHAPES = {
      guitar:  { "C": [ [frets, fingers, baseFret, barres], ... ], "C#m7": [...], "C/E": [...] },
      ukulele: { ... }
    }
Ключ = корень (диезы: C C# D D# E F F# G G# A A# B) + суффикс в «нашей» нотации.
"""

import json
import sys
from pathlib import Path

SRC = Path(sys.argv[1] if len(sys.argv) > 1 else "package/lib")
OUT = Path(__file__).resolve().parent.parent / "data" / "chord-shapes.js"

NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
ALIASES = {"Csharp": "C#", "Fsharp": "F#", "Db": "C#", "Eb": "D#", "Gb": "F#", "Ab": "G#", "Bb": "A#"}

# суффикс chords-db -> наш суффикс
SUFFIX = {
    "major": "", "minor": "m", "7": "7", "m7": "m7", "maj7": "maj7", "6": "6", "m6": "m6",
    "9": "9", "m9": "m9", "add9": "add9", "madd9": "madd9", "dim": "dim", "dim7": "dim7",
    "aug": "aug", "sus2": "sus2", "sus4": "sus4", "7sus4": "7sus4", "m7b5": "m7b5",
    "mmaj7": "mmaj7", "11": "11", "13": "13", "maj9": "maj9", "69": "69",
}


def norm_note(n: str) -> str:
    return ALIASES.get(n, n)


def convert(lib: dict, keep_slash: bool) -> dict:
    out = {}
    for key, variants in lib["chords"].items():
        for ch in variants:
            root = norm_note(ch["key"])
            suf = ch["suffix"]
            if suf in SUFFIX:
                name = root + SUFFIX[suf]
            elif keep_slash and "/" in suf:
                q, bass = suf.split("/")
                if q not in ("", "m"):
                    continue
                name = f"{root}{q}/{norm_note(bass)}"
            else:
                continue
            out[name] = [
                [p["frets"], p["fingers"], p["baseFret"], p.get("barres", [])]
                for p in ch["positions"]
            ]
    return out


def main() -> None:
    guitar = convert(json.loads((SRC / "guitar.json").read_text()), keep_slash=True)
    ukulele = convert(json.loads((SRC / "ukulele.json").read_text()), keep_slash=False)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", encoding="utf-8") as f:
        f.write("// Аппликатуры: @tombatossals/chords-db (MIT, (c) 2016 David Rubert)\n")
        f.write("// Сгенерировано tools/build_chord_shapes.py\n")
        f.write("window.CHORD_SHAPES = ")
        json.dump({"guitar": guitar, "ukulele": ukulele}, f, separators=(",", ":"))
        f.write(";\n")
    print(f"guitar: {len(guitar)}, ukulele: {len(ukulele)} -> {OUT} ({OUT.stat().st_size // 1024} КБ)")


if __name__ == "__main__":
    main()
