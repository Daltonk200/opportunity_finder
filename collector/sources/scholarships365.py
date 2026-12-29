"""Collector for scholarships365.info (custom site: sitemap + article pages)."""
from __future__ import annotations

import json
import logging
import re
from datetime import datetime, timezone
from typing import Iterator

from bs4 import BeautifulSoup

from ..textutil import clean_title
from .base import Http, RawPost

log = logging.getLogger(__name__)

BASE = "https://scholarships365.info"


class Scholarships365Source:
    key = "s365"

    def __init__(self, http: Http):
        self.http = http

    def _sitemap_urls(self) -> list[tuple[str, str]]:
        r = self.http.get(f"{BASE}/sitemap.xml")
        r.raise_for_status()
        maps = [m for m in re.findall(r"<loc>([^<]+)</loc>", r.text) if "article" in m]
        items: list[tuple[str, str]] = []
        for m in maps:
            for page in range(1, 50):
                url = re.sub(r"page=\d+", f"page={page}", m) if "page=" in m else m
                rr = self.http.get(url)
                if rr.status_code != 200:
                    break
                found = re.findall(r"<loc>([^<]+)</loc>\s*<lastmod>([^<]+)</lastmod>", rr.text)
                if not found:
                    break
                items.extend(found)
                if "page=" not in m or len(found) < 1000:
                    break
        return items

    def fetch(self, since: datetime, max_posts: int = 1000) -> Iterator[RawPost]:
        cutoff = since.date().isoformat()
        urls = sorted({(u, d[:10]) for u, d in self._sitemap_urls() if d[:10] >= cutoff},
                      key=lambda x: x[1], reverse=True)
        log.info("s365: %d articles changed since %s", len(urls), cutoff)
        for i, (url, _) in enumerate(urls[:max_posts]):
            try:
                post = self._read(url)
            except Exception as e:  # one bad page should not stop the run
                log.warning("s365: could not read %s: %s", url, e)
                continue
            if post and post.posted_at >= since:
                yield post

    def _read(self, url: str) -> RawPost | None:
        r = self.http.get(url)
        if r.status_code != 200:
            return None
        soup = BeautifulSoup(r.text, "lxml")
        published, headline, cats = None, None, []
        for tag in soup.find_all("script", type="application/ld+json"):
            try:
                data = json.loads(tag.string or "")
            except json.JSONDecodeError:
                continue
            for g in data.get("@graph", [data]) if isinstance(data, dict) else data:
                if g.get("@type") == "Article":
                    published = g.get("datePublished")
                    headline = g.get("headline")
                if g.get("@type") == "BreadcrumbList":
                    names = [e.get("name") or (e.get("item") or {}).get("name")
                             for e in g.get("itemListElement", [])]
                    cats = [n for n in names[1:-1] if n]
        body = soup.select_one(".detail-content") or soup.select_one("article") or soup.select_one("main")
        if not body or not published:
            return None
        h1 = soup.find("h1")
        title = clean_title(headline or (h1.get_text() if h1 else ""))
        posted = datetime.fromisoformat(published.replace("Z", "+00:00")).astimezone(timezone.utc)
        slug = url.rstrip("/").rsplit("/", 1)[-1]
        return RawPost(self.key, slug, url, title, posted, str(body), cats)
