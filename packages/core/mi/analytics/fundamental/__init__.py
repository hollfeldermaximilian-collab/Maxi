"""Fundamentalanalyse und Bewertung (Kap. 06). Vertrag siehe docs/CONTRACTS.md §5."""
from __future__ import annotations

from .data import LABELS, FundamentalData, canonical, load
from .dcf import DcfError, beta, explain, multiples
from .dcf import compute as dcf
from .dcf import defaults as dcf_defaults
from .service import classify, compute_ratios, factor_scores, snapshot

__all__ = ["snapshot", "factor_scores", "dcf", "dcf_defaults", "multiples", "explain", "DcfError", "beta",
           "load", "canonical", "LABELS", "FundamentalData", "classify", "compute_ratios"]
