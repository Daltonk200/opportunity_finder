"""Postgres storage (Supabase or any Postgres) through DATABASE_URL."""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

RESULT_COLS = [
    "type", "deadline", "deadline_status", "deadlines", "min_age", "max_age", "nationality", "residence",
    "min_degree", "enrolled_in", "fields", "applicant_type", "women_only", "min_experience", "languages",
    "funding", "paid", "app_fee", "ielts_required", "mode", "host_country", "title_years", "summary", "special",
]
JSON_COLS = {"nationality", "residence"}


def _val(col: str, v):
    if v is None:
        return None
    if col in JSON_COLS:
        return Jsonb(v)
    if col == "deadline":
        return date.fromisoformat(v)
    if col == "deadlines":
        return [date.fromisoformat(x) for x in v]
    return v


class DB:
    def __init__(self, url: str):
        self.conn = psycopg.connect(url, row_factory=dict_row, autocommit=True)

    def latest_posted(self, source: str) -> datetime | None:
        row = self.conn.execute("select max(posted_at) m from opportunities where source=%s", (source,)).fetchone()
        return row["m"] if row else None

    def known_urls(self, urls: list[str]) -> set[str]:
        if not urls:
            return set()
        rows = self.conn.execute("select url from opportunities where url = any(%s)", (urls,)).fetchall()
        return {r["url"] for r in rows}

    def recent_for_dedupe(self, days: int = 90) -> list[dict]:
        since = datetime.now(timezone.utc) - timedelta(days=days)
        return self.conn.execute(
            "select id, source, url, title, to_char(deadline, 'YYYY-MM-DD') deadline from opportunities "
            "where posted_at > %s and duplicate_of is null order by posted_at", (since,)).fetchall()

    def insert(self, post, body_text: str, rules: dict, final: dict, dedupe_key: str,
               duplicate_of: int | None, ai_status: str) -> int:
        cols = ["source", "source_id", "url", "title", "posted_at", "categories", "body_text", "rules_result",
                "dedupe_key", "duplicate_of", "ai_status", *RESULT_COLS]
        vals = [post.source, post.source_id, post.url, post.title, post.posted_at, post.categories,
                body_text[:60000], Jsonb(rules), dedupe_key, duplicate_of, ai_status,
                *[_val(c, final.get(c)) for c in RESULT_COLS]]
        q = (f"insert into opportunities ({', '.join(cols)}) values ({', '.join(['%s'] * len(cols))}) "
             "on conflict (url) do nothing returning id")
        row = self.conn.execute(q, vals).fetchone()
        return row["id"] if row else 0

    def add_also_on(self, canonical_id: int, source: str, url: str) -> None:
        self.conn.execute(
            "update opportunities set also_on = also_on || %s::jsonb, updated_at = now() where id = %s",
            (Jsonb([{"source": source, "url": url}]), canonical_id))

    def pending_ai(self, max_attempts: int = 3) -> list[dict]:
        return self.conn.execute(
            "select id, title, body_text, rules_result, posted_at from opportunities "
            "where ai_status in ('pending', 'failed') and ai_attempts < %s and duplicate_of is null "
            "order by posted_at desc", (max_attempts,)).fetchall()

    def save_ai(self, opp_id: int, ai: dict | None, final: dict, status: str, model: str | None) -> None:
        sets = ", ".join(f"{c} = %s" for c in RESULT_COLS)
        vals = [_val(c, final.get(c)) for c in RESULT_COLS]
        self.conn.execute(
            f"update opportunities set {sets}, ai_result = %s, ai_status = %s, ai_model = %s, "
            "ai_attempts = ai_attempts + 1, updated_at = now() where id = %s",
            [*vals, Jsonb(ai) if ai is not None else None, status, model, opp_id])

    def save_rules(self, opp_id: int, rules: dict, final: dict) -> None:
        sets = ", ".join(f"{c} = %s" for c in RESULT_COLS)
        self.conn.execute(f"update opportunities set {sets}, rules_result = %s, updated_at = now() where id = %s",
                          [*[_val(c, final.get(c)) for c in RESULT_COLS], Jsonb(rules), opp_id])

    def mark_ai(self, opp_id: int, status: str) -> None:
        self.conn.execute("update opportunities set ai_status=%s, updated_at=now() where id=%s", (status, opp_id))

    # ---- AI runs (what the dashboard shows about the reader)
    def lock_ai(self) -> bool:
        """One reader at a time; the lock goes away with the connection."""
        return self.conn.execute("select pg_try_advisory_lock(420001) ok").fetchone()["ok"]

    def start_run(self, total: int) -> int:
        return self.conn.execute("insert into ai_runs (total) values (%s) returning id", (total,)).fetchone()["id"]

    def spent_this_month(self) -> float:
        """What the app's own keys spent: reading posts and checking sites."""
        return float(self.conn.execute(
            "select (select coalesce(sum(cost_usd), 0) from ai_runs where started_at >= date_trunc('month', now())) + "
            "(select coalesce(sum(check_cost), 0) from sites where created_at >= date_trunc('month', now())) s").fetchone()["s"])

    def update_run(self, run_id: int, **values) -> None:
        if "errors" in values:
            values["errors"] = Jsonb(values["errors"])
        sets = "".join(f"{c} = %s, " for c in values)  # column names come from our own code only
        self.conn.execute(f"update ai_runs set {sets}updated_at = now() where id = %s", [*values.values(), run_id])

    def finish_run(self, run_id: int, status: str, errors: list[dict]) -> None:
        self.update_run(run_id, status=status, errors=errors, note=None, finished_at=datetime.now(timezone.utc))

    # ---- sites
    def active_sites(self) -> list[dict]:
        return self.conn.execute("select * from sites where status = 'active' order by id").fetchall()

    def lock_sites(self) -> None:
        """Waits: a second checker takes over the links the first one did not see."""
        self.conn.execute("select pg_advisory_lock(420002)")

    def unlock_sites(self) -> None:
        self.conn.execute("select pg_advisory_unlock(420002)")

    def next_unchecked(self) -> dict | None:
        return self.conn.execute("select * from sites where status = 'checking' order by id limit 1").fetchone()

    def site_taken(self, host: str) -> dict | None:
        r = self.conn.execute("select name, is_default, added_by_name from sites where host = %s and status = 'active'", (host,)).fetchone()
        if not r:
            return None
        by = "It is one of the sites we started with." if r["is_default"] else f"{r['added_by_name'] or 'A member'} added it."
        return {"name": r["name"], "by": by}

    def update_site(self, site_id: int, **values) -> None:
        if values.get("problem") is not None:
            values["problem"] = Jsonb(values["problem"])
        sets = "".join(f"{c} = %s, " for c in values)  # column names come from our own code only
        self.conn.execute(f"update sites set {sets}updated_at = now() where id = %s", [*values.values(), site_id])

    # ---- members' AI keys (locked; see vault.py)
    def member_keys(self) -> list[dict]:
        return self.conn.execute(
            "select k.id, k.owner, k.provider, k.model, k.sealed, k.monthly_budget, coalesce(u.cost_usd, 0) spent from ai_keys k "
            "left join ai_key_usage u on u.owner = k.owner and u.provider = k.provider and u.month = date_trunc('month', now())::date "
            "where k.enabled order by k.created_at").fetchall()

    def add_key_usage(self, owner: str, provider: str, cost: float, posts: int) -> None:
        self.conn.execute(
            "insert into ai_key_usage (owner, provider, month, cost_usd, posts) values (%s, %s, date_trunc('month', now())::date, %s, %s) "
            "on conflict (owner, provider, month) do update set cost_usd = ai_key_usage.cost_usd + excluded.cost_usd, "
            "posts = ai_key_usage.posts + excluded.posts", (owner, provider, cost, posts))

    def set_key_problem(self, key_id: str, problem: dict | None) -> None:
        self.conn.execute("update ai_keys set problem = %s where id = %s and problem is distinct from %s::jsonb",
                          (Jsonb(problem) if problem else None, key_id, Jsonb(problem) if problem else None))
