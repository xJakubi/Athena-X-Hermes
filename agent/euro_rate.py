"""Euros per US dollar, from the European Central Bank's daily reference rates."""

from __future__ import annotations

import logging
import re
import time
from typing import Any, Optional

import httpx

from hermes_constants import get_hermes_home
from utils.files import atomic_json_write, read_json_or_empty

logger = logging.getLogger(__name__)

_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml"
_CACHE_SECONDS = 12 * 3600
_RETRY_SECONDS = 600
_DAY = re.compile(r"time=['\"](\d{4}-\d{2}-\d{2})['\"]")
_DOLLARS = re.compile(r"currency=['\"]USD['\"]\s+rate=['\"]([\d.]+)['\"]")
_failed_at: Optional[float] = None


def parse_rate(page: str) -> Optional[dict[str, Any]]:
    day, dollars = _DAY.search(page), _DOLLARS.search(page)
    return {"eur_per_usd": 1 / float(dollars[1]), "date": day[1]} if day and dollars and float(dollars[1]) > 0 else None


def euro_rate() -> Optional[dict[str, Any]]:
    """``{eur_per_usd, date}``; the last known rate when the bank does not answer, None when there never was one."""
    global _failed_at
    path = get_hermes_home() / "cache" / "euro_rate.json"
    known = read_json_or_empty(path)
    known = known if known.get("eur_per_usd") else {}
    fresh = time.time() - float(known.get("read_at") or 0) < _CACHE_SECONDS
    if not fresh and (_failed_at is None or time.monotonic() - _failed_at > _RETRY_SECONDS):
        try:
            page = httpx.get(_URL, timeout=6.0)
            page.raise_for_status()
            if rate := parse_rate(page.text):
                known = {**rate, "read_at": time.time()}
                path.parent.mkdir(parents=True, exist_ok=True)
                atomic_json_write(path, known)
        except (httpx.HTTPError, OSError) as exc:
            _failed_at = time.monotonic()
            logger.info("the euro rate could not be read: %s", exc)
    return {"eur_per_usd": known["eur_per_usd"], "date": known["date"]} if known else None
