"""Macht aus der Seite eine, die ohne fremde Server auskommt: python3 -I seite.py <index.html> <Ordner mit Schriften> <Ziel>"""
import base64, os, pathlib, re, sys
quelle, schriften, ziel = map(pathlib.Path, sys.argv[1:4])
s = quelle.read_text(encoding='utf-8')
eigen = ''.join(
    f"@font-face{{font-family:{f.stem};src:url(data:font/woff2;base64,{base64.b64encode(f.read_bytes()).decode()}) format('woff2');font-display:block}}"
    for f in sorted(schriften.glob('*.woff2')))
fremd = re.compile(r'<link\b[^>]*https://fonts\.(?:googleapis|gstatic)\.com[^>]*>\n?')
kopf = fremd.sub('', s)
erstes = re.search(r'<style\b', kopf)
if not erstes:
    sys.exit('FEHLT: In der Seite gibt es keine Stelle für die Schrift.')
# Nur vom Bauserver: Nummer, Lauf, Ablage und Zweig dieser Fassung. Daran erkennt L.E.O., ob es eine neuere gibt (js/57-fassung.js).
bau = [os.environ.get(n, '') for n in ('GITHUB_RUN_NUMBER', 'GITHUB_RUN_ID', 'GITHUB_REPOSITORY', 'GITHUB_REF_NAME')]
marke = f'<meta name="leo-bau" content="{"|".join(bau)}">\n' if re.fullmatch(r'\d+\|\d+\|[\w.-]+/[\w.-]+\|[\w./-]+', '|'.join(bau)) else ''
kopf = kopf[:erstes.start()] + marke + f'<style>{eigen}</style>\n' + kopf[erstes.start():]
rest = re.findall(r'<(?:script|link|img|iframe)\b[^>]*\b(?:src|href)="https?://[^"]*"', kopf)
if rest:
    sys.exit('FEHLT: Die Seite lädt noch Fremdes nach: ' + ', '.join(rest)[:300])
ziel.parent.mkdir(parents=True, exist_ok=True)
ziel.write_text(kopf, encoding='utf-8')
print(ziel.name, len(kopf.encode()), 'Bytes')
