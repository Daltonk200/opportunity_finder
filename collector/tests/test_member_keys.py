"""Members' own AI keys: locked, used first, never over their budget."""
import pytest
from test_ai import FakeDB, Resp, router_ok, serve

from collector import ai, run, vault

PRIVATE, PUBLIC = vault.new_pair()
CLAUDE_OK = Resp(200, {"content": [{"type": "text", "text": '{"type": "grant"}'}], "usage": {"input_tokens": 1000, "output_tokens": 100}})


@pytest.fixture(autouse=True)
def quiet(monkeypatch):
    monkeypatch.setattr(ai.time, "sleep", lambda s: None)


def row(i="k1", provider="anthropic", budget=1.0, spent=0.0, owner="ada", model="claude-haiku-5-5"):
    return {"id": i, "owner": owner, "provider": provider, "model": model, "monthly_budget": budget, "spent": spent,
            "sealed": vault.seal(PUBLIC, owner, provider, "sk-ant-secret")}


def open_(sealed, owner, provider):
    return vault.unseal(sealed, owner, provider, PRIVATE)


PRICES = {"anthropic/claude-haiku-5-5": (1e-6, 5e-6)}


def test_only_the_reader_opens_a_key_and_only_in_its_own_row():
    sealed = vault.seal(PUBLIC, "ada", "openai", "sk-secret")
    assert "sk-secret" not in sealed and open_(sealed, "ada", "openai") == "sk-secret"
    for owner, provider in (("bob", "openai"), ("ada", "groq")):
        with pytest.raises(ValueError):
            open_(sealed, owner, provider)
    with pytest.raises(ValueError):
        vault.unseal(sealed, "ada", "openai", vault.new_pair()[0])


def test_unopenable_key_is_reported_not_used():
    bad = {**row(), "owner": "bob"}
    providers, problems = ai.member_providers([bad], open_, PRICES)
    assert providers == [] and problems["k1"]["code"] == "locked"


def test_members_key_is_used_first_and_its_cost_is_kept_apart(monkeypatch):
    serve(monkeypatch, None, CLAUDE_OK)
    members, _ = ai.member_providers([row()], open_, PRICES)
    ex = ai.AIExtractor([ai.OpenRouter("k", "m"), *members], delay=0)
    assert ex.extract("post")[1] == "anthropic:claude-haiku-5-5"
    assert ex.spent == 0 and members[0].account.spent == pytest.approx(0.0015) and members[0].account.held == pytest.approx(0)


def test_the_least_used_budget_goes_first(monkeypatch):
    serve(monkeypatch, None, CLAUDE_OK)
    members, _ = ai.member_providers([row("a", spent=0.5), row("b", owner="bob", spent=0.1)], open_, PRICES)
    ex = ai.AIExtractor(members, delay=0)
    ex.extract("post")
    assert members[1].account.posts == 1 and members[0].account.posts == 0


def test_full_budget_hands_over_to_the_app(monkeypatch):
    serve(monkeypatch, None, router_ok)
    members, _ = ai.member_providers([row(budget=1, spent=1)], open_, PRICES)
    assert ai.AIExtractor([*members, ai.OpenRouter("k", "m")], delay=0).extract("post")[1] == "openrouter:m"


def test_broken_member_key_is_told_to_its_owner_only(monkeypatch):
    calls = []

    def post(url, **kw):
        calls.append(url)
        return Resp(401, {"error": {"message": "invalid x-api-key"}}) if "anthropic" in url else router_ok
    monkeypatch.setattr(ai.requests, "post", post)
    members, _ = ai.member_providers([row()], open_, PRICES)
    ex = ai.AIExtractor([*members, ai.OpenRouter("k", "m")], delay=0)
    assert ex.extract("post")[1] == "openrouter:m"
    assert ex.errors == [] and ex.member_problems["k1"]["code"] == "bad_key"
    assert ".env" not in ex.member_problems["k1"]["fix"]


def test_prices(monkeypatch):
    prices = {"openai/gpt-oss-120b": (1e-7, 4e-7), **PRICES}
    assert ai.price_of("anthropic", "claude-haiku-5-5-20261001", prices) == (1e-6, 5e-6)
    assert ai.price_of("groq", "openai/gpt-oss-120b", prices) == (2e-7, 8e-7)
    assert ai.price_of("openai", "something-new", prices) == ai.UNKNOWN_PRICE


@pytest.mark.parametrize("provider", ["openai", "groq", "mistral", "deepseek"])
def test_chat_providers(monkeypatch, provider):
    body = {"choices": [{"message": {"content": '{"type": "grant"}'}}], "usage": {"prompt_tokens": 10, "completion_tokens": 2}}
    calls = serve(monkeypatch, None, Resp(200, body))
    members, _ = ai.member_providers([row(provider=provider, model="m")], open_, {})
    assert ai.AIExtractor(members, delay=0).extract("post")[1] == f"{provider}:m"
    assert calls[0].startswith(ai.ChatAPI.URLS[provider])


class KeyDB(FakeDB):
    def __init__(self, n, rows, **kw):
        super().__init__(n, **kw)
        self.rows_, self.used, self.problems = rows, {}, {}

    def member_keys(self): return self.rows_
    def add_key_usage(self, owner, provider, cost, posts): self.used[owner] = tuple(a + b for a, b in zip(self.used.get(owner, (0, 0)), (cost, posts)))
    def set_key_problem(self, key, problem): self.problems[key] = problem


@pytest.fixture
def members_only(monkeypatch):
    monkeypatch.setenv(vault.PRIVATE, PRIVATE)
    monkeypatch.setattr(run, "providers_from_env", lambda account=None: [])
    monkeypatch.setattr(ai, "price_list", lambda: PRICES)


def test_run_with_a_members_key_records_what_it_used(monkeypatch, members_only):
    serve(monkeypatch, None, CLAUDE_OK)
    db = KeyDB(7, [row()])
    assert run.run_ai(db, 100) == 7 and db.end == ("done", [])
    assert db.used["ada"] == (pytest.approx(0.0105), 7) and db.problems["k1"] is None


def test_run_never_passes_a_members_budget(monkeypatch, members_only):
    serve(monkeypatch, None, CLAUDE_OK)
    db = KeyDB(200, [row(budget=0.1)])
    run.run_ai(db, 1000)
    assert 0.08 < db.used["ada"][0] <= 0.1 and db.end == ("stopped", ["members_out"])
