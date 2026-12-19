"""Echtzeit-Datenströme der Kursanbieter (WebSocket) – Adapter mit reiner Nachrichtenverarbeitung.

Jeder Adapter beschreibt nur das Protokoll (URL, Anmelde-/Abo-Nachrichten, `parse`). Verbindung,
Wiederverbindung, Abo-Verwaltung und Speicherung übernimmt der Stream-Dienst im Worker
(`mi_worker.stream_service`) zusammen mit `mi.data.live`.

Status: Twelve Data und Massive (ehem. Polygon.io) sind gegen dokumentierte Beispielnachrichten
(Fixtures) getestet, aber **nicht live getestet** – ohne Schlüssel mit Stream-Berechtigung ist das
nicht möglich. Der Demo-Adapter erzeugt ausschließlich synthetische Ticks (nur im Demo-Modus).
"""
from .base import ParseResult, StreamAdapter, Tick

__all__ = ["ParseResult", "StreamAdapter", "Tick"]
