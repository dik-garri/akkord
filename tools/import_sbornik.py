#!/usr/bin/env python3
"""
Импорт альбома из sbornik.sbena.net в data/songs.js.

sbena.net (offline-версия) отдаёт весь альбом одним SQLite-файлом:
    GET https://sbornik.sbena.net/api/offline/download/<album>
    GET https://sbornik.sbena.net/api/offline/version/<album>   -> номер версии

Запуск (из корня проекта):
    python3 tools/import_sbornik.py              # альбом по умолчанию mol_FVZflEV
    python3 tools/import_sbornik.py mol_FVZflEV
"""

import json
import sqlite3
import sys
import tempfile
import urllib.request
from pathlib import Path

ALBUM = sys.argv[1] if len(sys.argv) > 1 else "mol_FVZflEV"
BASE = "https://sbornik.sbena.net/api/offline"
HEADERS = {"User-Agent": "Mozilla/5.0", "sbornik-app": "sbornik.sbena.net.web"}
OUT = Path(__file__).resolve().parent.parent / "data" / "songs.js"


def get(url: str) -> bytes:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def main() -> None:
    version = get(f"{BASE}/version/{ALBUM}").decode().strip()
    print(f"Альбом {ALBUM}, версия {version}")
    blob = get(f"{BASE}/download/{ALBUM}?v={version}")
    if not blob.startswith(b"SQLite format 3"):
        sys.exit("Ответ не похож на SQLite-файл")

    with tempfile.NamedTemporaryFile(suffix=".sqlite") as tmp:
        tmp.write(blob)
        tmp.flush()
        db = sqlite3.connect(tmp.name)
        meta = db.execute("select name, title, version, color, imageUrl from meta_info").fetchone()
        rows = db.execute(
            "select number, title, body, bodyRaw, key, urlAudio, urlFile, orderTitle "
            "from songs order by number"
        ).fetchall()
        db.close()

    songs = []
    for number, title, body, raw, key, audio, pdf, order in rows:
        song = {"n": number, "t": title, "b": body or "", "r": raw or "", "o": order or 0}
        if key:
            song["k"] = key
        if audio:
            song["a"] = audio
        if pdf:
            song["p"] = pdf
        songs.append(song)

    album = {
        "name": meta[0],
        "title": meta[1],
        "version": meta[2],
        "color": meta[3],
        "logo": meta[4],
        "songs": songs,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", encoding="utf-8") as f:
        f.write("// Сгенерировано tools/import_sbornik.py — не править руками\n")
        f.write("window.ALBUM = ")
        json.dump(album, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")
    print(f"Песен: {len(songs)} -> {OUT} ({OUT.stat().st_size // 1024} КБ)")


if __name__ == "__main__":
    main()
