from __future__ import annotations

import logging
import time
from dataclasses import dataclass, field
from datetime import datetime

import requests

log = logging.getLogger(__name__)

USER_AGENT = "OpportunityFilter/1.0 (personal non-commercial reader; polite crawler)"


@dataclass
class RawPost:
    source: str            # short site key, e.g. "ofa"
    source_id: str
    url: str
    title: str
    posted_at: datetime
    html: str
    categories: list[str] = field(default_factory=list)


class Http:
    """requests.Session with a polite delay and simple retries."""

    def __init__(self, delay: float = 1.0, timeout: float = 30, tries: int = 3):
        self.s = requests.Session()
        self.s.headers["User-Agent"] = USER_AGENT
        self.delay = delay
        self.timeout = timeout
        self.tries = tries
        self._last = 0.0

    def _send(self, url: str, **kw) -> requests.Response:
        return self.s.get(url, timeout=self.timeout, **kw)

    def get(self, url: str, **kw) -> requests.Response:
        for attempt in range(self.tries):
            wait = self.delay - (time.monotonic() - self._last)
            if wait > 0:
                time.sleep(wait)
            self._last = time.monotonic()
            try:
                r = self._send(url, **kw)
            except requests.RequestException as e:
                if attempt + 1 == self.tries:
                    raise
                log.warning("GET %s failed (%s), retry %d", url, e, attempt + 1)
                time.sleep(3 * (attempt + 1))
                continue
            if r.status_code in (429, 500, 502, 503, 504) and attempt + 1 < self.tries:
                log.warning("GET %s -> %s, retry %d", url, r.status_code, attempt + 1)
                time.sleep(5 * (attempt + 1))
                continue
            return r
        raise AssertionError("unreachable")
