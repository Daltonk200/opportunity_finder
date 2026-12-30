"""Collect new posts, extract requirements, store them.

    python -m collector.run                 # normal run (new posts + pending AI work)
    python -m collector.run --backfill 60   # first run: last 60 days
    python -m collector.run --no-ai         # rules only
"""
from __future__ import annotations

import argparse
import logging
import os
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from datetime import date, datetime, timedelta, timezone

from dotenv import load_dotenv

from . import rules as R
from .ai import Account, AIExtractor, member_providers, providers_from_env
from .ai_errors import MEMBERS_OUT, NO_KEY, over_budget, redact
from .db import DB
from .dedupe import dedupe_key, is_duplicate
from .merge import ai_skip_reason, merge
from .sites import Refused, check
from .sources import build_source
from .textutil import compact_for_ai, html_to_text
from .vault import unseal

log = logging.getLogger("collector")
MEMBER_SITE_POSTS = int(os.getenv("MEMBER_SITE_POSTS") or "200")  # newest posts taken at once from a site somebody added


def collect(db: DB, backfill_days: int, only: list[str] | None, max_per_source: int) -> int:
    delay = float(os.getenv("CRAWL_DELAY", "1.0"))
    today = date.today()
    recent = db.recent_for_dedupe()
    added = 0

    # Download from all sites at once (one connection and one polite delay per site);
    # storing and duplicate checks stay sequential so the result does not depend on timing.
    jobs = []
    for site in db.active_sites():
        if only and site["key"] not in only:
            continue
        latest = db.latest_posted(site["key"])
        days = backfill_days if site["is_default"] else min(backfill_days, 45)
        since = (latest - timedelta(days=2)) if latest else datetime.now(timezone.utc) - timedelta(days=days)
        jobs.append((site, since))
    if not jobs:
        return 0

    def download(site: dict, since: datetime) -> list:
        log.info("%s: fetching posts since %s", site["name"], since.date())
        cap = max_per_source if site["is_default"] else min(max_per_source, MEMBER_SITE_POSTS)
        return list(build_source(site, delay).fetch(since, max_posts=cap))

    with ThreadPoolExecutor(max_workers=min(8, len(jobs))) as pool:
        futures = [(site, pool.submit(download, site, since)) for site, since in jobs]

    for site, fut in futures:
        try:
            posts = fut.result()
        except Exception as e:  # one site being down should not stop the others
            log.error("%s: fetch failed: %s", site["name"], e)
            db.update_site(site["id"], last_error=f"{type(e).__name__}: {e}"[:300])
            continue
        db.update_site(site["id"], last_ok_at=datetime.now(timezone.utc), last_error=None)
        known = db.known_urls([p.url for p in posts])
        for p in posts:
            if p.url in known:
                continue
            text = html_to_text(p.html)
            rr = R.extract(p.title, text, p.categories, p.posted_at)
            final = merge(rr, None)
            dup = next((r for r in recent if r["source"] != p.source and
                        is_duplicate(p.title, r["title"], final["deadline"], r["deadline"])), None)
            skip = ai_skip_reason(rr, today)
            status = "skipped" if (skip or dup) else "pending"
            oid = db.insert(p, text, rr, final, dedupe_key(p.title), dup["id"] if dup else None, status)
            if not oid:
                continue
            added += 1
            if dup:
                db.add_also_on(dup["id"], p.source, p.url)
                log.info("  duplicate of #%s: %s", dup["id"], p.title[:70])
            else:
                recent.append({"id": oid, "source": p.source, "url": p.url, "title": p.title,
                               "deadline": final["deadline"]})
            log.info("  + [%s] %s%s", rr["type"], p.title[:80], f"  (AI skipped: {skip})" if skip else "")
    return added


def reprocess(db: DB) -> int:
    """Apply the current rules to stored posts again (after a rule fix), keeping AI answers."""
    rows = db.conn.execute("select id, title, body_text, categories, posted_at, ai_result from opportunities").fetchall()
    for r in rows:
        rr = R.extract(r["title"], r["body_text"] or "", r["categories"], r["posted_at"])
        db.save_rules(r["id"], rr, merge(rr, r["ai_result"]))
    return len(rows)


def run_ai(db: DB, limit: int) -> int:
    """Reads waiting posts and keeps an ai_runs row up to date, which the dashboard shows."""
    if not db.lock_ai():
        log.info("The AI is already reading posts in another run.")
        return 0
    today = date.today()
    todo = []
    for row in db.pending_ai():
        if ai_skip_reason(row["rules_result"] or {}, today):
            db.mark_ai(row["id"], "skipped")
        else:
            todo.append(row)
    waiting, todo = len(todo), todo[:limit]
    run = db.start_run(len(todo))
    done = failed = 0
    used = None
    notes: dict = {}  # set by the reading threads, written by this one
    try:
        ai, purse = open_ai(db, lambda s, why: notes.update(now=f"{why}. Trying again in a moment." if s else None))
        if not ai.providers:
            log.info("No AI key set (GEMINI_API_KEY / OPENROUTER_API_KEY, or a member's key): rules only.")
            db.finish_run(run, "stopped", [NO_KEY])
            return 0
        waiting_rows = iter(todo)
        # The answers arrive in parallel; only this thread touches the database.
        with ThreadPoolExecutor(max_workers=max(1, int(os.getenv("AI_PARALLEL") or "5"))) as pool:
            busy: dict = {}

            def fill() -> None:
                while len(busy) < pool._max_workers and ai.available:
                    row = next(waiting_rows, None)
                    if row is None:
                        return
                    busy[pool.submit(ai.extract, compact_for_ai(row["title"], row["body_text"] or ""))] = row

            fill()
            while busy:
                ready, _ = wait(busy, timeout=30, return_when=FIRST_COMPLETED)
                for fut in ready:
                    row = busy.pop(fut)
                    res = fut.result()
                    if res is None:
                        continue  # no provider left: this post keeps waiting
                    data, model = res
                    rr = row["rules_result"] or {}
                    if model.startswith("error"):
                        db.save_ai(row["id"], None, merge(rr, None), "failed", model)
                        failed += 1
                    else:
                        db.save_ai(row["id"], data, merge(rr, data), "done", model)
                        used, done = model, done + 1
                        log.info("  AI ok (%s): %s", model, row["title"][:70])
                purse.save()
                db.update_run(run, read_count=done, failed_count=failed, errors=ai.errors, note=notes.get("now"),
                              cost_usd=ai.spent, model=used)
                fill()
        left = waiting - done - failed
        app = purse.app
        log.info("AI cost: $%.4f this run, $%.4f this month (cap $%.2f)", ai.spent, app.before + app.spent, app.budget)
        problems = list(ai.errors)
        if left and not ai.available:
            log.warning("Stopped: no AI provider left. %d posts keep waiting.", left)
            if ai.over_budget:
                problems = [over_budget(app.before + app.spent, app.budget)]
            db.finish_run(run, "stopped", problems or [MEMBERS_OUT])
            return done
        db.finish_run(run, "limit" if waiting > len(todo) else "done", problems)
    except BaseException as e:
        db.finish_run(run, "crashed", [{
            "code": "crashed", "provider": None, "model": None, "title": "The reader stopped unexpectedly",
            "fix": "Posts already read are saved. Try again; if it keeps happening, the detail below helps.",
            "detail": redact(f"{type(e).__name__}: {e}")[:300], "url": None}])
        raise
    return done


class Purses:
    """Writes what each member's key spent, and what is wrong with it, for its owner to see."""

    def __init__(self, db: DB, ai: AIExtractor, app: Account):
        self.db, self.ai, self.app = db, ai, app
        self._saved: dict[str, tuple[float, int]] = {}

    def save(self) -> None:
        for a in self.ai.accounts:
            if not a.member:
                continue
            cost, posts = self._saved.get(a.id, (0.0, 0))
            now = (a.spent, a.posts)
            if now != (cost, posts):
                self.db.add_key_usage(a.owner, a.provider, now[0] - cost, now[1] - posts)
                self._saved[a.id] = now
            problem = self.ai.member_problems.get(a.id)
            if problem or a.posts:
                self.db.set_key_problem(a.id, problem)


def open_ai(db: DB, on_wait=None) -> tuple[AIExtractor, Purses]:
    """Members' keys and the app's own, each with what is left of its budget."""
    app = Account(budget=float(os.getenv("AI_MONTHLY_BUDGET") or "2"), before=db.spent_this_month())
    members, locked = member_providers(db.member_keys(), unseal)
    for key_id, problem in locked.items():
        db.set_key_problem(key_id, problem)
    ai = AIExtractor([*members, *providers_from_env(app)], delay=float(os.getenv("AI_DELAY") or "4"), on_wait=on_wait)
    return ai, Purses(db, ai, app)


def check_sites(db: DB) -> list[str]:
    """Checks the links members added; returns the keys of the sites that were taken."""
    taken: list[str] = []
    db.lock_sites()
    try:
        ai = purse = None
        while site := db.next_unchecked():
            log.info("Checking %s", site["url"])
            if ai is None:
                ai, purse = open_ai(db)
            before = ai.spent
            try:
                found = check(site["url"], db.site_taken, ai, lambda text: db.update_site(site["id"], step=text),
                              approved=site["approved"])
                db.update_site(site["id"], **found, status="active", step="Collecting its posts")
                taken.append(site["key"])
                log.info("  taken: %s (%s)", found["name"], found["kind"])
            except Refused as e:
                log.info("  refused: %s", e.problem["code"])
                db.update_site(site["id"], status="refused", step=None, problem=e.problem)
            except Exception as e:  # a strange page must not leave the person waiting
                log.exception("  the check failed")
                db.update_site(site["id"], status="refused", step=None, problem={
                    "code": "crashed", "title": "We could not check this site", "fix": "Something went wrong on our side. Try again later.",
                    "detail": redact(f"{type(e).__name__}: {e}")[:200]})
            finally:
                purse.save()
                db.update_site(site["id"], check_cost=ai.spent - before)
    finally:
        db.unlock_sites()
    return taken


def main(argv: list[str] | None = None) -> None:
    load_dotenv()
    ap = argparse.ArgumentParser()
    ap.add_argument("--backfill", type=int, default=int(os.getenv("BACKFILL_DAYS", "60")),
                    help="days to look back for a site with nothing stored yet")
    ap.add_argument("--sources", help="comma list of site keys, e.g. ocorners,ofy,ofa,s365")
    ap.add_argument("--max-per-source", type=int, default=1500)
    ap.add_argument("--no-ai", action="store_true")
    ap.add_argument("--ai-limit", type=int, default=int(os.getenv("AI_MAX_PER_RUN") or "150"))
    ap.add_argument("--ai-only", action="store_true", help="only process posts waiting for AI")
    ap.add_argument("--check-sites", action="store_true", help="check newly added links and collect from those that pass")
    ap.add_argument("--reprocess", action="store_true",
                    help="re-apply the rules to stored posts after changing them (no download, no AI)")
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)

    db = DB(os.environ["DATABASE_URL"])
    if args.reprocess:
        log.info("Reprocessed %d posts", reprocess(db))
        return
    if args.check_sites:
        new = check_sites(db)
        if not new:
            return
        try:
            log.info("Stored %d new posts", collect(db, args.backfill, new, args.max_per_source))
        finally:
            for site in db.active_sites():
                if site["key"] in new:
                    db.update_site(site["id"], step=None)
    elif not args.ai_only:
        if not args.sources:
            for key in check_sites(db):
                db.conn.execute("update sites set step = null where key = %s", (key,))
        n = collect(db, args.backfill, args.sources.split(",") if args.sources else None, args.max_per_source)
        log.info("Stored %d new posts", n)
    if not args.no_ai:
        n = run_ai(db, args.ai_limit)
        log.info("AI processed %d posts", n)


if __name__ == "__main__":
    main()
