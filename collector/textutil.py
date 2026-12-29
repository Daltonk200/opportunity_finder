"""Turn post HTML into plain text and pull out the parts that matter."""
from __future__ import annotations

import html as htmllib
import re

from bs4 import BeautifulSoup

BLOCK_TAGS = ["p", "li", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "div", "br", "section", "blockquote"]
DROP_TAGS = ["script", "style", "noscript", "iframe", "form", "svg", "figure", "aside", "nav", "button"]


def html_to_text(raw: str) -> str:
    """Plain text with one line per block, so headings stay on their own line."""
    soup = BeautifulSoup(raw or "", "lxml")
    for t in soup(DROP_TAGS):
        t.decompose()
    for h in soup.find_all(["h1", "h2", "h3", "h4", "h5", "h6"]):
        h.insert_before("\n## ")
    for t in soup.find_all(BLOCK_TAGS):
        t.insert_after("\n")
    text = soup.get_text("")
    text = htmllib.unescape(text).replace("\xa0", " ").replace("​", "")
    lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in text.splitlines()]
    out, blank = [], False
    for ln in lines:
        if not ln or ln == "##":
            blank = True
            continue
        if blank and out:
            out.append("")
        out.append(ln)
        blank = False
    return "\n".join(out).strip()


def clean_title(raw: str) -> str:
    return re.sub(r"\s+", " ", htmllib.unescape(BeautifulSoup(raw or "", "lxml").get_text())).strip()


ELIG_HEAD = re.compile(
    r"^(##\s*)?(\d+\.\s*)?(eligib|who (can|should|may) (apply|consider)|requirements?\b|candidate eligibility|"
    r"selection criteria|qualifications|target (applicants|participants)|who is eligible|eligible (countries|applicants|fields))",
    re.I,
)
SKIP_HEAD = re.compile(r"^##\s*(\d+\.\s*)?(frequently asked|faq|conclusion|related|share|similar|you may also)", re.I)


def eligibility_text(text: str, limit: int = 3500) -> str:
    """Sections that describe who can apply (falls back to an empty string)."""
    lines = text.splitlines()
    chunks: list[str] = []
    i = 0
    while i < len(lines):
        if ELIG_HEAD.match(lines[i]) and len(lines[i]) < 120:
            block = [lines[i]]
            j = i + 1
            while j < len(lines) and not (lines[j].startswith("## ") and not ELIG_HEAD.match(lines[j])):
                block.append(lines[j])
                j += 1
            chunks.append("\n".join(block))
            i = j
        else:
            i += 1
    out = "\n\n".join(chunks)
    return out[:limit]


REQ_LINE = re.compile(
    r"eligib|national|citizen|countr|resident|\bage\b|aged\b|years? old|born (on|after|before)|\d+\s*(\+|or more)?\s*years|"
    r"degree|bachelor|master|ph\.?d|doctora|diploma|undergrad|postgrad|student|enrol|graduat|"
    r"women|female|language|english|french|ielts|experience|deadline|closing date|apply by|\bfees?\b|fund|stipend|"
    r"salary|\bpaid\b|prize|\bmust\b|require|open to|right to work|visa|remote|online|virtual|in[- ]person|team|founder",
    re.I)


MONTHS = "january|february|march|april|may|june|july|august|september|october|november|december"
DATE_LINE = re.compile(rf"\b(\d{{1,2}}(st|nd|rd|th)?\s+(of\s+)?({MONTHS})|({MONTHS})\s+\d{{1,2}})\b", re.I)


def compact_for_ai(title: str, text: str, limit: int = 9000) -> str:
    """What the AI reads: the whole post when it is short, else the intro plus every line that can hold a
    requirement. Eligibility lines come first in the budget, so a long article cannot push them out."""
    cut = re.search(r"^##\s*(\d+\.\s*)?(frequently asked|faq|conclusion)", text, re.I | re.M)
    body = text[: cut.start()] if cut else text
    head = f"TITLE: {title}\n\n"
    room = limit - len(head)
    if len(body) <= room:
        return head + body
    lines = body.splitlines()
    keep: set[int] = set()
    used = 0

    def take(idx) -> None:
        nonlocal used
        for n in idx:
            size = min(len(lines[n]), 400) + 1
            if n not in keep and lines[n] and used + size <= room:
                keep.add(n)
                used += size

    intro = end = 0
    while end < len(lines) and intro < 1500:
        intro += len(lines[end])
        end += 1
    take(range(end))
    # From each eligibility heading on, everything (sub-headings included) for about a screenful.
    for n, ln in enumerate(lines):
        if ELIG_HEAD.match(ln) and len(ln) < 120:
            size = 0
            for m in range(n, len(lines)):
                size += len(lines[m])
                if size > 3000:
                    break
                take([m])
    take(n for n, ln in enumerate(lines) if len(ln) < 160 and DATE_LINE.search(ln))
    take(n for n, ln in enumerate(lines) if len(ln) < 160 and REQ_LINE.search(ln))
    take(n for n, ln in enumerate(lines) if REQ_LINE.search(ln))
    return head + "\n".join(lines[n][:400] for n in sorted(keep))
