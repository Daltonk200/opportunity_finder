"""The AI step with simulated providers (no key or network needed)."""
import json

import pytest
import requests

from collector import ai
from collector.ai_errors import from_response, redact


class Resp:
    def __init__(self, status, body, headers=None):
        self.status_code, self._b, self.text, self.headers = status, body, json.dumps(body), headers or {}

    def json(self):
        return self._b


GOOD = {"type": "scholarship", "nationality": {"mode": "all", "include": [], "exclude": ["NG", "Narnia"]},
        "min_degree": "bachelor", "fields": ["tech", "wizardry"], "max_age": "35", "funding": "full"}
gemini_ok = Resp(200, {"candidates": [{"content": {"parts": [{"text": json.dumps(GOOD)}]}}]})
router_ok = Resp(200, {"choices": [{"message": {"content": "```json\n" + json.dumps(GOOD) + "\n```"}}]})
# Real answers, recorded on 2026-12-28.
GEMINI_BAD_KEY = {"error": {"code": 400, "message": "API key not valid. Please pass a valid API key.",
                            "status": "INVALID_ARGUMENT", "details": [{"reason": "API_KEY_INVALID"}]}}
ROUTER_BAD_KEY = {"error": {"message": "User not found.", "code": 401}}


@pytest.fixture(autouse=True)
def no_sleep(monkeypatch):
    slept = []
    monkeypatch.setattr(ai.time, "sleep", slept.append)
    return slept


def extractor(*models):
    return ai.AIExtractor([ai.Gemini("k", "g"), *[ai.OpenRouter("k", m) for m in models or ("o",)]], delay=0)


def serve(monkeypatch, gemini, router):
    calls = []

    def post(url, **kw):
        calls.append(url)
        r = gemini if "googleapis" in url else router
        r = r.pop(0) if isinstance(r, list) else r
        if isinstance(r, Exception):
            raise r
        return r
    monkeypatch.setattr(ai.requests, "post", post)
    return calls


def test_answer_is_validated(monkeypatch):
    serve(monkeypatch, gemini_ok, router_ok)
    data, model = extractor().extract("post")
    assert model == "gemini:g"
    assert data["nationality"] == {"mode": "all", "include": [], "exclude": ["NG"]}
    assert data["fields"] == ["tech"] and data["max_age"] == 35


@pytest.mark.parametrize("bad", [Resp(400, GEMINI_BAD_KEY), Resp(404, {"error": {"message": "not found"}}),
                                 Resp(503, {}), requests.ConnectionError("down"), Resp(429, {})])
def test_falls_back_to_openrouter(monkeypatch, bad):
    serve(monkeypatch, bad, router_ok)
    data, model = extractor().extract("post")
    assert model == "openrouter:o" and data["education"]["min_degree"] == "bachelor"


def test_wrong_key_is_named_and_not_called_quota(monkeypatch):
    calls = serve(monkeypatch, Resp(400, GEMINI_BAD_KEY), Resp(401, ROUTER_BAD_KEY))
    ex = extractor("m1", "m2")
    assert ex.extract("post") is None
    assert [(e["provider"], e["code"]) for e in ex.errors] == [("gemini", "bad_key"), ("openrouter", "bad_key")]
    assert "does not accept your API key" in ex.errors[1]["title"]
    assert len(calls) == 2  # the second OpenRouter model shares the key, so it is not tried


def test_short_rate_limit_waits_and_continues(monkeypatch, no_sleep):
    serve(monkeypatch, [Resp(429, {}, {"Retry-After": "7"}), gemini_ok], router_ok)
    ex = extractor()
    assert ex.extract("post")[1] == "gemini:g"
    assert 7 in no_sleep and ex.errors == []


def test_error_inside_a_200_answer(monkeypatch):
    serve(monkeypatch, Resp(400, GEMINI_BAD_KEY), Resp(200, {"error": {"code": 402, "message": "Insufficient credits"}}))
    ex = extractor()
    assert ex.extract("post") is None and ex.errors[-1]["code"] == "no_credit"


def test_unreadable_answer_only_affects_the_post_until_it_repeats(monkeypatch):
    serve(monkeypatch, Resp(200, {"candidates": []}), router_ok)
    ex = extractor()
    for _ in range(ex.MAX_BAD_IN_ROW - 1):
        assert ex.extract("post") == ({}, "error:gemini")
    assert ex.extract("post")[1] == "openrouter:o"
    assert ex.errors[0]["code"] == "bad_answer"


@pytest.mark.parametrize("provider,status,body,code", [
    ("gemini", 400, GEMINI_BAD_KEY, "bad_key"),
    ("gemini", 429, {"error": {"details": [{"violations": [{"quotaId": "GenerateRequestsPerDayPerProject"}]}]}}, "daily_limit"),
    ("gemini", 429, {"error": {"details": [{"violations": [{"quotaId": "GenerateRequestsPerMinute"}]}]}}, "minute_limit"),
    ("gemini", 404, {"error": {"message": "models/x is not found"}}, "model_not_found"),
    ("gemini", 503, {"error": {"message": "overloaded"}}, "provider_down"),
    ("openrouter", 401, ROUTER_BAD_KEY, "bad_key"),
    ("openrouter", 402, {"error": {"message": "Insufficient credits"}}, "no_credit"),
    ("openrouter", 429, {"error": {"message": "Rate limit exceeded: free-models-per-day"}}, "daily_limit"),
    ("openrouter", 429, {"error": {"message": "Rate limit exceeded: free-models-per-min"}}, "minute_limit"),
    ("openrouter", 400, {"error": {"message": "x/y is not a valid model ID"}}, "model_not_found"),
    ("openrouter", 404, {"error": {"message": "No endpoints found matching your data policy"}}, "blocked"),
])
def test_every_error_gets_its_own_message(provider, status, body, code):
    e = from_response(provider, "m", status, body)
    assert e.code == code
    d = e.describe()
    assert d["title"] and d["fix"]


def test_keys_never_reach_the_stored_text():
    text = redact("Bearer abc123 and sk-or-v1-deadbeef and AIzaSyD-xyz")
    assert "abc123" not in text and "deadbeef" not in text and "SyD" not in text


def test_empty_model_variables_use_defaults(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", " 'k' ")
    monkeypatch.setenv("GEMINI_MODEL", "")
    monkeypatch.setenv("OPENROUTER_API_KEY", "k")
    monkeypatch.setenv("OPENROUTER_MODELS", "")
    ps = ai.providers_from_env()
    assert [p.model for p in ps] == [*ai.DEFAULT_OPENROUTER.split(","), ai.DEFAULT_GEMINI]
    assert ps[-1].key == "k"


def test_model_that_must_think_is_asked_again(monkeypatch):
    calls = serve(monkeypatch, None, [Resp(400, {"error": {"message": "Reasoning is mandatory for this endpoint"}}), router_ok])
    ex = ai.AIExtractor([ai.OpenRouter("k", "m")], delay=0)
    assert ex.extract("post")[1] == "openrouter:m" and len(calls) == 2


def test_cost_is_added_up_even_for_unreadable_answers(monkeypatch):
    ok = Resp(200, {**router_ok._b, "usage": {"cost": 0.002}})
    junk = Resp(200, {"choices": [{"message": {"content": "sorry"}}], "usage": {"cost": 0.001}})
    serve(monkeypatch, None, [ok, junk])
    ex = ai.AIExtractor([ai.OpenRouter("k", "m")], delay=0)
    ex.extract("a"), ex.extract("b")
    assert ex.spent == pytest.approx(0.003)


class FakeDB:
    def __init__(self, n, spent=0.0):
        self.rows = [{"id": i, "title": f"T{i}", "body_text": "x", "rules_result": {"deadlines": []}} for i in range(n)]
        self.spent, self.saved, self.end = spent, [], None

    def lock_ai(self): return True
    def pending_ai(self): return self.rows
    def start_run(self, total): return 1
    def spent_this_month(self): return self.spent
    def member_keys(self): return []
    def set_key_problem(self, key, problem): pass
    def update_run(self, run, **kw): pass
    def save_ai(self, i, data, final, status, model): self.saved.append((i, status))
    def finish_run(self, run, status, errors): self.end = (status, [e["code"] for e in errors])


@pytest.fixture
def one_paid_model(monkeypatch):
    from collector import run
    monkeypatch.setattr(run, "providers_from_env", lambda account=None: [ai.OpenRouter("k", "m", account)])
    monkeypatch.setenv("AI_MONTHLY_BUDGET", "1")
    monkeypatch.setenv("AI_PARALLEL", "3")
    return run.run_ai


def test_run_reads_every_post_once(monkeypatch, one_paid_model):
    serve(monkeypatch, None, router_ok)
    db = FakeDB(20)
    assert one_paid_model(db, 100) == 20
    assert sorted(i for i, _ in db.saved) == list(range(20)) and db.end == ("done", [])


def test_run_stops_at_the_monthly_budget(monkeypatch, one_paid_model):
    serve(monkeypatch, None, Resp(200, {**router_ok._b, "usage": {"cost": 0.1}}))
    db = FakeDB(20, spent=0.55)
    done = one_paid_model(db, 100)
    assert 5 <= done <= 7 and db.end == ("stopped", ["budget"])  # at most the calls already under way extra
    db = FakeDB(3, spent=1.0)
    assert one_paid_model(db, 100) == 0 and db.end == ("stopped", ["budget"])


def test_run_stops_when_the_key_breaks(monkeypatch, one_paid_model):
    serve(monkeypatch, None, Resp(401, ROUTER_BAD_KEY))
    db = FakeDB(9)
    assert one_paid_model(db, 100) == 0 and db.saved == [] and db.end == ("stopped", ["bad_key"])


def test_special_condition_is_kept_and_reaches_the_stored_record():
    from collector.merge import merge
    data = ai.clean({**GOOD, "special": " Must be a practising STEM teacher "})
    assert merge({}, data)["special"] == "Must be a practising STEM teacher"
    assert ai.clean({**GOOD, "special": "None"})["special"] is None


def test_long_article_keeps_requirements_and_dates():
    from collector.textutil import compact_for_ai
    filler = "\n".join(f"A sentence about the wonderful campus number {i}." for i in range(900))
    text = f"Intro\n{filler}\n## 4. Eligibility Requirements\n## 1. Age\nNo older than 26.\n{filler}\nClosing\n30 December 2026\n{filler}"
    out = compact_for_ai("T", text)
    assert "No older than 26." in out and "30 December 2026" in out and len(out) <= 9000
