"""Finds the post inside a web page of a site we have never seen."""
from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

from bs4 import BeautifulSoup

from ..textutil import clean_title

BODY = ["[itemprop=articleBody]", ".entry-content", ".post-content", ".article-content", ".td-post-content",
        ".post-body", ".article-body", ".blog-content", "article", "main"]


def parse_date(value) -> datetime | None:
    if not value:
        return None
    value = str(value).strip()
    try:
        d = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        try:
            d = parsedate_to_datetime(value)  # "Mon, 28 Dec 2026 10:00:00 +0000", the RSS way
        except (ValueError, TypeError, IndexError):
            return None
    d = d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    d = d.astimezone(timezone.utc)
    return d if d.year >= 2000 else None


def _graph(soup: BeautifulSoup):
    for tag in soup.find_all("script", type="application/ld+json"):
        try:
            data = json.loads(tag.string or "")
        except json.JSONDecodeError:
            continue
        for item in data if isinstance(data, list) else [data]:
            if isinstance(item, dict):
                yield from (g for g in item.get("@graph") or [item] if isinstance(g, dict))


def read_article(html: str) -> tuple[str, datetime | None, str] | None:
    """(title, published, body html), or None when the page holds no post."""
    soup = BeautifulSoup(html or "", "lxml")
    published = next((d for g in _graph(soup) if (d := parse_date(g.get("datePublished")))), None)
    if not published:
        meta = soup.find("meta", property="article:published_time") or soup.find("meta", itemprop="datePublished")
        published = parse_date(meta.get("content")) if meta else None
    if not published:
        t = soup.find("time", attrs={"datetime": True})
        published = parse_date(t["datetime"]) if t else None
    h1 = soup.find("h1")
    og = soup.find("meta", property="og:title")
    title = clean_title(h1.get_text() if h1 and h1.get_text(strip=True) else (og.get("content") if og else "") or "")
    body = next((b for sel in BODY for b in soup.select(sel) if len(b.get_text(" ", strip=True)) > 400), None)
    if body is None:  # no usual container: the element holding the most paragraph text
        size: dict = {}
        for p in soup.find_all("p"):
            if p.parent is not None:
                size[p.parent] = size.get(p.parent, 0) + len(p.get_text(strip=True))
        best = max(size, key=size.get, default=None)
        body = best if best is not None and size[best] > 400 else None
    if body is None or len(title) < 5:
        return None
    return re.sub(r"\s+", " ", title), published, str(body)
