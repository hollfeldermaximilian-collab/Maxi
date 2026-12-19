"""Lasttest des Live-Streams (SSE) mit synthetischen Daten – keine Marktdaten, kein Anbieter.

Startet (ohne --base-url) eine eigene API (uvicorn, 1 Prozess) auf einer Wegwerf-SQLite-Datenbank,
öffnet N gleichzeitige Besucher-Verbindungen (je K Instrumente), veröffentlicht je Instrument und
Sekunde ein Kurs-Ereignis über den Ereignisbus (wie der Worker) und misst:

  * Verbindungsaufbau (Snapshot erhalten), fehlgeschlagene Verbindungen
  * Zustellung (empfangen / erwartet), Latenz Veröffentlichung → Browser (p50/p95/p99/max)
  * CPU und Speicher des API-Prozesses, Statistik des Verteilers (DB-Abfragen/s, Abfragedauer)

    python scripts/loadtest_stream.py --connections 300 --instruments 100 --ids-per-client 20 --duration 30

Mit --base-url und --database-url lässt sich eine laufende Instanz prüfen (Ereignisse werden dann in
deren Datenbank geschrieben – nur gegen eine Test-/Staging-Instanz verwenden!).
"""
from __future__ import annotations

import argparse
import asyncio
import json
import multiprocessing as mp
import os
import random
import secrets
import socket
import statistics
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PREFIX = "LOAD-"


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _prepare_db(url: str, n_instruments: int) -> tuple[list[int], str]:
    """Schema anlegen, synthetische Instrumente + Inhaber-Sitzung (nur für /v1/stream/status)."""
    from mi import db as mdb
    from mi.db import session_scope
    from mi.platform.security import create_session
    from mi.testing import make_instrument, make_owner, make_quote

    mdb.configure(url)
    mdb.create_all()
    with session_scope() as s:
        ids = []
        for i in range(n_instruments):
            inst = make_instrument(s, f"{PREFIX}{i:04d}", asset_class="crypto", mic=None, currency="EUR")
            make_quote(s, inst, 100.0 + i, 100.0 + i)
            ids.append(inst.id)
        owner = make_owner(s, username=f"last{secrets.token_hex(3)}")
        token, _ = create_session(s, owner, "127.0.0.1", "loadtest", mfa_passed=True)
    return ids, token


def _publisher(url: str, ids: list[int], duration: float, rate: float, start_at: float, out: mp.Queue) -> None:
    """Je Instrument `rate` Kurs-Ereignisse pro Sekunde (wie der Worker: ein Commit je Takt)."""
    from mi import bus
    from mi import db as mdb
    from mi.db import session_scope

    mdb.configure(url)
    while time.time() < start_at:
        time.sleep(0.01)
    tick = 1.0 / rate
    published = 0
    commit_ms: list[float] = []
    t_end = time.time() + duration
    n = 0
    price = {i: 100.0 + k for k, i in enumerate(ids)}
    while time.time() < t_end:
        target = start_at + n * tick
        delay = target - time.time()
        if delay > 0:
            time.sleep(delay)
        t0 = time.time()
        with session_scope() as s:
            for iid in ids:
                price[iid] = round(price[iid] * (1 + random.uniform(-0.001, 0.001)), 4)  # noqa: S311 - synthetisch
                bus.publish(s, "quotes", {
                    "instrument_id": iid, "price": price[iid], "seq": None, "lt": time.time(),
                    "freshness": {"status": "demo", "provider": "synthetic", "license": "demo"},
                })
        commit_ms.append((time.time() - t0) * 1000)
        published += len(ids)
        n += 1
    out.put({"published": published, "ticks": n, "commit_ms_p50": statistics.median(commit_ms) if commit_ms else None,
             "commit_ms_max": max(commit_ms) if commit_ms else None})


async def _client(base: str, ids: list[int], stop_at: float, res: dict) -> None:
    import httpx

    url = f"{base}/v1/stream?channels=quotes,system&ids={','.join(map(str, ids))}"
    t0 = time.time()
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(10.0, read=None)) as c, c.stream("GET", url) as r:
            if r.status_code != 200:
                res["failed"] += 1
                res["status"][r.status_code] = res["status"].get(r.status_code, 0) + 1
                return
            data_lines: list[str] = []
            event = "message"
            async for line in r.aiter_lines():
                now = time.time()
                if line == "":
                    if data_lines:
                        payload = json.loads("\n".join(data_lines))
                        if event == "snapshot":
                            res["connect_s"].append(now - t0)
                            res["connected"] += 1
                        elif payload.get("channel") == "quotes":
                            lt = (payload.get("data") or {}).get("lt")
                            res["received"] += 1
                            if lt and now >= res["measure_from"]:
                                res["lat_ms"].append((now - lt) * 1000)
                        elif event == "resync":
                            res["resyncs"] += 1
                    data_lines, event = [], "message"
                    if now >= stop_at:
                        return
                elif line.startswith("data:"):
                    data_lines.append(line[5:].lstrip())
                elif line.startswith("event:"):
                    event = line[6:].strip()
                elif line.startswith(":"):
                    res["heartbeats"] += 1
                if now >= stop_at:
                    return
    except Exception as e:  # noqa: BLE001 - zählen, nicht abbrechen
        res["errors"].append(type(e).__name__)


def _client_proc(base: str, groups: list[list[int]], stop_at: float, measure_from: float, out: mp.Queue,
                 ramp_s: float) -> None:
    async def main():
        res = {"connected": 0, "failed": 0, "received": 0, "resyncs": 0, "heartbeats": 0, "status": {},
               "connect_s": [], "lat_ms": [], "errors": [], "measure_from": measure_from}
        tasks = []
        for k, g in enumerate(groups):
            tasks.append(asyncio.create_task(_client(base, g, stop_at, res)))
            if ramp_s:
                await asyncio.sleep(ramp_s / max(1, len(groups)))
            if k % 50 == 49:
                await asyncio.sleep(0)
        await asyncio.gather(*tasks)
        res.pop("measure_from")
        out.put(res)

    asyncio.run(main())


def _pct(xs: list[float], p: float) -> float | None:
    if not xs:
        return None
    xs = sorted(xs)
    return round(xs[min(len(xs) - 1, int(p / 100 * len(xs)))], 1)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--connections", type=int, default=300)
    ap.add_argument("--instruments", type=int, default=100)
    ap.add_argument("--ids-per-client", type=int, default=20)
    ap.add_argument("--duration", type=float, default=30.0, help="Sekunden mit Kurs-Ereignissen")
    ap.add_argument("--rate", type=float, default=1.0, help="Ereignisse je Instrument und Sekunde")
    ap.add_argument("--client-procs", type=int, default=4)
    ap.add_argument("--ramp", type=float, default=5.0, help="Sekunden für den Verbindungsaufbau")
    ap.add_argument("--base-url", default=None, help="z. B. https://beispiel.de/api (ohne abschließendes /)")
    ap.add_argument("--database-url", default=None)
    ap.add_argument("--json", default=None, help="Ergebnis zusätzlich als JSON-Datei")
    a = ap.parse_args()

    tmp = tempfile.mkdtemp(prefix="sv-last-")
    db_url = a.database_url or f"sqlite:///{tmp}/last.db"
    os.environ.setdefault("APP_ENV", "test")
    os.environ.setdefault("DATA_DIR", tmp)
    os.environ.setdefault("SECRET_KEY", secrets.token_hex(32))
    os.environ.setdefault("REQUIRE_2FA", "false")
    ids, token = _prepare_db(db_url, a.instruments)

    server = None
    base = a.base_url
    if not base:
        port = _free_port()
        env = {**os.environ, "DATABASE_URL": db_url, "STREAM_MAX_PER_IP": str(a.connections + 50),
               "STREAM_MAX_CONNECTIONS": str(a.connections + 50), "RUN_WORKER_IN_API": "false",
               "ENABLE_YAHOO_PUBLIC": "false", "LOG_LEVEL": "WARNING"}
        server = subprocess.Popen(  # noqa: S603 - eigener Testserver
            [sys.executable, "-m", "uvicorn", "mi_api.main:app", "--host", "127.0.0.1", "--port", str(port),
             "--log-level", "warning", "--no-access-log"], env=env, cwd=str(ROOT))
        base = f"http://127.0.0.1:{port}"
        import httpx

        for _ in range(150):
            try:
                if httpx.get(f"{base}/v1/stream/data-status", timeout=1).status_code == 200:
                    break
            except Exception:  # noqa: BLE001, S110 - Server startet noch
                pass
            time.sleep(0.2)
        else:
            print("API startet nicht", file=sys.stderr)
            server.kill()
            return 2
    import httpx
    import psutil

    rnd = random.Random(7)
    groups = [rnd.sample(ids, min(a.ids_per_client, len(ids))) for _ in range(a.connections)]
    t_start = time.time()
    ramp_end = t_start + a.ramp
    pub_start = ramp_end + 2.0
    measure_from = pub_start + 1.0
    stop_at = pub_start + a.duration + 2.0

    q: mp.Queue = mp.Queue()
    procs = []
    per = [groups[i::a.client_procs] for i in range(a.client_procs)]
    for g in per:
        p = mp.Process(target=_client_proc, args=(base, g, stop_at, measure_from, q, a.ramp))
        p.start()
        procs.append(p)
    pub = mp.Process(target=_publisher, args=(db_url, ids, a.duration, a.rate, pub_start, q))
    pub.start()

    sp = psutil.Process(server.pid) if server else None
    cookies = {"mi_session": token}
    stats0 = None
    cpu_samples, rss_samples = [], []
    while time.time() < pub_start:
        time.sleep(0.2)
    if sp:
        sp.cpu_percent(None)
    try:
        stats0 = httpx.get(f"{base}/v1/stream/status", cookies=cookies, timeout=5).json().get("hub")
    except Exception:  # noqa: BLE001
        stats0 = None
    t_pub0 = time.time()
    while time.time() < stop_at:
        time.sleep(1.0)
        if sp:
            cpu_samples.append(sp.cpu_percent(None))
            rss_samples.append(sp.memory_info().rss / 1e6)
    try:
        st = httpx.get(f"{base}/v1/stream/status", cookies=cookies, timeout=5).json()
        stats1 = st.get("hub")
    except Exception:  # noqa: BLE001
        stats1 = None
    t_pub1 = time.time()

    results = [q.get(timeout=120) for _ in range(len(procs) + 1)]
    for p in procs + [pub]:
        p.join(timeout=30)
    if server:
        server.terminate()
        try:
            server.wait(timeout=10)
        except subprocess.TimeoutExpired:
            server.kill()

    pubres = next(r for r in results if "published" in r)
    cl = [r for r in results if "published" not in r]
    lat = [x for r in cl for x in r["lat_ms"]]
    conn = [x for r in cl for x in r["connect_s"]]
    received = sum(r["received"] for r in cl)
    # Erwartet: je Verbindung jedes veröffentlichte Ereignis ihrer Instrumente.
    per_inst = pubres["ticks"]
    expected = sum(len(g) for g in groups) * per_inst
    out = {
        "connections": a.connections, "instruments": a.instruments, "ids_per_client": a.ids_per_client,
        "rate_per_instrument_s": a.rate, "duration_s": a.duration,
        "connected": sum(r["connected"] for r in cl), "failed": sum(r["failed"] for r in cl),
        "http_status": {k: v for r in cl for k, v in r["status"].items()},
        "client_errors": sorted({e for r in cl for e in r["errors"]}),
        "connect_ms_p50": _pct([c * 1000 for c in conn], 50), "connect_ms_p95": _pct([c * 1000 for c in conn], 95),
        "published": pubres["published"], "publish_commit_ms_p50": round(pubres["commit_ms_p50"] or 0, 1),
        "delivered": received, "expected": expected, "delivery_ratio": round(received / expected, 4) if expected else None,
        "resyncs": sum(r["resyncs"] for r in cl),
        "latency_ms": {"p50": _pct(lat, 50), "p95": _pct(lat, 95), "p99": _pct(lat, 99),
                       "max": round(max(lat), 1) if lat else None, "n": len(lat)},
        "server_cpu_pct_avg": round(statistics.mean(cpu_samples), 1) if cpu_samples else None,
        "server_cpu_pct_max": round(max(cpu_samples), 1) if cpu_samples else None,
        "server_rss_mb_max": round(max(rss_samples), 1) if rss_samples else None,
    }
    if stats0 and stats1:
        dt = t_pub1 - t_pub0
        out["hub"] = {
            "db_polls_per_s": round((stats1["polls"] - stats0["polls"]) / dt, 2),
            "max_poll_ms": stats1.get("max_poll_ms"), "last_poll_ms": stats1.get("last_poll_ms"),
            "deliveries": stats1["deliveries"] - stats0["deliveries"], "errors": stats1.get("errors"),
            "subscribers_at_end": stats1.get("subscribers"),
        }
    print(json.dumps(out, ensure_ascii=False, indent=2))
    if a.json:
        Path(a.json).write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    ok = out["failed"] == 0 and out["connected"] == a.connections and (out["delivery_ratio"] or 0) >= 0.99
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
