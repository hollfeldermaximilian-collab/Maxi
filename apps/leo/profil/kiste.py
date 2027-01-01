#!/usr/bin/env python3
"""Das persönliche Profil, verschlüsselt. In diesem öffentlichen Repo liegt nur profil.leo; der Klartext und der Schlüssel liegen nie hier.

  kiste.py neu <klartext.json> <schlüsseldatei>        packt das Profil neu ein. Bestehende Wege bleiben, solange der Schlüssel derselbe ist.
  kiste.py weg <schlüsseldatei> <kennwortdatei> …       dieses Kennwort öffnet das Profil künftig auch. Je Auslieferung eines für Mac und eines für PC.
  kiste.py probe <kennwortdatei> …                      sieht nach, ob die Kennwörter öffnen. Der Inhalt wird nicht gezeigt.

Aufbau: Der Inhalt ist mit einem zufälligen 256-Bit-Schlüssel verschlossen (AES-256-GCM). Jeder „Weg“ ist dieser Schlüssel, noch einmal verschlossen mit dem,
was PBKDF2-HMAC-SHA256 aus einem Kennwort macht. Die Kennwörter entstehen bei der Auslieferung zufällig (20 Zeichen aus 31, rund 99 Bit, nativ/skripte/liefern.sh).
Die Länge des Inhalts ist auf volle 8 KB aufgefüllt. Dieselben Schritte in den Apps: nativ/Geraet/…/Profilkiste.swift und nativ/Windows/Kern/Profilkiste.cs."""
import base64
import hashlib
import json
import os
import re
import sys
from pathlib import Path

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

KISTE = Path(os.environ.get("LEO_PROFIL") or Path(__file__).with_name("profil.leo"))
RUNDEN, VOLL = 600_000, 8192
b64 = lambda b: base64.b64encode(b).decode()
auf = base64.b64decode


def kennwort(datei):
    """Groß und klein, Striche und Leerzeichen sind beim Tippen egal."""
    w = re.sub(r"[^a-z0-9]", "", Path(datei).read_text().lower())
    assert len(w) >= 20, "Das Kennwort ist zu kurz."
    return w.encode()


def ableiten(k, wort):
    return hashlib.pbkdf2_hmac("sha256", wort, auf(k["salz"]), k["runden"], 32)


def zu(schluessel, klar, art):
    n = os.urandom(12)
    return {"n": b64(n), "c": b64(AESGCM(schluessel).encrypt(n, klar, f"leo-profil-1|{art}".encode()))}


def oeffne(k, wort):
    kek = AESGCM(ableiten(k, wort))
    for w in k["wege"]:
        try:
            return json.loads(AESGCM(kek.decrypt(auf(w["n"]), auf(w["c"]), b"leo-profil-1|weg")).decrypt(auf(k["inhalt"]["n"]), auf(k["inhalt"]["c"]), b"leo-profil-1|inhalt"))
        except Exception:
            continue
    return None


def schreibe(k):
    KISTE.write_text(json.dumps(k, indent=1) + "\n")


def main(a):
    match a:
        case ["neu", klartext, schluessel]:
            s = Path(schluessel)
            if not s.exists():
                with open(os.open(s, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "wb") as f:
                    f.write(os.urandom(32))
            klar = json.dumps(json.loads(Path(klartext).read_text()), ensure_ascii=False, separators=(",", ":")).encode()
            klar += b" " * (-len(klar) % VOLL)
            alt = json.loads(KISTE.read_text()) if KISTE.exists() else {"leo": "profil", "v": 1, "runden": RUNDEN, "salz": b64(os.urandom(16)), "wege": []}
            schreibe({**alt, "inhalt": zu(s.read_bytes(), klar, "inhalt")})
        case ["weg", schluessel, *dateien] if dateien:
            k = json.loads(KISTE.read_text())
            for d in dateien:
                if oeffne(k, kennwort(d)) is None:
                    k["wege"].append(zu(ableiten(k, kennwort(d)), Path(schluessel).read_bytes(), "weg"))
                assert oeffne(k, kennwort(d)) is not None, "Der neue Weg öffnet nicht."
            schreibe(k)
            print(f"{len(k['wege'])} Wege")
        case ["probe", *dateien] if dateien:
            k, gut = json.loads(KISTE.read_text()), True
            for d in dateien:
                p = oeffne(k, kennwort(d))
                gut &= p is not None
                print(f"{Path(d).name}: {'öffnet' if p is not None else 'passt nicht'}")
            return 0 if gut else 1
        case _:
            print(__doc__)
            return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
