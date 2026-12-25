"""Widerruft alte Entwicklerzertifikate, die frühere CI-Macs angelegt haben („Created via API“).

Jeder gemietete Mac legt beim automatischen Signieren eines an; der private Schlüssel verschwindet mit ihm, und beim
nächsten Lauf bricht Xcode ab. Verteilungszertifikate und das Zertifikat eines eigenen Macs bleiben unberührt.
Dasselbe Vorgehen wie in .github/workflows/ios.yml. Aufruf: zertifikate.py <Pfad zur .p8-Datei>
"""
import json
import os
import sys
import time
import urllib.request

import jwt

API = "https://api.appstoreconnect.apple.com/v1/certificates"
ARTEN = ("DEVELOPMENT", "IOS_DEVELOPMENT")

jetzt = int(time.time())
ausweis = jwt.encode(
    {"iss": os.environ["ASC_ISSUER_ID"], "iat": jetzt, "exp": jetzt + 600, "aud": "appstoreconnect-v1"},
    open(sys.argv[1]).read(), algorithm="ES256", headers={"kid": os.environ["ASC_KEY_ID"], "typ": "JWT"})


def ruf(methode, url):
    r = urllib.request.Request(url, method=methode, headers={"Authorization": f"Bearer {ausweis}"})
    with urllib.request.urlopen(r, timeout=30) as a:
        inhalt = a.read()
        return json.loads(inhalt) if inhalt else {}


alle = ruf("GET", f"{API}?filter%5BcertificateType%5D={','.join(ARTEN)}&limit=200").get("data", [])
weg = 0
for z in alle:
    a = z.get("attributes") or {}
    if a.get("certificateType") in ARTEN and "Created via API" in f"{a.get('displayName') or ''} {a.get('name') or ''}":
        ruf("DELETE", f"{API}/{z['id']}")
        weg += 1
print(f"{weg} alte CI-Entwicklerzertifikate widerrufen, {len(alle) - weg} andere unberührt.")
