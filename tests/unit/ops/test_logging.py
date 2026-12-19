import io
import json
import logging

from mi.ops import logging as mlog


def test_redacts_common_secret_shapes():
    cases = [
        "GET https://finnhub.io/api/v1/quote?symbol=SAP&token=abcdef123456",
        "https://www.alphavantage.co/query?function=X&apikey=ZZZ999YYY",
        "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.abc.def",
        '{"api_key": "k-123456789", "x": 1}',
        "x-cg-demo-api-key: CG-abcdefgh",
        "postgresql://mi:supergeheim@db:5432/mi",
        "Cookie: mi_session=AAAABBBBCCCCDDDD",
        "sk-ant-api03-abcdefghijklmnopqrstuvwxyz",
        "password=Hunter2Hunter2",
    ]
    secrets = ["abcdef123456", "ZZZ999YYY", "eyJhbGciOiJIUzI1NiJ9", "k-123456789", "CG-abcdefgh", "supergeheim",
               "AAAABBBBCCCCDDDD", "abcdefghijklmnopqrstuvwxyz", "Hunter2Hunter2"]
    for text, secret in zip(cases, secrets):
        out = mlog.redact(text)
        assert secret not in out, (text, out)
        assert "***" in out


def test_harmless_text_untouched():
    t = "Job market.overview fertig: 12 Zeilen, input_tokens=120, session_date 2026-12-16"
    assert mlog.redact(t) == t


def test_registered_secret_values_are_masked():
    mlog.register_secret("ganz-eigener-wert-42")
    assert "ganz-eigener-wert-42" not in mlog.redact("Fehler mit ganz-eigener-wert-42 im Text")


def test_json_formatter_redacts_message_extra_and_traceback():
    buf = io.StringIO()
    h = logging.StreamHandler(buf)
    h.setFormatter(mlog.JsonFormatter())
    lg = logging.getLogger("mi.test.redact")
    lg.handlers, lg.propagate = [h], False
    lg.setLevel(logging.INFO)
    lg.info("Abruf %s", "https://x.test/?api_key=SECRET1234", extra={"headers": {"Authorization": "Bearer abcdefghij"},
                                                                       "provider": "fmp"})
    try:
        raise RuntimeError("token=TRACESECRET77")
    except RuntimeError:
        lg.exception("kaputt")
    lines = [json.loads(x) for x in buf.getvalue().splitlines()]
    raw = buf.getvalue()
    assert "SECRET1234" not in raw and "abcdefghij" not in raw and "TRACESECRET77" not in raw
    assert lines[0]["provider"] == "fmp" and lines[0]["headers"]["Authorization"] == "***"
    assert lines[1]["level"] == "ERROR" and "exc" in lines[1]
