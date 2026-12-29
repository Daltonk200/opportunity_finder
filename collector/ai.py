"""AI extraction for the fields rules can't settle reliably.

The first model reads everything; the next ones step in only when it is unavailable.
Models were chosen on 2026-12-28 by comparing 12 of them on real posts (see README).
Each post is sent once; the answer is stored and shared by every profile.
"""
from __future__ import annotations

import json
import logging
import os
import re
import threading
import time
from dataclasses import dataclass

import requests

from .ai_errors import LOCKED, AIError, from_response
from .countries import GROUPS, countries

log = logging.getLogger(__name__)

TYPES = ["scholarship", "fellowship", "internship", "conference", "exchange", "training", "competition",
         "grant", "award", "job", "volunteer", "guide", "other"]
DEGREES = ["none", "high_school", "bachelor", "masters", "phd"]
LEVELS = ["high_school", "undergraduate", "masters", "phd"]
FIELDS = ["tech", "medicine_health", "science", "engineering", "business", "agriculture", "law_policy",
          "social_sciences", "education", "arts_media", "journalism", "environment_climate", "humanities"]

PROMPT = """You read opportunity posts (scholarships, fellowships, internships, conferences...) and extract WHO CAN APPLY.
Return ONLY a JSON object with these keys:

"type": one of {types}. Use "guide" for articles/lists/tips that are not one specific opportunity.
"nationality": {{"mode": "all" | "restricted" | "unknown", "include": [...], "exclude": [...]}}
   Tokens are ISO-3166 alpha-2 codes (e.g. "CM", "NG", "US") or these groups: {groups}.
   "all" = any nationality may apply (put exceptions in "exclude", e.g. "all countries except Nigeria" -> mode all, exclude ["NG"]).
   "restricted" = only the listed countries/groups ("citizens of African countries" -> include ["AFRICA"]; "low and middle income countries" -> ["DEVELOPING"]).
   "International students/applicants", "from around the world" or "non-Chinese citizens" = "all" (exclude the host country if it says so).
   Location of the event is NOT a nationality rule. If the post does not say, use "unknown".
   A list like "Eligible African countries: ..." is a restriction to those countries. A preference ("especially welcome") is not.
"residence": same shape as nationality, only if applicants must LIVE in specific places, else null.
   "Must already have the right to work in the US" or "no visa sponsorship" also means residence restricted to that country.
"min_age": integer or null, "max_age": integer or null. Only real limits: "typically", "encouraged" or "flexible" ages are null. "Under 30" = max_age 29. For birth-date limits give the resulting age.
"min_degree": the minimum COMPLETED education: one of {degrees}, or null if not stated. "none" = the post says no degree is needed.
   If several levels are offered (e.g. Bachelor's, Master's and PhD places), give the LOWEST entry requirement.
"enrolled_in": list of levels the applicant must CURRENTLY be studying at, from {levels}; [] if not required.
   Wanting to START a degree is not being enrolled. If graduates or professionals may also apply, use [].
"fields": list of academic/professional fields the opportunity is restricted to, from {fields}; ["any"] if open to all fields or not stated.
   This is the background the APPLICANT must have, not the topic of the event.
"applicant_type": "individual" | "organization" | "team_or_startup" | "any" (organization = only NGOs/companies/institutions can apply).
"women_only": true only if men cannot apply.
"min_experience_years": integer or null.
"languages": languages the program accepts, as ISO-639-1 codes; the applicant needs ANY ONE of them (e.g. ["en"], ["fr"], ["en","fr"] = English or French). Default ["en"] if not stated.
"funding": "full" | "partial" | "none" | "paid" | "unknown"  (paid = job/internship with salary or stipend, prize = "paid").
"app_fee": true/false/null (application fee charged?).
"mode": "online" | "in_person" | "hybrid" | null.
"host_country": ISO code where it takes place, or null.
"deadline": "YYYY-MM-DD" or null (the main application deadline; if several rounds, the latest one that still gives funding).
   Never invent a year or date that is not in the post.
"special": the one HARD condition that rules most people out and that no key above covers, in at most 10 words, else null.
   Examples: "Must be a practising STEM teacher", "Must be an established researcher or professor", "Must be a published journalist",
   "Must be nominated by a government", "Must lead an existing project", "Must have refugee status".
   Not a condition: motivation, interest, leadership potential, language level, documents to send, dates to attend, a passport,
   an online account, a rule for only one of several tracks, a maximum of experience,
   or anything already said by nationality, age, degree, enrolment, field, experience or gender.
"summary": one sentence (max 25 words) saying what it is and who it is for.

Be literal: never guess a requirement the post does not state.

POST:
{post}
"""


def build_prompt(post_text: str) -> str:
    return PROMPT.format(types=TYPES, groups=GROUPS, degrees=DEGREES, levels=LEVELS, fields=FIELDS, post=post_text)


def _schema() -> dict:
    """The same answer shape as a JSON schema, so a model cannot drift from it."""
    def one(*values):
        return {"type": "string", "enum": list(values)}

    def null(t):
        return {"anyOf": [t, {"type": "null"}]}

    def many(t):
        return {"type": "array", "items": t}

    def obj(props):
        return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}

    text, whole, yes = {"type": "string"}, {"type": "integer"}, {"type": "boolean"}
    region = obj({"mode": one("all", "restricted", "unknown"), "include": many(text), "exclude": many(text)})
    return obj({
        "type": one(*TYPES), "nationality": region, "residence": null(region),
        "min_age": null(whole), "max_age": null(whole), "min_degree": null(one(*DEGREES)),
        "enrolled_in": many(one(*LEVELS)), "fields": many(one("any", *FIELDS)),
        "applicant_type": one("individual", "organization", "team_or_startup", "any"), "women_only": yes,
        "min_experience_years": null(whole), "languages": many(text),
        "funding": one("full", "partial", "none", "paid", "unknown"), "app_fee": null(yes),
        "mode": null(one("online", "in_person", "hybrid")), "host_country": null(text),
        "deadline": null(text), "special": null(text), "summary": text})


SCHEMA = _schema()


def _parse_json(text: str) -> dict:
    m = re.search(r"\{.*\}", (text or "").strip(), re.S)
    if not m:
        raise ValueError("no JSON in AI answer")
    data = json.loads(m.group(0))
    if not isinstance(data, dict):
        raise ValueError("AI answer is not an object")
    return data


def _post(provider: str, model: str, url: str, headers: dict, payload: dict) -> dict:
    """POST that either returns the JSON body or raises an AIError saying what is wrong."""
    try:
        r = requests.post(url, headers=headers, json=payload, timeout=60)
    except requests.Timeout as e:
        raise AIError("provider_down", provider, model, "no answer within 60 seconds") from e
    except requests.RequestException as e:
        raise AIError("no_network", provider, model, type(e).__name__) from e
    try:
        body = r.json()
    except ValueError:
        body = {"error": {"message": r.text[:200]}} if r.status_code >= 400 else {}
    if r.status_code >= 400:
        raise from_response(provider, model, r.status_code, body, getattr(r, "headers", None))
    return body if isinstance(body, dict) else {}


@dataclass
class Account:
    """One purse: the app's own keys share one, every member's key has its own."""
    id: str = "app"
    budget: float | None = None   # dollars a month
    before: float = 0.0           # spent this month by earlier runs
    owner: str | None = None      # None for the app
    provider: str | None = None
    spent: float = 0.0            # this run
    posts: int = 0
    held: float = 0.0             # calls under way, counted at their highest price

    @property
    def member(self) -> bool:
        return self.owner is not None

    @property
    def full(self) -> bool:
        return self.budget is not None and self.before + self.spent >= self.budget

    def allows(self, cost: float) -> bool:
        """A member's budget is never passed: a call only starts if its highest price still fits."""
        return not self.full and (not self.member or self.before + self.spent + self.held + cost <= self.budget)

    @property
    def share(self) -> float:
        return (self.before + self.spent + self.held) / self.budget if self.budget else 0.0


class Provider:
    """Base: a key, a model and the purse that pays. `ask` returns the answer and its cost in dollars."""
    name = ""
    spaced = False  # free tiers count requests per minute, so those calls are spread out

    def __init__(self, key: str, model: str, account: Account | None = None, price: tuple[float, float] | None = None):
        self.key, self.model, self.account = key, model, account or Account()
        self.price = price  # dollars per token (in, out), for providers that do not report a cost

    def _cost(self, tokens_in, tokens_out) -> float:
        return (int(tokens_in or 0) * self.price[0] + int(tokens_out or 0) * self.price[1]) if self.price else 0.0

    def _read(self, get_text, cost: float) -> tuple[dict, float]:
        try:
            return _parse_json(get_text()), cost
        except (ValueError, KeyError, IndexError, TypeError) as e:
            err = AIError("bad_answer", self.name, self.model, f"{type(e).__name__}: {e}")
            err.cost = cost  # an unreadable answer is billed too
            raise err from e

    def ask(self, prompt: str, schema: dict | None = None) -> tuple[dict, float]:
        raise NotImplementedError


class Gemini(Provider):
    name = "gemini"
    spaced = True

    def ask(self, prompt, schema=None):
        body = _post(self.name, self.model,
                     f"https://generativelanguage.googleapis.com/v1beta/models/{self.model}:generateContent",
                     {"x-goog-api-key": self.key},
                     {"contents": [{"parts": [{"text": prompt}]}],
                      "generationConfig": {"responseMimeType": "application/json"}})
        use = body.get("usageMetadata") or {}
        cost = self._cost(use.get("promptTokenCount"), (use.get("candidatesTokenCount") or 0) + (use.get("thoughtsTokenCount") or 0))
        return self._read(lambda: "".join(p.get("text", "") for p in body["candidates"][0]["content"]["parts"]), cost)


class OpenRouter(Provider):
    name = "openrouter"

    def __init__(self, key: str, model: str, account: Account | None = None, price=None):
        super().__init__(key, model, account, price)
        self.free = self.spaced = model.endswith(":free")
        self.thinks = False  # reading facts needs no reasoning; some models cannot switch it off

    def ask(self, prompt, schema=None):
        try:
            body = self._send(prompt, schema)
        except AIError as e:
            if self.thinks or "reasoning is mandatory" not in e.detail.lower():
                raise
            self.thinks = True
            body = self._send(prompt, schema)
        return self._read(lambda: body["choices"][0]["message"]["content"], float((body.get("usage") or {}).get("cost") or 0))

    def _send(self, prompt: str, schema: dict | None) -> dict:
        rules = {"require_parameters": True}  # only hosts that honour the answer format
        if not self.free:
            rules["data_collection"] = "deny"  # and, for paid models, do not train on what we send
        body = _post(self.name, self.model, "https://openrouter.ai/api/v1/chat/completions",
                     {"Authorization": f"Bearer {self.key}"},
                     {"model": self.model, "messages": [{"role": "user", "content": prompt}], "max_tokens": 6000 if self.thinks else 1500,
                      "reasoning": {"effort": "low"} if self.thinks else {"enabled": False}, "usage": {"include": True},
                      "response_format": {"type": "json_schema", "json_schema": {
                          "name": "answer", "strict": True, "schema": schema or SCHEMA}},
                      "provider": rules})
        choice = (body.get("choices") or [{}])[0]
        err = body.get("error") or choice.get("error")  # errors can hide inside a 200 answer
        if err:
            code = err.get("code") if isinstance(err, dict) else None
            raise from_response(self.name, self.model, code if isinstance(code, int) else 502, {"error": err})
        return body


class ChatAPI(Provider):
    """OpenAI, and the providers that copied its API."""
    URLS = {"openai": "https://api.openai.com/v1", "groq": "https://api.groq.com/openai/v1",
            "mistral": "https://api.mistral.ai/v1", "deepseek": "https://api.deepseek.com"}

    def __init__(self, name: str, key: str, model: str, account: Account | None = None, price=None):
        super().__init__(key, model, account, price)
        self.name, self.spaced = name, name in ("groq", "mistral")

    def ask(self, prompt, schema=None):
        limit = "max_completion_tokens" if self.name in ("openai", "groq") else "max_tokens"
        body = _post(self.name, self.model, f"{self.URLS[self.name]}/chat/completions", {"Authorization": f"Bearer {self.key}"},
                     {"model": self.model, "messages": [{"role": "user", "content": prompt}], limit: 6000,
                      "response_format": {"type": "json_object"}})
        use = body.get("usage") or {}
        return self._read(lambda: body["choices"][0]["message"]["content"], self._cost(use.get("prompt_tokens"), use.get("completion_tokens")))


class Anthropic(Provider):
    name = "anthropic"

    def ask(self, prompt, schema=None):
        body = _post(self.name, self.model, "https://api.anthropic.com/v1/messages",
                     {"x-api-key": self.key, "anthropic-version": "2023-06-01"},
                     {"model": self.model, "max_tokens": 4000, "messages": [{"role": "user", "content": prompt}]})
        use = body.get("usage") or {}
        return self._read(lambda: "".join(b.get("text", "") for b in body["content"] if b.get("type") == "text"),
                          self._cost(use.get("input_tokens"), use.get("output_tokens")))


# Used when the variable is missing or empty (GitHub Actions passes unset variables as "").
DEFAULT_GEMINI = "gemini-3.5-flash-lite"
DEFAULT_OPENROUTER = "deepseek/deepseek-v4.1-flash-1214,google/gemma-4-31b-it"


def providers_from_env(account: Account | None = None) -> list:
    out, account = [], account or Account()
    gemini, router = ((os.getenv(k) or "").strip().strip("\"'") for k in ("GEMINI_API_KEY", "OPENROUTER_API_KEY"))
    if router:
        for m in (os.getenv("OPENROUTER_MODELS") or DEFAULT_OPENROUTER).split(","):
            if m.strip():
                out.append(OpenRouter(router, m.strip(), account))
    if gemini:
        out.append(Gemini(gemini, os.getenv("GEMINI_MODEL") or DEFAULT_GEMINI, account))
    return out


UNKNOWN_PRICE = (3e-6, 15e-6)  # on the high side, so a budget is never passed because a price was missing
VENDOR = {"anthropic": "anthropic", "openai": "openai", "gemini": "google", "mistral": "mistralai", "deepseek": "deepseek"}


def _plain(model: str) -> str:
    return re.sub(r"-(latest|\d{8}|\d{4}-\d\d-\d\d)$", "", model.lower()).replace(".", "-")


def price_list() -> dict[str, tuple[float, float]]:
    """List prices of nearly every model, from OpenRouter's public catalogue (no key, nothing about us is sent)."""
    try:
        rows = requests.get("https://openrouter.ai/api/v1/models", timeout=15).json()["data"]
        return {_plain(m["id"]): (float(m["pricing"]["prompt"]), float(m["pricing"]["completion"])) for m in rows if ":" not in m["id"]}
    except (requests.RequestException, ValueError, KeyError, TypeError) as e:
        log.warning("No price list (%s): using a high estimate.", type(e).__name__)
        return {}


def price_of(provider: str, model: str, prices: dict) -> tuple[float, float]:
    if provider == "openrouter" and model.endswith(":free"):
        return 0.0, 0.0
    name = _plain(model if provider in ("openrouter", "groq") else f"{VENDOR[provider]}/{model}")
    found = prices.get(name)
    if not found or min(found) < 0:
        return UNKNOWN_PRICE
    return (found[0] * 2, found[1] * 2) if provider == "groq" else found  # the list shows the cheapest host, not Groq


def member_providers(rows: list[dict], unseal, prices: dict | None = None) -> tuple[list, dict[str, dict]]:
    """Providers for the members' keys, and the problems of keys that could not even be opened."""
    out, problems = [], {}
    if rows and prices is None:
        prices = price_list()
    for r in rows:
        try:
            key = unseal(r["sealed"], str(r["owner"]), r["provider"]).strip()
        except Exception:  # noqa: BLE001 - whatever went wrong, the text must not reach a log
            problems[str(r["id"])] = LOCKED
            continue
        account = Account(str(r["id"]), float(r["monthly_budget"]), float(r["spent"]), str(r["owner"]), r["provider"])
        price = price_of(r["provider"], r["model"], prices)
        if r["provider"] in ChatAPI.URLS:
            out.append(ChatAPI(r["provider"], key, r["model"], account, price))
        else:
            cls = {"openrouter": OpenRouter, "gemini": Gemini, "anthropic": Anthropic}[r["provider"]]
            out.append(cls(key, r["model"], account, price))
    return out, problems


class AIExtractor:
    """Asks the providers in order: members' keys first (the least used budget first), then the app's own.
    A broken key, model or used-up limit drops that provider for this run (and is remembered in `errors`,
    or in `member_problems` for its owner); short hiccups are retried; the post is never blamed.
    Safe to call from several threads."""

    TRIES = 3            # for "too many requests" and "temporarily unavailable"
    MAX_BAD_IN_ROW = 5   # unreadable answers before a model is given up
    CALL = (4000, 1500)  # tokens in and out, the most a normal call uses

    def __init__(self, providers: list, delay: float = 4.0, on_wait=None):
        self.providers = list(providers)
        self.accounts = list({id(p.account): p.account for p in self.providers}.values())
        self.delay = delay
        self.errors: list[dict] = []
        self.member_problems: dict[str, dict] = {}
        self._on_wait = on_wait or (lambda seconds, reason: None)
        self._last: dict = {}
        self._bad: dict = {}
        self._lock = threading.Lock()

    @property
    def available(self) -> bool:
        return any(p.account.allows(p._cost(*self.CALL)) for p in self.providers)

    @property
    def spent(self) -> float:
        """Dollars the app itself spent in this run."""
        return sum(a.spent for a in self.accounts if not a.member)

    @property
    def over_budget(self) -> bool:
        return any(p.account.full for p in self.providers if not p.account.member)

    def _pick(self):
        """The next provider, with the price of this call held back from its budget until the real cost is known."""
        with self._lock:
            open_ = [p for p in self.providers if p.account.allows(p._cost(*self.CALL))]
            members = [p for p in open_ if p.account.member]
            p = min(members, key=lambda q: q.account.share) if members else next(iter(open_), None)
            held = p._cost(*self.CALL) if p else 0.0
            if p:
                p.account.held += held
            return p, held

    def _drop(self, p, err: AIError) -> None:
        with self._lock:
            if p not in self.providers:  # another thread met the same problem first
                return
            log.error("%s", err if not p.account.member else f"A member's {p.name} key stopped: {err.code}")
            if p.account.member:
                self.member_problems[p.account.id] = err.describe(member=True)
            else:
                self.errors.append(err.describe())
            # same key, same problem: skip its other models too
            self.providers = [q for q in self.providers
                              if q is not p and not (err.scope == "provider" and (q.name, q.key) == (p.name, p.key))]

    def _wait_turn(self, p) -> None:
        if not p.spaced:
            return
        with self._lock:
            now = time.monotonic()
            turn = max(now, self._last.get(p.key, 0.0) + self.delay)
            self._last[p.key] = turn
        if turn > now:
            time.sleep(turn - now)

    def _ask(self, p, prompt: str, schema: dict | None) -> dict:
        for attempt in range(1, self.TRIES + 1):
            self._wait_turn(p)
            try:
                data, cost = p.ask(prompt, schema)
                with self._lock:
                    p.account.spent += cost
                    p.account.posts += 1
                return data
            except AIError as e:
                with self._lock:
                    p.account.spent += getattr(e, "cost", 0.0)
                if e.scope != "wait" or attempt == self.TRIES:
                    raise
                pause = min(max(e.retry_after or 15 * attempt, 1), 60)
                why = e.describe()["title"] if not p.account.member else f"{e.describe()['title'].split(' for ')[0]}"
                log.warning("%s; waiting %d s", why, pause)
                self._on_wait(pause, why)
                time.sleep(pause)
                self._on_wait(0, "")
            except (ValueError, KeyError, IndexError, TypeError, AttributeError) as e:
                raise AIError("bad_answer", p.name, p.model, f"{type(e).__name__}: {e}") from e
        raise AssertionError("unreachable")

    def run(self, prompt: str, schema: dict | None = None) -> tuple[dict, str] | None:
        """Returns (answer, provider/model), ({}, "error:...") when only this question failed,
        or None when no provider is left; `errors` then says why."""
        while True:
            p, held = self._pick()
            if p is None:
                return None
            try:
                data = self._ask(p, prompt, schema)
            except AIError as e:
                if e.scope == "post":
                    with self._lock:
                        self._bad[id(p)] = self._bad.get(id(p), 0) + 1
                        few = self._bad[id(p)] < self.MAX_BAD_IN_ROW
                    if few:
                        log.warning("%s", e if not p.account.member else f"A member's {p.name} model gave no usable answer")
                        return {}, f"error:{p.name}"
                self._drop(p, e)
                continue
            finally:
                with self._lock:
                    p.account.held -= held
            self._bad[id(p)] = 0
            return data, f"{p.name}:{p.model}"

    def extract(self, post_text: str) -> tuple[dict, str] | None:
        res = self.run(build_prompt(post_text))
        return (clean(res[0]), res[1]) if res and res[0] else res


# ---------------------------------------------------------------- validation

def _tokens(v) -> list[str]:
    valid = set(countries()) | set(GROUPS)
    out = []
    for t in v or []:
        t = str(t).strip().upper().replace(" ", "_")
        t = {"UK": "GB", "USA": "US", "SSA": "SUB_SAHARAN_AFRICA", "LMIC": "DEVELOPING", "GLOBAL_SOUTH": "DEVELOPING"}.get(t, t)
        if t in valid and t not in out:
            out.append(t)
    return out


def _region(v) -> dict | None:
    if not isinstance(v, dict):
        return None
    mode = v.get("mode")
    if mode not in ("all", "restricted"):
        return None
    inc, exc = _tokens(v.get("include")), _tokens(v.get("exclude"))
    if mode == "restricted" and not inc:
        return None
    return {"mode": mode, "include": inc if mode == "restricted" else [], "exclude": exc}


def _int(v, lo, hi):
    try:
        v = int(v)
    except (TypeError, ValueError):
        return None
    return v if lo <= v <= hi else None


def _bool(v):
    return v if isinstance(v, bool) else None


def clean(raw: dict) -> dict:
    """Keep only well-formed values; anything odd becomes None ("unknown")."""
    out: dict = {}
    out["type"] = raw.get("type") if raw.get("type") in TYPES else None
    out["nationality"] = _region(raw.get("nationality"))
    out["residence"] = _region(raw.get("residence"))
    out["min_age"] = _int(raw.get("min_age"), 10, 70)
    out["max_age"] = _int(raw.get("max_age"), 10, 80)
    md = raw.get("min_degree")
    enr = [x for x in (raw.get("enrolled_in") or []) if x in LEVELS]
    out["education"] = {"min_degree": md if md in DEGREES else None, "enrolled_in": enr} \
        if (md in DEGREES or enr) else None
    flds = raw.get("fields") or []
    if "any" in flds:
        out["fields"] = ["any"]
    else:
        out["fields"] = [f for f in flds if f in FIELDS] or None
    at = raw.get("applicant_type")
    out["applicant_type"] = at if at in ("individual", "organization", "team_or_startup", "any") else None
    out["women_only"] = _bool(raw.get("women_only"))
    out["min_experience"] = _int(raw.get("min_experience_years"), 0, 40)
    langs = [str(x).lower()[:2] for x in (raw.get("languages") or []) if isinstance(x, str)]
    out["languages"] = langs or None
    f = raw.get("funding")
    out["funding"] = f if f in ("full", "partial", "none", "paid") else None
    out["app_fee"] = _bool(raw.get("app_fee"))
    out["mode"] = raw.get("mode") if raw.get("mode") in ("online", "in_person", "hybrid") else None
    hc = _tokens([raw.get("host_country")]) if raw.get("host_country") else []
    out["host_country"] = hc[0] if hc and hc[0] in countries() else None
    dl = raw.get("deadline")
    out["deadline"] = dl if isinstance(dl, str) and re.fullmatch(r"20\d\d-\d\d-\d\d", dl) else None
    sp = raw.get("special")
    out["special"] = sp.strip()[:140] if isinstance(sp, str) and sp.strip().lower() not in ("", "null", "none") else None
    s = raw.get("summary")
    out["summary"] = s.strip()[:300] if isinstance(s, str) else None
    return out
