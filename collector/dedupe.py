"""Spot the same opportunity posted on several sites."""
from __future__ import annotations

import re

from functools import lru_cache

from .countries import countries, find_countries

GENERIC = {
    "the", "a", "an", "and", "of", "for", "in", "at", "to", "on", "by", "with", "from", "apply", "applications",
    "application", "open", "now", "call", "fully", "funded", "partially", "program", "programme", "fellow",
    "scholarship", "internship", "conference", "summit", "award", "grant", "prize", "young", "youth", "student",
    "international", "global", "summer", "is", "are", "your", "you", "free", "online", "paid", "new", "opportunity",
    "university", "leader", "emerging", "world", "worldwide", "student", "position", "phd", "master", "bachelor",
    "undergraduate", "graduate", "research", "cash", "win", "up", "per", "month", "seat", "funding",
    "erasmus", "mundus", "joint", "study", "school", "foundation", "fund", "institute", "center", "centre",
    "early", "career", "professional", "scholar", "researcher", "women", "science", "government", "cohort",
    "doctoral", "postdoctoral", "masters", "degree", "challenge", "competition", "training", "course",
    "how", "announce", "full", "time", "full-time", "year", "week", "day", "camp", "exchange", "network",
    # topics and places many different programmes share
    "ai", "artificial", "intelligence", "tech", "technology", "digital", "innovation", "health", "public",
    "climate", "policy", "africa", "african", "west", "east", "regional", "media", "led", "usd", "entrepreneur",
}


def _stem(w: str) -> str:
    for suf in ("ships", "ship", "s"):
        if w.endswith(suf) and len(w) - len(suf) >= 3:
            return w[: -len(suf)]
    return w


@lru_cache(maxsize=1)
def _generic_stems() -> set[str]:
    return GENERIC | {_stem(w) for w in GENERIC}


@lru_cache(maxsize=1)
def _country_words() -> set[str]:
    out = set()
    for c in countries().values():
        for n in [c.name, *c.aliases]:
            out |= {_stem(w) for w in re.split(r"[^a-z]+", n.lower()) if w}
    return out


@lru_cache(maxsize=20000)
def tokens(title: str) -> tuple[frozenset[str], frozenset[str]]:
    """(distinctive words, country codes) of a title."""
    t = title.lower()
    codes = {c.lower() for c in find_countries(title)}
    t = re.sub(r"\b20\d\d\b|[/–—|:()\[\],.!?’'\"&+-]", " ", t)
    words = {_stem(w) for w in t.split() if len(w) > 1}
    words = {"programme" if w == "program" else w for w in words}
    words = {w for w in words if w not in _generic_stems() and w not in _country_words() and not w.isdigit()}
    return frozenset(words), frozenset(codes)


def is_duplicate(a_title: str, b_title: str, a_deadline: str | None, b_deadline: str | None) -> bool:
    (aw, ac), (bw, bc) = tokens(a_title), tokens(b_title)
    shared_words = aw & bw
    same_deadline = bool(a_deadline and a_deadline == b_deadline)
    if not shared_words:
        return False
    if len(shared_words) == 1:
        # one shared name ("Hurford") is enough only if it is all the shorter title has, and the deadline agrees
        return same_deadline and (aw <= bw or bw <= aw)
    a, b = aw | ac, bw | bc
    containment = len(a & b) / min(len(a), len(b))
    return containment >= 0.75 or (same_deadline and containment >= 0.5)


def dedupe_key(title: str) -> str:
    w, c = tokens(title)
    return " ".join(sorted(w | c))
