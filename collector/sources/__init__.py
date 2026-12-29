from .base import Http, RawPost
from .generic import FeedSource, SitemapSource
from .safe import SafeHttp
from .scholarships365 import Scholarships365Source
from .wordpress import WordPressSource


def build_source(site: dict, delay: float = 1.0):
    """The collector for one row of the sites table. Links from members go through SafeHttp."""
    http = Http(delay=delay) if site["is_default"] else SafeHttp(delay=delay)
    kind = site["kind"]
    if kind == "s365":
        return Scholarships365Source(http)
    return {"wordpress": WordPressSource, "feed": FeedSource, "sitemap": SitemapSource}[kind](site["key"], site["endpoint"], http)
