"""Downloads for links people typed. The program runs inside a private network (or on somebody's computer),
so a link must never reach anything but the public web: every redirect is checked again."""
from __future__ import annotations

import ipaddress
import socket
import time
from urllib.parse import urljoin, urlsplit

import requests

from .base import Http

MAX_BYTES = 15_000_000
MAX_SECONDS = 60  # a server that sends one byte at a time must not hold us up


class NotPublic(Exception):
    """The address is not on the public web."""


class NoSuchHost(requests.ConnectionError):
    """The name does not exist (a typo, usually)."""


def check_public(url: str) -> None:
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname or parts.username or parts.port not in (None, 80, 443):
        raise NotPublic(url)
    try:
        found = socket.getaddrinfo(parts.hostname, parts.port or 443, type=socket.SOCK_STREAM)
    except (socket.gaierror, UnicodeError) as e:
        raise NoSuchHost(parts.hostname) from e
    for *_, addr in found:
        if not ipaddress.ip_address(addr[0].split("%")[0]).is_global:
            raise NotPublic(url)


class SafeHttp(Http):
    def __init__(self, *args, total: float | None = None, **kw):
        super().__init__(*args, **kw)
        self.until = time.monotonic() + total if total else None  # for a whole check, somebody is waiting

    def _send(self, url: str, **kw) -> requests.Response:
        end = time.monotonic() + MAX_SECONDS
        if self.until:
            end = min(end, self.until)
        for _ in range(6):
            left = end - time.monotonic()
            if left <= 0:
                raise requests.Timeout("out of time")
            check_public(url)
            r = self.s.get(url, timeout=min(self.timeout, max(left, 1)), allow_redirects=False, stream=True, **kw)
            if r.is_redirect:
                url, kw = urljoin(r.url, r.headers["Location"]), {}
                r.close()
                continue
            body = bytearray()
            for chunk in r.iter_content(65536):
                body += chunk
                if len(body) > MAX_BYTES or time.monotonic() > end:
                    r.close()
                    raise requests.RequestException("page too large or too slow")
            r._content = bytes(body)
            return r
        raise requests.TooManyRedirects(url)
