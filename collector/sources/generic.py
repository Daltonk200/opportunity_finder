"""Collectors for sites members add: a feed (RSS or Atom), or a sitemap with article pages."""
from __future__ import annotations

import logging
import re
from datetime import datetime
from typing import Iterator
from urllib.parse import urljoin, urlsplit

import requests
from bs4 import BeautifulSoup

from ..textutil import clean_title
from .article import parse_date, read_article
from .base import Http, RawPost
from .safe import NotPublic

log = logging.getLogger(__name__)
SHORT = 700  # characters: a feed that only gives the first lines; the page has the rest


def xml(text: str) -> BeautifulSoup:
    # Without a DOCTYPE no entity can be declared, so a hostile file cannot pull in local files or blow up.
    return BeautifulSoup(re.sub(r"<!DOCTYPE[^>\[]*(\[.*?\])?\s*>", "", text, flags=re.S | re.I), "xml")


def _text(node, *names: str) -> str:
    for n in names:
        t = node.find(n)
        if t and t.get_text(strip=True):
            return t.get_text().strip()
    return ""


class _Pages:
    def __init__(self, key: str, endpoint: str, http: Http):
        self.key, self.endpoint, self.http = key, endpoint, http

    def _page(self, url: str) -> tuple[str, datetime | None, str] | None:
        try:
            r = self.http.get(url)
        except (requests.RequestException, NotPublic) as e:
            log.warning("%s: could not read %s: %s", self.key, url, e)
            return None
        return read_article(r.text) if r.status_code == 200 else None


class FeedSource(_Pages):
    def fetch(self, since: datetime, max_posts: int = 200, full: bool = True) -> Iterator[RawPost]:
        r = self.http.get(self.endpoint)
        r.raise_for_status()
        n = 0
        for it in xml(r.content.decode(r.encoding if r.encoding and r.encoding.lower() != "iso-8859-1" else "utf-8", "replace")).find_all(["item", "entry"]):
            link = _text(it, "link")
            if not link:
                tag = next((x for x in it.find_all("link") if x.get("rel", "alternate") == "alternate"), None)
                link = (tag.get("href") if tag else "") or ""
            url = urljoin(self.endpoint, link)
            posted = parse_date(_text(it, "pubDate", "published", "dc:date", "date", "updated"))
            title, html = clean_title(_text(it, "title")), _text(it, "content:encoded", "encoded", "content", "description", "summary")
            if not link or not url.startswith("http") or not title or (posted and posted < since):
                continue
            if (full and len(BeautifulSoup(html, "lxml").get_text()) < SHORT) or not posted:
                page = self._page(url)
                if page:
                    posted, html = posted or page[1], page[2]
            if not posted or posted < since:
                continue
            yield RawPost(self.key, url[:300], url, title, posted, html,
                          [clean_title(c.get_text() or c.get("term") or "") for c in it.find_all("category")][:12])
            n += 1
            if n >= max_posts:
                return


LISTING = re.compile(r"/(tag|tags|topics?|regions?|countr(y|ies)|organi[sz]ations?|members?|users?|category|categories|author|page|search|about|contact|privacy|terms|login|cart|shop)(/|$|-)", re.I)


class SitemapSource(_Pages):
    def _entries(self, url: str, depth: int = 0) -> list[tuple[str, datetime]]:
        r = self.http.get(url)
        if r.status_code != 200:
            return []
        doc = xml(r.text)
        rows = [(_text(n, "loc"), parse_date(_text(n, "lastmod"))) for n in doc.find_all(["url", "sitemap"])]
        if doc.find("sitemapindex") and depth == 0:
            subs = [(u, d) for u, d in rows if u and not re.search(r"(tag|categor|author|image|video|product)", u, re.I)]
            subs.sort(key=lambda x: (x[1] is not None, x[1] or 0, x[0]), reverse=True)
            return [e for u, _ in subs[:4] for e in self._entries(u, 1)]
        host = urlsplit(self.endpoint).hostname or ""
        return [(u, d) for u, d in rows if u and d and (urlsplit(u).hostname or "").endswith(host.removeprefix("www."))
                and len(urlsplit(u).path) > 8 and not LISTING.search(urlsplit(u).path)]

    def fetch(self, since: datetime, max_posts: int = 60) -> Iterator[RawPost]:
        rows = sorted({(u, d) for u, d in self._entries(self.endpoint) if d >= since}, key=lambda x: x[1], reverse=True)
        n = misses = 0
        for url, changed in rows[:max_posts * 2]:
            page = self._page(url)
            misses = 0 if page else misses + 1
            if misses >= 5:  # not article pages, or a server that has had enough
                return
            if not page:
                continue
            title, published, html = page
            posted = published or changed
            if posted < since:
                continue
            yield RawPost(self.key, url[:300], url, title, posted, html, [])
            n += 1
            if n >= max_posts:
                return
