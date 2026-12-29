"""Combine rule results and AI results into the final record."""
from __future__ import annotations

import os
from datetime import date

from .countries import members


def focus_countries() -> set[str]:
    """Nationalities of the people using the dashboard (AI is skipped for posts none of them can apply to)."""
    return {c.strip().upper() for c in os.getenv("FOCUS_COUNTRIES", "CM").split(",") if c.strip()}


def nationality_allows(nat: dict | None, country: str) -> bool | None:
    if not nat:
        return None
    excluded = any(country in members(t) for t in nat.get("exclude", []))
    if nat["mode"] == "all":
        return not excluded
    return any(country in members(t) for t in nat.get("include", [])) and not excluded


def ai_skip_reason(rules: dict, today: date) -> str | None:
    """Why calling the AI would be wasted on this post (None = call it)."""
    if rules.get("type") == "guide":
        return "guide"
    dls = [date.fromisoformat(d) for d in rules.get("deadlines") or []]
    if dls and max(dls) < today:
        return "expired"
    nat = rules.get("nationality")
    focus = focus_countries()
    if nat and nat.get("sure") and focus and not any(nationality_allows(nat, c) for c in focus):
        return "not open to " + ",".join(sorted(focus))
    return None


def _first(*vals):
    for v in vals:
        if v is not None:
            return v
    return None


def merge(rules: dict, ai: dict | None) -> dict:
    ai = ai or {}
    rn = rules.get("nationality")
    out: dict = {}
    out["type"] = _first(ai.get("type"), rules.get("type"))
    # deadline: dates found by the rules are exact quotes, so they win
    if rules.get("deadline_status") == "date":
        out["deadline"] = rules["deadline"]
        out["deadline_status"] = "date"
        out["deadlines"] = list(rules.get("deadlines") or [])
        if ai.get("deadline") and ai["deadline"] not in out["deadlines"]:
            out["deadlines"].append(ai["deadline"])
    elif ai.get("deadline"):
        out["deadline"], out["deadline_status"], out["deadlines"] = ai["deadline"], "date", [ai["deadline"]]
    else:
        out["deadline"], out["deadline_status"], out["deadlines"] = None, rules.get("deadline_status", "unknown"), []
    out["deadlines"] = sorted(set(out["deadlines"]))
    if ai.get("min_age") is not None or ai.get("max_age") is not None:
        out["min_age"], out["max_age"] = ai.get("min_age"), ai.get("max_age")
    else:
        out["min_age"], out["max_age"] = rules.get("min_age"), rules.get("max_age")
    if rn and rn.get("sure"):
        nat = rn
    else:
        nat = _first(ai.get("nationality"), rn)
    out["nationality"] = {k: v for k, v in nat.items() if k != "sure"} if nat else None
    out["residence"] = ai.get("residence")
    edu = _first(ai.get("education"), rules.get("education")) or {}
    out["min_degree"] = edu.get("min_degree")
    out["enrolled_in"] = edu.get("enrolled_in") or ([] if edu else None)
    out["fields"] = ai.get("fields")
    out["applicant_type"] = _first(ai.get("applicant_type"), rules.get("applicant_type"))
    out["women_only"] = True if (rules.get("women_only") or ai.get("women_only")) else ai.get("women_only")
    out["min_experience"] = _first(ai.get("min_experience"), rules.get("min_experience"))
    out["languages"] = _first(ai.get("languages"), rules.get("languages"))
    out["funding"] = _first(ai.get("funding"), rules.get("funding"))
    out["paid"] = bool(rules.get("paid") or ai.get("funding") == "paid") or None
    out["app_fee"] = _first(rules.get("app_fee"), ai.get("app_fee"))
    out["ielts_required"] = rules.get("ielts_required")
    out["mode"] = _first(ai.get("mode"), rules.get("mode"))
    out["host_country"] = _first(ai.get("host_country"), rules.get("host_country"))
    out["title_years"] = rules.get("title_years") or []
    out["summary"] = ai.get("summary")
    out["special"] = ai.get("special")
    return out
