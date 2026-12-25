"""Kleiner Server für NetzTests.swift: echte HTTP-Verbindung, langsam tröpfelnde Ereignisse, Abriss.

    python3 Tests/testserver.py 8931 & JARVIS_TESTSERVER=http://127.0.0.1:8931 swift test
"""

import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ANTWORT = (
    'data: {"type":"message_start","message":{"model":"m","usage":{"input_tokens":3}}}\r\n\r\n'
    'data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n'
    'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Grüße, "}}\n\n'
    'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Sir 🎩"}}\n\n'
    'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":2}}\n\n'
    'data: {"type":"message_stop"}'
).encode()


class Antwort(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        self.rfile.read(int(self.headers.get("content-length", 0)))
        weg = self.path.split("/")[1]
        self.send_response(401 if weg == "falsch" else 200)
        self.send_header("content-type", "text/event-stream")
        self.end_headers()
        if weg == "falsch":
            self.wfile.write(b'{"error":{"message":"invalid x-api-key"}}')
            return
        daten = ANTWORT[:300] if weg == "abriss" else ANTWORT
        # In Stücken, die mitten durch Umlaute und Emojis schneiden
        for i in range(0, len(daten), 7):
            self.wfile.write(daten[i : i + 7])
            self.wfile.flush()
            if weg == "langsam":
                time.sleep(0.05)
        if weg == "stumm":
            time.sleep(6)


ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), Antwort).serve_forever()
