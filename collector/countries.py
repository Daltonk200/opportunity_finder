"""Country data and country-group tokens shared with the dashboard.

Eligibility rules store a list of tokens. A token is either an ISO country code
("CM") or a group name ("AFRICA", "COMMONWEALTH", "DEVELOPING", ...).
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

TSV = Path(__file__).resolve().parent.parent / "shared" / "countries.tsv"

REGIONS = ["AFRICA", "ASIA", "EUROPE", "MIDDLE_EAST", "LATIN_AMERICA", "NORTH_AMERICA", "OCEANIA"]
GROUPS = REGIONS + [
    "NORTH_AFRICA", "WEST_AFRICA", "CENTRAL_AFRICA", "EAST_AFRICA", "SOUTHERN_AFRICA",
    "SUB_SAHARAN_AFRICA", "COMMONWEALTH", "FRANCOPHONE", "LDC", "DEVELOPING",
    "HIGH_INCOME", "EU",
]
FLAG_GROUPS = {"C": "COMMONWEALTH", "F": "FRANCOPHONE", "L": "LDC", "H": "HIGH_INCOME", "E": "EU"}


@dataclass
class Country:
    code: str
    name: str
    region: str
    subregion: str
    demonym: str
    aliases: list[str]
    groups: set[str] = field(default_factory=set)


@lru_cache(maxsize=1)
def countries() -> dict[str, Country]:
    out: dict[str, Country] = {}
    for line in TSV.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        parts = (line.split("\t") + [""] * 7)[:7]
        code, name, region, sub, flags, demonym, aliases = (p.strip() for p in parts)
        groups = {region}
        if region == "AFRICA":
            groups.add(f"{sub}_AFRICA")
            if sub != "NORTH":
                groups.add("SUB_SAHARAN_AFRICA")
        for f in filter(None, flags.split(",")):
            groups.add(FLAG_GROUPS[f])
        if "HIGH_INCOME" not in groups:
            groups.add("DEVELOPING")
        out[code] = Country(code, name, region, sub, demonym,
                            [a for a in aliases.split("|") if a], groups)
    return out


def members(token: str) -> set[str]:
    """Country codes covered by a token."""
    if token in countries():
        return {token}
    return {c.code for c in countries().values() if token in c.groups}


@lru_cache(maxsize=1)
def _name_patterns() -> list[tuple[re.Pattern, str]]:
    pats = []
    for c in countries().values():
        for n in [c.name, *c.aliases]:
            pats.append((n, c.code))
    # longest names first so "South Sudan" wins over "Sudan", "Guinea-Bissau" over "Guinea"
    pats.sort(key=lambda p: -len(p[0]))
    return [(re.compile(r"(?<![\w-])" + re.escape(n) + r"(?![\w-])", re.I if len(n) > 3 else 0), code)
            for n, code in pats]


def find_countries(text: str) -> list[str]:
    """Country codes mentioned by name in text (in order of first mention)."""
    found: dict[str, int] = {}
    taken: list[tuple[int, int]] = []
    for pat, code in _name_patterns():
        for m in pat.finditer(text):
            if any(s <= m.start() < e for s, e in taken):
                continue
            taken.append((m.start(), m.end()))
            found.setdefault(code, m.start())
    return sorted(found, key=found.get)


@lru_cache(maxsize=1)
def _demonym_pattern() -> list[tuple[re.Pattern, str]]:
    out = []
    for c in sorted(countries().values(), key=lambda c: -len(c.demonym)):
        if c.demonym and c.demonym not in ("Dominican", "Congolese", "Korean", "American"):
            out.append((re.compile(r"\b" + re.escape(c.demonym) + r"s?\b"), c.code))
    return out


def find_demonyms(text: str) -> list[str]:
    hits = []
    for pat, code in _demonym_pattern():
        if pat.search(text) and code not in hits:
            hits.append(code)
    return hits
