"""Free, rule-based extraction of requirements from a post.

Every function returns None when it is not sure, so the AI step (or the
"check yourself" label on the dashboard) can take over.
"""
from __future__ import annotations

import re
from datetime import date, datetime

from .countries import countries, find_countries, find_demonyms
from .textutil import eligibility_text

MONTHS = {m: i for i, m in enumerate(
    ["january", "february", "march", "april", "may", "june", "july", "august",
     "september", "october", "november", "december"], 1)}
MONTHS.update({k[:3]: v for k, v in list(MONTHS.items())})
MONTHS["sept"] = 9
MON = r"(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
DAY = r"(\d{1,2})(?:st|nd|rd|th)?"
DATE_RES = [
    # 20 January 2027 / 1st of February, 2027
    re.compile(DAY + r"\s+(?:of\s+)?" + MON + r",?\s+(\d{4})", re.I),
    # January 20, 2027 / January 20th 2027
    re.compile(MON + r"\.?\s+" + DAY + r",?\s+(\d{4})", re.I),
    # 2027-01-20
    re.compile(r"(\d{4})-(\d{2})-(\d{2})"),
    # 20/01/2027 (day first, the usual format on these sites)
    re.compile(r"\b(\d{1,2})/(\d{1,2})/(\d{4})\b"),
]
DATE_NO_YEAR = [
    re.compile(DAY + r"\s+(?:of\s+)?" + MON + r"\b(?!,?\s+\d{4})", re.I),
    re.compile(MON + r"\.?\s+" + DAY + r"\b(?!,?\s+\d{4})(?!\d)", re.I),
]


def _mk(y: int, m: int, d: int) -> date | None:
    try:
        return date(y, m, d)
    except ValueError:
        return None


def find_dates(s: str, ref: date | None = None) -> list[tuple[int, date]]:
    """All dates in s, as (position, date). Dates without a year get the next one after ref."""
    out: list[tuple[int, date]] = []
    taken: list[tuple[int, int]] = []
    for i, rx in enumerate(DATE_RES):
        for m in rx.finditer(s):
            g = m.groups()
            if i == 0:
                dt = _mk(int(g[2]), MONTHS[g[1].lower()[:3]], int(g[0]))
            elif i == 1:
                dt = _mk(int(g[2]), MONTHS[g[0].lower()[:3]], int(g[1]))
            elif i == 2:
                dt = _mk(int(g[0]), int(g[1]), int(g[2]))
            else:
                dt = _mk(int(g[2]), int(g[1]), int(g[0]))
            if dt and not any(a <= m.start() < b for a, b in taken):
                out.append((m.start(), dt))
                taken.append((m.start(), m.end()))
    if ref:
        for i, rx in enumerate(DATE_NO_YEAR):
            for m in rx.finditer(s):
                if any(a <= m.start() < b for a, b in taken):
                    continue
                g = m.groups()
                mon = MONTHS[(g[1] if i == 0 else g[0]).lower()[:3]]
                day = int(g[0] if i == 0 else g[1])
                dt = _mk(ref.year, mon, day)
                if dt and dt < ref:
                    dt = _mk(ref.year + 1, mon, day)
                if dt:
                    out.append((m.start(), dt))
                    taken.append((m.start(), m.end()))
    return sorted(out)


DEADLINE_WORD = re.compile(
    r"(application\s+)?(deadline|closing date|applications? (close|closes|closing|due)|apply (by|before)|"
    r"submit (your application|applications?) (by|before)|last date to apply|due date)",
    re.I,
)
ROLLING = re.compile(r"(deadline\s*[:\-–]?\s*(unspecified|not specified|ongoing|rolling|open|varies|n/?a))|"
                     r"rolling (basis|admissions?|deadline)|no (fixed )?deadline|open until filled", re.I)


def extract_deadline(text: str, posted: date) -> dict:
    """Main deadline plus every deadline-looking date we can find."""
    cands: list[tuple[int, date, str]] = []  # (priority, date, snippet)
    for m in DEADLINE_WORD.finditer(text):
        after = text[m.end(): m.end() + 90]
        line_start = text.rfind("\n", 0, m.start()) + 1
        before = text[max(line_start, m.start() - 70): m.start()]
        dates_after = find_dates(after, posted)
        prio = 0 if re.match(r"\s*[:\-–]", after) else 1  # "Deadline: <date>" is the strongest form
        if dates_after:
            cands.append((prio, dates_after[0][1], (m.group(0) + after)[:120]))
        else:
            dates_before = find_dates(before, posted)
            if dates_before:
                cands.append((2, dates_before[-1][1], (before + m.group(0))[-120:]))
    # dates long before the post went up are from a previous cycle
    cands = [c for c in cands if (c[1] - posted).days > -3 and c[1].year <= posted.year + 3]
    if not cands:
        if ROLLING.search(text):
            return {"deadline": None, "deadline_status": "rolling", "deadlines": []}
        return {"deadline": None, "deadline_status": "unknown", "deadlines": []}
    cands.sort(key=lambda c: (c[0],))
    best_prio = cands[0][0]
    primary = min(c[1] for c in cands if c[0] == best_prio)
    alldl = sorted({c[1] for c in cands})
    return {
        "deadline": primary.isoformat(),
        "deadline_status": "date",
        "deadlines": [d.isoformat() for d in alldl],
    }


# ---------------------------------------------------------------- age

AGE_NUM = r"(1[0-9]|[2-6][0-9])"
AGE_RANGE = [
    re.compile(r"(?:aged?|ages(?: of)?|age(?:d)? between|between the ages of|between)\s*(?:between\s*)?" + AGE_NUM +
               r"\s*(?:years?\s*(?:old\s*)?)?(?:–|-|—|to|and)\s*" + AGE_NUM, re.I),
    re.compile(r"\b" + AGE_NUM + r"\s*(?:–|-|—|to)\s*" + AGE_NUM + r"\s*(?:years|yrs)", re.I),
]
AGE_MAX = [
    re.compile(r"(?:under|below|younger than|not (?:be )?older than|no older than|maximum age(?: of)?|up to(?: the age of)?|not (?:have )?(?:exceed|reached?)(?:ed)?(?: the age of)?)\s*(?:the age of\s*)?" + AGE_NUM, re.I),
    re.compile(r"\b" + AGE_NUM + r"\s*(?:years(?: old| of age)?|yrs)?\s*(?:or|and)\s*(?:younger|below|under|less)", re.I),
    re.compile(r"aged?\s*" + AGE_NUM + r"\s*(?:or|and)\s*(?:under|below|younger)", re.I),
]
AGE_MIN = [
    re.compile(r"(?:at least|minimum age(?: of)?|over(?: the age of)?|older than|above(?: the age of)?)\s*" + AGE_NUM + r"\s*(?:years|yrs)?", re.I),
    re.compile(r"\b" + AGE_NUM + r"\s*(?:years(?: old| of age)?|yrs)?\s*(?:or|and)\s*(?:older|above|over)", re.I),
]
NOT_A_LIMIT = re.compile(r"must have|require|need|parental|consent|guardian|accompan|children|kids|students? under", re.I)


def extract_age(text: str) -> tuple[int | None, int | None]:
    lo, hi = None, None
    for rx in AGE_RANGE:
        for m in rx.finditer(text):
            a, b = int(m.group(1)), int(m.group(2))
            if 10 <= a < b <= 70 and not NOT_A_LIMIT.search(text[m.end(): m.end() + 40]):
                return a, b
    for rx in AGE_MAX:
        for m in rx.finditer(text):
            ctx = text[max(0, m.start() - 40): m.end() + 40]
            if NOT_A_LIMIT.search(ctx) or not re.search(r"age|aged|years|old|applicant|candidate|youth|young", ctx, re.I):
                continue
            hi = int(m.group(1))
            break
        if hi:
            break
    for rx in AGE_MIN:
        for m in rx.finditer(text):
            ctx = text[max(0, m.start() - 40): m.end() + 40]
            if not re.search(r"\bage|aged|years old|years of age", ctx, re.I) or re.search(r"experience", ctx, re.I):
                continue
            lo = int(m.group(1))
            break
        if lo:
            break
    if lo and hi and lo >= hi:
        return None, None
    return lo, hi


# ---------------------------------------------------------------- type

TYPE_RULES = [
    ("guide", r"\b(how to|tips|guide|step[- ]by[- ]step|list of|documents? required|best \w+ for|without ielts|study in \w+ without)\b"),
    ("job", r"\b(job vacanc|vacancies|recruitment|job opening|we are hiring|careers? at)\b"),
    ("internship", r"\b(internships?|trainee|graduate programme|graduate program|young professionals? program)"),
    ("conference", r"\b(conference|summit|forum|congress|convention|model united nations|\bmun\b|youth assembly)\b"),
    ("exchange", r"\b(exchange program|summer school|winter school|summer program|camp|study tour|cultural exchange)"),
    ("fellowship", r"\bfellow(ship)?s?\b"),
    ("scholarship", r"\b(scholarships?|bursar(y|ies)|studentships?|tuition)\b"),
    ("competition", r"\b(competition|contest|challenge|hackathon|prize|olympiad|essay)\b"),
    ("grant", r"\b(grants?|funding|fund\b|seed fund|accelerator|incubat)"),
    ("award", r"\b(awards?)\b"),
    ("training", r"\b(training|course|bootcamp|academy|masterclass|workshop|certificat)"),
    ("volunteer", r"\b(volunteer)"),
]
CATEGORY_TYPES = {
    "conferences": "conference", "internships": "internship", "fellowships": "fellowship", "fellowship": "fellowship",
    "exchange programs, summer schools & camps": "exchange", "trainings": "training", "training": "training",
    "online courses": "training", "short courses": "training", "competitions": "competition", "competition": "competition",
    "contests": "competition", "grants": "grant", "jobs": "job", "scholarships": "scholarship", "awards": "award",
    "volunteering": "volunteer", "innovation programme": "grant",
}


def extract_type(title: str, categories: list[str]) -> str:
    t = title.lower()
    for typ, rx in TYPE_RULES:
        if typ == "guide" and re.search(rx, t) and not re.search(r"\b20\d\d\b", t):
            return "guide"
    # title words are more specific than site categories ("Fellowship" posted under "Scholarships")
    for typ, rx in TYPE_RULES[1:]:
        if re.search(rx, t):
            return typ
    for c in categories:
        cl = c.lower()
        if cl in CATEGORY_TYPES:
            return CATEGORY_TYPES[cl]
        if "scholarship" in cl:
            return "scholarship"
    return "other"


# ---------------------------------------------------------------- nationality

ALL_NATIONS = re.compile(
    r"(all|any) (nationalit(y|ies)|countr(y|ies))|open to (applicants|candidates|individuals|students|participants|people|everyone|youth|young people)? ?(from|of|in) (all|any|around the world|across the world)|"
    r"open (to|for) (all|everyone|international)|from (around|across) the world|worldwide|irrespective of (their )?nationality|regardless of (their )?(nationality|country)|"
    r"international (students|applicants|candidates) (are|can|may)|globally open|no nationality restriction",
    re.I,
)
NEGATION = re.compile(r"\b(except|excluding|exclusion|not eligible|ineligible|are not open|cannot apply|can ?not apply|is not open)\b", re.I)
EXCLUSION = re.compile(r"\b(except|excluding|exclusion|not eligible|ineligible|are not open|cannot apply|can ?not apply|is not open|restricted to|only open to|only for|limited to|must be (a )?(citizens?|nationals?|residents?))\b", re.I)
AFRICA_ONLY = re.compile(r"(citizens?|nationals?|residents?) of (an? |any )?african (country|countries|nation|union)|"
                         r"african (citizens|nationals|youths?|students|researchers|entrepreneurs|women|leaders|journalists|scholars|innovators|startups?|start-ups|founders|creatives|applicants|professionals)|"
                         r"\bfor africans\b|based in africa|from (an? )?african countr|across africa|young africans", re.I)
US_ONLY = re.compile(r"(must be|be) (a )?(u\.?s\.?|united states) (citizens?|permanent residents?|nationals?)|"
                     r"u\.?s\.? citizens? (or|and) (lawful )?permanent residents?|green card holders?|authori[sz]ed to work in the (u\.?s|united states)", re.I)
UK_ONLY = re.compile(r"right to work in the uk|uk (citizens|nationals|residents) only|must (be|live) (a )?(uk resident|in the uk)", re.I)
EU_ONLY = re.compile(r"(eu|european union|eea) (citizens|nationals) only|must be (an? )?(eu|european union) (citizen|national)", re.I)
DEVELOPING = re.compile(r"developing countr|low[- ] (and|or) middle[- ]income|lmics?\b|global south|least developed|dac list|oda[- ]eligible", re.I)
COMMONWEALTH = re.compile(r"commonwealth countr|eligible commonwealth|commonwealth (citizens|nationals)", re.I)
FOR_DEMONYM = re.compile(r"\bfor (young |aspiring |emerging |talented |female |women |)?([A-Z][a-z]+(?: [A-Z][a-z]+)?)", )


def extract_nationality(title: str, text: str) -> dict | None:
    """{'mode': 'all'|'restricted', 'include': [...], 'exclude': [...]} or None when unsure."""
    elig = eligibility_text(text) or text[:2500]
    # 1. title says who it is for: "for young Nigerians", "for Kenyan students"
    for m in FOR_DEMONYM.finditer(title):
        codes = find_demonyms(m.group(0))
        if codes:
            return {"mode": "restricted", "include": codes, "exclude": [], "sure": True}
        if re.match(r"(young )?africans?\b", m.group(2) or "", re.I):
            return {"mode": "restricted", "include": ["AFRICA"], "exclude": [], "sure": True}
    if US_ONLY.search(elig):
        return {"mode": "restricted", "include": ["US"], "exclude": [], "sure": True}
    if UK_ONLY.search(elig):
        return {"mode": "restricted", "include": ["GB"], "exclude": [], "sure": True}
    if EU_ONLY.search(elig):
        return {"mode": "restricted", "include": ["EU"], "exclude": [], "sure": True}
    has_exclusion = bool(EXCLUSION.search(elig))
    if ALL_NATIONS.search(elig) or ALL_NATIONS.search(title) or ALL_NATIONS.search(text[:1500]):
        if not has_exclusion:
            return {"mode": "all", "include": [], "exclude": [], "sure": True}
        return None  # "open to all ... except X" needs the AI
    if AFRICA_ONLY.search(elig) or AFRICA_ONLY.search(title):
        if not NEGATION.search(elig):
            return {"mode": "restricted", "include": ["AFRICA"], "exclude": [], "sure": False}
    if COMMONWEALTH.search(elig):
        return {"mode": "restricted", "include": ["COMMONWEALTH"], "exclude": [], "sure": False}
    if DEVELOPING.search(elig):
        return {"mode": "restricted", "include": ["DEVELOPING"], "exclude": [], "sure": False}
    return None


# ---------------------------------------------------------------- education

def extract_education(text: str) -> dict | None:
    elig = (eligibility_text(text) or text[:3000]).lower()
    enrolled: list[str] = []
    if re.search(r"(currently|presently) (enrolled|registered|pursuing|studying)|current (undergraduate|graduate|phd|doctoral|master'?s|bachelor'?s|university) students?|must be (a |an )?(full[- ]time )?(student|enrolled)", elig):
        if re.search(r"phd|doctoral", elig):
            enrolled.append("phd")
        if re.search(r"master", elig):
            enrolled.append("masters")
        if re.search(r"undergrad|bachelor", elig) or not enrolled:
            enrolled.append("undergraduate")
    if re.search(r"high school students|secondary school students|pupils", elig):
        enrolled.append("high_school")
    min_degree = None
    if re.search(r"(hold|holders? of|completed|obtained|have|possess)( an?| at least an?)? (phd|doctoral|doctorate)", elig):
        min_degree = "phd"
    elif re.search(r"(hold|holders? of|completed|obtained|have|possess)( an?| at least an?)? master'?s", elig):
        min_degree = "masters"
    elif re.search(r"(hold|holders? of|completed|obtained|have|possess|with)( an?| at least an?)? (first |undergraduate |university |bachelor'?s )?(degree|bachelor)|\bnysc\b", elig):
        min_degree = "bachelor"
    elif re.search(r"no (degree|formal education|prior qualification)s? (is |are )?(required|needed)|regardless of (educational|academic) background|no academic requirement", elig):
        min_degree = "none"
    if not enrolled and not min_degree:
        return None
    return {"min_degree": min_degree, "enrolled_in": enrolled}


# ---------------------------------------------------------------- small flags

def extract_funding(title: str, text: str) -> dict:
    tl, low = title.lower(), text.lower()
    if re.search(r"fully[- ]funded|full scholarship|all expenses (paid|covered)|full funding", tl):
        funding = "full"
    elif re.search(r"partial(ly)?[- ]funded|partial (scholarship|funding)|\d+% tuition", tl):
        funding = "partial"
    elif re.search(r"fully[- ]funded|all expenses (paid|covered)|full(y)? (scholarship|funding)|covers? (all|full) (costs|expenses)", low[:4000]):
        funding = "full"
    elif re.search(r"partial(ly)?[- ]funded|partial (scholarship|funding)|tuition (fee )?(waiver|reduction|discount)|\d+% (tuition|of tuition)", low):
        funding = "partial"
    elif re.search(r"self[- ]funded only|not funded|no funding (is )?provided|participants (must )?(cover|pay) (their own|all)", low):
        funding = "none"
    else:
        funding = None
    paid = bool(re.search(r"\b(stipend|salary|paid (internship|position|fellowship|placement)|monthly allowance|per month|prize money|cash prize|honorarium)\b", low)) or None
    fee = None
    if re.search(r"no application fee|free to apply|application is free|without (any )?application fee|no (registration|participation) fee|free of charge", low):
        fee = False
    elif re.search(r"(application|registration|participation|processing) fee (of|is|:)?\s*(us)?(\$|€|£|usd|eur|gbp)?\s*\d|non-refundable (application )?fee", low):
        fee = True
    ielts = None
    if re.search(r"(ielts|toefl|english (language )?(test|proficiency (test|certificate)))\s*(is |are )?(not|no longer) (required|mandatory|needed)|without ielts|no ielts|ielts waiver", low):
        ielts = False
    elif re.search(r"(ielts|toefl|duolingo|pte)[^.\n]{0,60}(score|band|minimum|required|overall)|(minimum|required) (ielts|toefl)", low):
        ielts = True
    return {"funding": funding, "paid": paid, "app_fee": fee, "ielts_required": ielts}


def extract_flags(title: str, text: str) -> dict:
    elig = (eligibility_text(text) or text[:3000])
    low = elig.lower()
    tl = title.lower()
    women = bool(re.search(r"\b(for (young |african )?(women|girls|female)|women[- ]led|female (students|founders|entrepreneurs|scientists|researchers)|(only|exclusively) (for |open to )?(women|female))", tl + "\n" + low)) or None
    exp = None
    m = re.search(r"(?:at least |minimum (?:of )?)?(\d{1,2}|one|two|three|four|five|six|seven|eight|ten)\+? (?:\(\d+\) )?years? (?:of )?(?:professional |relevant |work |working |post-?graduate |full-time )+experience", low)
    if m:
        words = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "ten": 10}
        exp = int(words.get(m.group(1), m.group(1))) if m.group(1) in words or m.group(1).isdigit() else None
    mode = None
    if re.search(r"\b(online|virtual|remote)\b", tl) or re.search(r"(location|venue|format|mode)\s*[:\-]\s*(online|virtual|remote)", text, re.I):
        mode = "online"
    elif re.search(r"airfare|flight tickets?|round[- ]trip|accommodation|visa (support|fee|assistance)|travel (costs|expenses|grant)|in[- ]person", text, re.I):
        mode = "in_person"
    langs = ["en"]
    if re.search(r"(fluen(t|cy)|proficien(t|cy)|working knowledge|good command|speak) (in )?(of )?french|french[- ]speaking|francophone (applicants|candidates|countries)", text, re.I):
        langs.append("fr")
    host = None
    hm = re.search(r"\bin ([A-Z][a-zA-Z .'-]+?)(?:\s*[\(|\-–:,]|\s+20\d\d|$)", title)
    if hm:
        codes = find_countries(hm.group(1))
        host = codes[0] if codes else None
    if not host:
        hm = re.search(r"host country\s*:\s*([^\n]+)", text, re.I)
        if hm:
            codes = find_countries(hm.group(1))
            host = codes[0] if codes else None
    applicant = None
    if re.search(r"(registered|legally registered) (organi[sz]ations?|ngos?|non-?profits?|charities|companies|entities|institutions)|(ngos|csos|civil society organi[sz]ations|women-led organi[sz]ations) (are eligible|can apply|may apply)|applicants? must be (an? )?(organi[sz]ation|institution|ngo)", low):
        applicant = "organization"
    return {"women_only": women, "min_experience": exp, "mode": mode, "languages": langs,
            "host_country": host, "applicant_type": applicant}


def title_years(title: str) -> list[int]:
    return sorted({int(y) for y in re.findall(r"\b(20[2-3]\d)\b", title)})


def extract(title: str, text: str, categories: list[str], posted: datetime) -> dict:
    pd = posted.date()
    out: dict = {"type": extract_type(title, categories)}
    out.update(extract_deadline(text, pd))
    out["min_age"], out["max_age"] = extract_age(eligibility_text(text) or text[:4000])
    out["nationality"] = extract_nationality(title, text)
    out["education"] = extract_education(text)
    out.update(extract_funding(title, text))
    out.update(extract_flags(title, text))
    out["title_years"] = title_years(title)
    return out


def known_country_codes() -> set[str]:
    return set(countries())
