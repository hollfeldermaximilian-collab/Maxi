# STRIVON-Konten (Anmeldung, Synchronisierung, KI, Push, Community, Health-Import).
# Eigenes, kleines Image – getrennt von der Finanzseite. Build-Kontext: dieser Ordner.
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

RUN useradd --create-home --uid 10002 --shell /usr/sbin/nologin strivon

WORKDIR /app
COPY requirements.txt ./
RUN pip install -r requirements.txt
COPY strivon_api strivon_api

USER strivon
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import sys,urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/konto/gesund', timeout=4).status == 200 else 1)"

# Hinter Caddy: Proxy-Header (Client-IP für Mengenbegrenzung) nur von Caddys fester Adresse übernehmen.
# Genau ein Prozess: der Push-Planer läuft im Dienst. Kein Zugriffsprotokoll (Adressen enthalten z. B. Strichcodes).
ENV FORWARDED_ALLOW_IPS=127.0.0.1
CMD ["uvicorn", "strivon_api.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", \
     "--no-server-header", "--no-access-log", "--workers", "1", "--timeout-graceful-shutdown", "20"]
