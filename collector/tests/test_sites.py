"""Checking added sites, with a pretend web (no network)."""
import json
from datetime import datetime, timedelta, timezone

import pytest
import requests

from collector.sites import Refused, check
from collector.sources import safe
from collector.sources.article import read_article
from collector.sources.generic import FeedSource, xml

NOW = datetime.now(timezone.utc)


def page(body="", status=200, url=None, headers=None):
    r = requests.Response()
    r.status_code, r._content, r.url, r.encoding = status, body.encode(), url, "utf-8"
    r._content_consumed = True
    r.headers.update(headers or {})
    return r


class Web:
    def __init__(self, pages): self.pages = pages

    def get(self, url, **kw):
        r = self.pages.get(url, page("", 404))
        if isinstance(r, Exception):
            raise r
        r.url = r.url or url
        return r


def feed(titles, days_old=1):
    when = (NOW - timedelta(days=days_old)).strftime("%a, %d %b %Y %H:%M:%S +0000")
    items = "".join(f"<item><title>{t}</title><link>https://site.org/{i}</link><pubDate>{when}</pubDate>"
                    f"<description>{'words ' * 200}</description></item>" for i, t in enumerate(titles))
    return page(f"<?xml version='1.0'?><rss><channel>{items}</channel></rss>")


HOME = "<html><head><title>Good Site - Home</title></head><body>" + "<p>Welcome to the site.</p>" * 200 + "</body></html>"
GOOD = ["PhD Scholarship 2027", "Summer Internship at CERN", "Fellowship for writers", "News of the week"]


def run(pages, url="https://site.org", taken=lambda h: None, ai=None):
    return check(url, taken, ai, http=Web(pages))


def code(*a, **kw):
    with pytest.raises(Refused) as e:
        run(*a, **kw)
    assert e.value.problem["title"] and e.value.problem["fix"]
    return e.value.problem["code"]


def test_an_admin_can_vouch_for_a_site_but_not_open_a_locked_one():
    news = {"https://site.org": page(HOME), "https://site.org/feed": feed(["Chicken soup", "Best pans", "Rice at home"])}
    assert code(news) == "not_opportunities"
    assert check("https://site.org", lambda h: None, None, http=Web(news), approved=True)["kind"] == "feed"
    for pages, want in (({"https://site.org": page("no", 403)}, "blocked"), ({"https://site.org": page(HOME)}, "no_posts")):
        with pytest.raises(Refused) as e:
            check("https://site.org", lambda h: None, None, http=Web(pages), approved=True)
        assert e.value.problem["code"] == want


def test_opportunity_site_is_taken():
    found = run({"https://site.org": page(HOME), "https://site.org/feed": feed(GOOD)}, "site.org")
    assert (found["kind"], found["host"], found["name"]) == ("feed", "site.org", "Good Site")


def test_wordpress_is_preferred():
    rows = [{"id": i, "date_gmt": NOW.strftime("%Y-%m-%dT%H:%M:%S"), "link": f"https://site.org/{i}", "title": {"rendered": t},
             "content": {"rendered": "x"}, "categories": []} for i, t in enumerate(GOOD)]
    base = "https://site.org/wp-json/wp/v2/"
    found = run({"https://site.org": page(HOME), base + "posts": page(json.dumps(rows)), base + "categories": page("[]")})
    assert found["kind"] == "wordpress"


@pytest.mark.parametrize("pages,expected", [
    ({"https://site.org": page(HOME), "https://site.org/feed": feed(["Best pasta", "Ten soups", "Cake"])}, "not_opportunities"),
    ({"https://site.org": page(HOME), "https://site.org/feed": feed(GOOD, 400)}, "asleep"),
    ({"https://site.org": page("<form><input type=password></form>")}, "login"),
    ({"https://site.org": page(HOME, url="https://site.org/login?next=/")}, "login"),
    ({"https://site.org": page("", 401)}, "login"),
    ({"https://site.org": page("<title>Just a moment...</title>", 403)}, "blocked"),
    ({"https://site.org": page(HOME), "https://site.org/robots.txt": page("User-agent: *\nDisallow: /"), "https://site.org/feed": feed(GOOD)}, "blocked"),
    ({"https://site.org": page(HOME)}, "no_posts"),
    ({"https://site.org": page("", 503)}, "down"),
    ({"https://site.org": requests.ConnectTimeout()}, "down"),
    ({"https://site.org": safe.NoSuchHost()}, "not_found"),
    ({"https://site.org": safe.NotPublic()}, "bad_link"),
])
def test_every_refusal_has_its_own_reason(pages, expected):
    assert code(pages) == expected


@pytest.mark.parametrize("url", ["hello world", "localhost", "ftp://site.org", ""])
def test_not_an_address(url):
    assert code({}, url) == "bad_link"


def test_social_networks_need_a_login():
    assert code({}, "https://www.facebook.com/groups/x") == "login"


def test_known_site_is_not_added_twice():
    assert code({}, "https://www.site.org/x", taken=lambda h: {"name": "Good Site", "by": "Ada added it."} if h == "site.org" else None) == "duplicate"


@pytest.mark.parametrize("url", ["http://127.0.0.1/", "http://10.0.0.5/", "http://169.254.169.254/latest", "http://[::1]/", "file:///etc/passwd",
                                 "http://user:pw@example.org/", "http://example.org:8080/"])
def test_private_addresses_are_never_opened(url):
    with pytest.raises(safe.NotPublic):
        safe.check_public(url)


def test_redirect_to_a_private_address_is_stopped(monkeypatch):
    monkeypatch.setattr(safe.socket, "getaddrinfo", lambda host, *a, **k: [(0, 0, 0, "", ("93.184.216.34" if host == "site.org" else host, 0))])
    http = safe.SafeHttp(delay=0, tries=1)
    monkeypatch.setattr(http.s, "get", lambda url, **kw: page("", 302, url, {"Location": "http://127.0.0.1:54321/"}))
    with pytest.raises(safe.NotPublic):
        http.get("https://site.org/")


def test_feed_file_cannot_read_local_files():
    doc = xml('<!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><rss><item><title>a&e;b</title></item></rss>')
    assert "root:" not in doc.get_text()


def test_short_feed_text_is_completed_from_the_page():
    short = page(f"<rss><item><title>A grant</title><link>https://site.org/a</link><pubDate>{NOW:%a, %d %b %Y %H:%M:%S} +0000</pubDate><description>Read more</description></item></rss>")
    full = page(f"<h1>A grant</h1><article><p>{'Open to all countries. ' * 40}</p></article>")
    (post,) = FeedSource("k", "https://site.org/feed", Web({"https://site.org/feed": short, "https://site.org/a": full})).fetch(NOW - timedelta(days=2))
    assert "Open to all countries" in post.html


def test_article_without_known_container():
    title, when, body = read_article(f'<meta property="article:published_time" content="2026-12-01T10:00:00Z"><h1>Big grant</h1><div><p>{"text " * 200}</p></div>')
    assert title == "Big grant" and when.day == 1 and "text" in body
