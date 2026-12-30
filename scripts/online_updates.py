"""Free automatic updates without GitHub: Vercel runs the collector, a timer in the Supabase database starts it.

    .venv/bin/python scripts/online_updates.py

Run it once after go_online.py, and again only when a key in .env changes: every push to GitHub publishes the
collector's code by itself. Keys go straight from your .env to
Vercel, stored as secrets, and are never shown.
"""
from __future__ import annotations

import json
import re
import secrets
import shutil
import sys
import tempfile
import time
from pathlib import Path
from urllib.parse import quote

import psycopg

from go_online import ROOT, SAVED, hidden, read_env, run, say, show, stop

NAME = "opportunity-updater"
EVERY = "17 */6 * * *"  # every 6 hours


def online_url() -> str:
    password = read_env(SAVED).get("SUPABASE_DB_PASSWORD")
    pooler = ROOT / "supabase/.temp/pooler-url"
    m = re.search(r"//([^:@/]+)(?::.*)?@([^:/@]+)", pooler.read_text()) if pooler.exists() else None
    if not password or not m:
        stop("run scripts/go_online.py first.")
    url = f"postgresql://{m[1]}:{quote(password, safe='')}@{m[2]}:5432/postgres?sslmode=require"
    hidden.update((password, url))
    return url


def update_secret() -> str:
    value = read_env(SAVED).get("UPDATE_SECRET")
    if not value:
        value = secrets.token_hex(32)
        with SAVED.open("a") as f:
            f.write(f"# Lets the database, and nobody else, start an update.\nUPDATE_SECRET={value}\n")
    hidden.add(value)
    return value


def package(folder: Path) -> None:
    """Only what the updater needs: nothing private can be sent by accident."""
    skip = shutil.ignore_patterns("__pycache__", "tests", ".env*")
    for name in ("api", "collector", "shared", "updater"):
        shutil.copytree(ROOT / name, folder / name, ignore=skip)
    for name in ("vercel.json", "requirements.txt", ".python-version"):
        shutil.copy(ROOT / name, folder / name)


def publish(url: str, secret: str) -> str:
    say("1 of 3  Putting the updater on Vercel")
    if run("vercel", "whoami", ok=True) is None and not show("vercel", "login"):
        stop("you are not signed in to Vercel.")
    project = json.loads(run("vercel", "api", f"/v9/projects/{NAME}", ok=True) or "{}")
    if not project.get("id"):
        project = json.loads(run("vercel", "api", "/v10/projects", "-X", "POST", "-f", f"name={NAME}"))
    env = read_env(ROOT / ".env")
    values = {"DATABASE_URL": url, "UPDATE_SECRET": secret}
    values |= {k: env[k] for k in ("OPENROUTER_API_KEY", "GEMINI_API_KEY", "READER_PRIVATE_KEY", "OPENROUTER_MODELS", "GEMINI_MODEL",
                                   "AI_MONTHLY_BUDGET", "FOCUS_COUNTRIES") if env.get(k)}
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp) / NAME
        package(folder)
        run("vercel", "link", "--yes", "--project", project["id"], cwd=folder)
        for name, value in values.items():
            if name.endswith(("_KEY", "_URL", "_SECRET")):
                hidden.add(value)
            run("vercel", "env", "add", name, "production", "--force", "--yes", "--sensitive", stdin=value, cwd=folder)
        print("Building (about a minute).")
        run("vercel", "deploy", "--prod", "--yes", cwd=folder)
        target = json.loads(run("vercel", "api", f"/v9/projects/{project['id']}")).get("targets", {}).get("production", {})
    remote = run("git", "remote", "get-url", "origin").strip()
    with tempfile.TemporaryDirectory() as tmp:  # linked here, so the website's own link in the project folder stays
        run("vercel", "link", "--yes", "--project", project["id"], cwd=Path(tmp))
        if run("vercel", "git", "connect", remote, "--yes", ok=True, cwd=Path(tmp)) is None:
            print(f"  Not connected to GitHub: do it at https://vercel.com/dashboard → {NAME} → Settings → Git.")
    return "https://" + min(target.get("alias") or [f"{NAME}.vercel.app"], key=len) + "/api/update"


def set_timer(db: psycopg.Connection, address: str, secret: str) -> None:
    say("2 of 3  Setting the timer: every 6 hours")
    db.execute("create extension if not exists pg_cron")
    db.execute("create extension if not exists pg_net")
    old = db.execute("select id from vault.secrets where name = 'update_secret'").fetchone()
    if old:
        db.execute("select vault.update_secret(%s, %s)", (old[0], secret))
    else:
        db.execute("select vault.create_secret(%s, 'update_secret', 'Starts the online updater')", (secret,))
    # Same name = replaced, so running this again never makes a second timer.
    db.execute("select cron.schedule('collect-opportunities', %s, %s)", (EVERY, start_sql(address)))
    print("Set.")


def start_sql(address: str) -> str:
    if not re.fullmatch(r"https?://[\w.:-]+/api/update", address):
        stop("Vercel gave an unexpected address.")
    return (f"select net.http_post(url := '{address}', body := '{{}}'::jsonb, timeout_milliseconds := 300000, "
            "headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || "
            "(select decrypted_secret from vault.decrypted_secrets where name = 'update_secret')))")


def first_run(db: psycopg.Connection, address: str) -> None:
    say("3 of 3  First update, started by the database (up to 5 minutes)")
    before = db.execute("select count(*) from opportunities").fetchone()[0]
    ticket = db.execute(start_sql(address)).fetchone()[0]
    for _ in range(105):
        time.sleep(3)
        row = db.execute("select status_code, content, error_msg, timed_out from net._http_response where id = %s", (ticket,)).fetchone()
        if row:
            break
    else:
        stop("the update did not answer in 5 minutes.")
    if row[0] != 200:
        stop(f"the update answered {row[0] or 'nothing'}: {(row[1] or row[2] or '')[:400]}")
    after = db.execute("select count(*) from opportunities").fetchone()[0]
    say("Automatic updates are on.")
    print(f"The first one worked ({json.loads(row[1])['status']}): {after - before} new posts, {after} in total. The next ones come by themselves every 6 hours.")


def main() -> None:
    url, secret = online_url(), update_secret()
    address = publish(url, secret)
    with psycopg.connect(url, autocommit=True) as db:
        set_timer(db, address, secret)
        first_run(db, address)


if __name__ == "__main__":
    try:
        main()
    except psycopg.Error as e:
        stop(f"the online database said: {e}")
    except KeyboardInterrupt:
        sys.exit("\nStopped. Run the same command again to go on.")
