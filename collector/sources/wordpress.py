"""Collector for WordPress sites through their public REST API."""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Iterator

from ..textutil import clean_title
from .base import Http, RawPost

log = logging.getLogger(__name__)

# Categories that hold articles/guides, not opportunities.
SKIP_CATEGORIES = {
    "blog", "scholarship guidelines", "study visa", "tips for un jobs", "proposal writing",
    "uncategorized",
}


class WordPressSource:
    def __init__(self, key: str, base_url: str, http: Http):
        self.key = key
        self.base = base_url.rstrip("/")
        self.http = http
        self._cats: dict[int, str] | None = None

    def categories(self) -> dict[int, str]:
        if self._cats is None:
            self._cats = {}
            for page in range(1, 11):
                r = self.http.get(f"{self.base}/wp-json/wp/v2/categories",
                                  params={"per_page": 100, "page": page, "_fields": "id,name"})
                if r.status_code != 200:
                    break
                rows = r.json()
                for c in rows:
                    self._cats[c["id"]] = clean_title(c["name"])
                if len(rows) < 100:
                    break
        return self._cats

    def fetch(self, since: datetime, max_posts: int = 1000) -> Iterator[RawPost]:
        cats = self.categories()
        after = since.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")
        n = 0
        for page in range(1, 200):
            r = self.http.get(f"{self.base}/wp-json/wp/v2/posts", params={
                "per_page": 50, "page": page, "after": after, "orderby": "date", "order": "desc",
                "_fields": "id,date_gmt,link,title,content,categories",
            })
            if r.status_code == 400:  # past the last page
                break
            r.raise_for_status()
            rows = r.json()
            for p in rows:
                names = [cats.get(c, "") for c in p.get("categories", [])]
                if names and all(n_.lower() in SKIP_CATEGORIES for n_ in names):
                    continue
                yield RawPost(
                    source=self.key,
                    source_id=str(p["id"]),
                    url=p["link"],
                    title=clean_title(p["title"]["rendered"]),
                    posted_at=datetime.fromisoformat(p["date_gmt"]).replace(tzinfo=timezone.utc),
                    html=p["content"]["rendered"],
                    categories=[x for x in names if x],
                )
                n += 1
                if n >= max_posts:
                    return
            if len(rows) < 50:
                break
            log.info("%s: page %d done (%d posts)", self.key, page, n)
