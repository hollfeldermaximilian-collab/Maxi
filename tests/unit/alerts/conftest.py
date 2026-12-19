"""Fixtures für Alarm-Tests (F-ALERTS)."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "unit" / "alerts"))

import alerts_testlib  # noqa: E402


@pytest.fixture()
def clock(monkeypatch):
    return alerts_testlib.install_clock(monkeypatch)


@pytest.fixture()
def ah():
    return alerts_testlib
