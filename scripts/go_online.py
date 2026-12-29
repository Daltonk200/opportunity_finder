"""Puts the app online: Supabase (database), GitHub (updates every 6 hours) and Vercel (website).

    .venv/bin/python scripts/go_online.py

Run it in your own terminal. It asks you to sign in where needed. It can be run again at any time: finished
steps are kept. Keys go straight from your .env to GitHub and are never shown.
"""
from __future__ import annotations

import getpass
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.parse import quote

import psycopg
from psycopg import sql

ROOT = Path(__file__).resolve().parent.parent
NAME, REGION = "opportunity-finder", "eu-west-3"  # Paris
SAVED = ROOT / ".env.online"  # the online database password; ignored by git, readable by you only
hidden: set[str] = set()


def say(text: str) -> None:
    print(f"\n\033[1m{text}\033[0m", flush=True)


def stop(text: str) -> None:
    for h in hidden:
        text = text.replace(h, "<hidden>")
    sys.exit(f"\nStopped: {text}\nNothing is lost. Fix this and run the same command again.")


def read_env(path: Path) -> dict[str, str]:
    out = {}
    for line in path.read_text().splitlines() if path.exists() else []:
        k, eq, v = line.partition("=")
        if eq and not line.lstrip().startswith("#"):
            out[k.strip()] = v.strip().strip("\"'")
    return out


def run(*cmd: str, stdin: str | None = None, env: dict | None = None, ok: bool = False, cwd: Path = ROOT) -> str | None:
    """Output of a command. Fails with its last lines, unless ok=True (then None)."""
    kw = {"input": stdin} if stdin is not None else {"stdin": subprocess.DEVNULL}
    r = subprocess.run(cmd, text=True, capture_output=True, cwd=cwd, env={**os.environ, **(env or {})}, **kw)
    if r.returncode == 0:
        return r.stdout
    if ok:
        return None
    stop(f"“{' '.join(cmd[:3])}” did not work.\n" + "\n".join((r.stderr or r.stdout).strip().splitlines()[-6:]))


def show(*cmd: str) -> bool:
    """Runs a command that talks to the person (sign-in pages, sudo)."""
    return subprocess.run(cmd, cwd=ROOT).returncode == 0


def yes(question: str) -> bool:
    return input(f"{question} [y/n] ").strip().lower() in ("y", "yes")


def as_list(text: str | None, *names: str) -> list[dict]:
    data = json.loads(text or "[]")
    if isinstance(data, dict):
        data = next((data[n] for n in names if n in data), [])
    return data


# ---------------------------------------------------------------- sign-ins

def sign_ins() -> str:
    say("1 of 5  Sign-ins")
    for tool in ("supabase", "vercel", "git"):
        if not shutil.which(tool):
            stop(f"{tool} is not installed.")
    if not shutil.which("gh"):
        print("GitHub's own tool (gh) is missing. Installing it needs your computer's password.")
        if not show("sudo", "apt-get", "install", "-y", "gh"):
            stop("gh was not installed.")
    if run("gh", "auth", "status", ok=True) is None and not show("gh", "auth", "login", "--hostname", "github.com", "--git-protocol", "https", "--web"):
        stop("you are not signed in to GitHub.")
    if run("vercel", "whoami", ok=True) is None and not show("vercel", "login"):
        stop("you are not signed in to Vercel.")
    if run("supabase", "projects", "list", "-o", "json", ok=True) is None and not show("supabase", "login"):
        stop("you are not signed in to Supabase.")
    remote = run("git", "remote", "get-url", "origin").strip()
    m = re.search(r"github\.com[:/]([^/]+/[^/]+?)(?:\.git)?$", remote)
    if not m:
        stop("this folder is not connected to a GitHub repository.")
    if run("gh", "repo", "view", m[1], "--json", "viewerPermission", "-q", ".viewerPermission").strip() != "ADMIN":
        stop(f"the GitHub account you signed in with does not own {m[1]}. Run “gh auth login” with the right one.")
    print("GitHub, Vercel and Supabase are ready.")
    return m[1]


# ---------------------------------------------------------------- database

def projects() -> list[dict]:
    return as_list(run("supabase", "projects", "list", "-o", "json"), "projects")


def database() -> tuple[str, str]:
    """(project ref, session pooler address with the password)."""
    say("2 of 5  Online database")
    password = read_env(SAVED).get("SUPABASE_DB_PASSWORD", "")
    found = next((p for p in projects() if p["name"] == NAME), None)
    if not found:
        orgs = as_list(run("supabase", "orgs", "list", "-o", "json"), "organizations", "orgs")
        for i, o in enumerate(orgs, 1):
            print(f"  {i}. {o['name']}")
        n = input("Which organization? ").strip() if len(orgs) > 1 else "1"
        if not n.isdigit() or not 1 <= int(n) <= len(orgs):
            stop("choose one of the numbers.")
        password = secrets.token_hex(20)
        # Saved before the project exists, so it can never be lost.
        SAVED.touch(mode=0o600)
        SAVED.chmod(0o600)
        SAVED.write_text(f"# Password of the online Supabase database. Keep it private.\nSUPABASE_DB_PASSWORD={password}\n")
        hidden.add(password)
        run("supabase", "projects", "create", NAME, "--org-id", orgs[int(n) - 1]["id"], "--region", REGION, "--db-password", password, "--yes")
        print(f"Created “{NAME}”. Waiting for it to start (1 to 3 minutes).")
    elif not password:
        password = getpass.getpass(f"“{NAME}” already exists. Its database password (not shown while you type): ").strip()
        SAVED.touch(mode=0o600)
        SAVED.chmod(0o600)
        SAVED.write_text(f"# Password of the online Supabase database. Keep it private.\nSUPABASE_DB_PASSWORD={password}\n")
    hidden.add(password)
    for _ in range(60):
        found = next((p for p in projects() if p["name"] == NAME), None)
        if found and found["status"] == "ACTIVE_HEALTHY":
            break
        time.sleep(6)
    else:
        stop("the database is still not running. Look at https://supabase.com/dashboard, it may be paused.")
    ref = found.get("ref") or found["id"]
    env = {"SUPABASE_DB_PASSWORD": password}
    for attempt in range(6):  # a new database refuses connections for a moment
        if run("supabase", "link", "--project-ref", ref, "--yes", env=env, ok=attempt < 5) is not None:
            break
        time.sleep(10)
    run("supabase", "db", "push", "--remote", "--yes", env=env)
    print("Tables are in place.")
    pooler = ROOT / "supabase/.temp/pooler-url"
    m = re.search(r"//([^:@/]+)(?::.*)?@([^:/@]+)", pooler.read_text()) if pooler.exists() else None
    if not m:
        host = input("Paste the “Session pooler” address from Supabase → Connect: ").strip()
        m = re.search(r"//([^:@/]+)(?::.*)?@([^:/@]+)", host) or stop("this is not a database address.")
    # Port 5432 is the session pooler: GitHub cannot reach the direct address.
    url = f"postgresql://{m[1]}:{quote(password, safe='')}@{m[2]}:5432/postgres?sslmode=require"
    hidden.add(url)
    try:
        with psycopg.connect(url, connect_timeout=20) as c:
            c.execute("select 1 from sites limit 1")
    except psycopg.Error as e:
        stop(f"could not connect to the online database: {e}\nIf the password is wrong, delete the file .env.online first.")
    return ref, url


def copy_posts(local_url: str, online_url: str) -> int | None:
    """Brings the posts the AI has already read, so they are not paid for twice. Only into an empty database."""
    with psycopg.connect(online_url) as online:
        if online.execute("select exists (select 1 from opportunities)").fetchone()[0]:
            return None
        with psycopg.connect(local_url, connect_timeout=5) as local:
            cols_of = "select column_name from information_schema.columns where table_schema='public' and table_name='opportunities'"
            there = {r[0] for r in online.execute(cols_of)}
            cols = [r[0] for r in local.execute(cols_of) if r[0] in there]
            sites = [r[0] for r in online.execute("select key from sites where status = 'active'")]
            names = sql.SQL(", ").join(map(sql.Identifier, cols))
            # A post whose original is not copied becomes an original itself.
            picks = sql.SQL(", ").join(
                sql.SQL("(select d.id from opportunities d where d.id = o.duplicate_of and d.source = any({}))").format(sql.Literal(sites))
                if c == "duplicate_of" else sql.SQL("o.{}").format(sql.Identifier(c)) for c in cols)
            q = sql.SQL("copy (select {} from opportunities o where o.source = any({}) order by o.id) to stdout").format(picks, sql.Literal(sites))
            with local.cursor().copy(q) as src, online.cursor().copy(sql.SQL("copy opportunities ({}) from stdin").format(names)) as dst:
                for part in src:
                    dst.write(part)
        online.execute("select setval(pg_get_serial_sequence('public.opportunities', 'id'), (select coalesce(max(id), 1) from opportunities))")
        return online.execute("select count(*) from opportunities").fetchone()[0]


def bring_posts(url: str) -> None:
    local = read_env(ROOT / ".env").get("DATABASE_URL", "")
    if "127.0.0.1" not in local and "localhost" not in local:
        return
    try:
        n = copy_posts(local, url)
    except psycopg.Error as e:
        print(f"Your local posts were not copied ({type(e).__name__}). The first update collects them again.")
        return
    print("Posts are already there." if n is None else f"Copied {n} posts, with what the AI already read.")


def public_key(ref: str) -> str:
    keys = as_list(run("supabase", "projects", "api-keys", f"--remote={ref}", "-o", "json"), "keys", "api_keys")
    pick = next((k for k in keys if str(k.get("api_key", "")).startswith("sb_publishable_")), None) or next((k for k in keys if k.get("name") == "anon"), None)
    return pick["api_key"] if pick else stop("Supabase gave no public key for the website.")


# ---------------------------------------------------------------- GitHub

def github(repo: str, url: str) -> None:
    say("3 of 5  GitHub: updates every 6 hours")
    env = read_env(ROOT / ".env")
    for name, value in {"DATABASE_URL": url, **{k: env.get(k, "") for k in ("OPENROUTER_API_KEY", "GEMINI_API_KEY", "READER_PRIVATE_KEY")}}.items():
        if value:
            hidden.add(value)
            run("gh", "secret", "set", name, "--repo", repo, stdin=value)  # through stdin: not visible in the process list
            print(f"  {name} is set")
    if not env.get("OPENROUTER_API_KEY") and not env.get("GEMINI_API_KEY"):
        print("  No AI key in .env: posts are collected, but nobody reads them.")


# ---------------------------------------------------------------- Vercel

def vercel(repo: str, ref: str) -> str:
    say("4 of 5  Vercel: the website")
    project = json.loads(run("vercel", "api", f"/v9/projects/{NAME}", ok=True) or "{}")
    if not project.get("id"):
        project = json.loads(run("vercel", "api", "/v10/projects", "-X", "POST", "-f", f"name={NAME}", "-f", "framework=nextjs", "-f", "rootDirectory=web"))
    elif project.get("rootDirectory") != "web":
        run("vercel", "api", f"/v9/projects/{project['id']}", "-X", "PATCH", "-f", "rootDirectory=web", "-f", "framework=nextjs")
    run("vercel", "link", "--yes", "--project", project["id"])
    lock = read_env(ROOT / "web/.env.local").get("NEXT_PUBLIC_READER_KEY") or stop("run “.venv/bin/python -m collector.vault” first.")
    values = {"NEXT_PUBLIC_SUPABASE_URL": f"https://{ref}.supabase.co", "NEXT_PUBLIC_SUPABASE_ANON_KEY": public_key(ref), "NEXT_PUBLIC_READER_KEY": lock}
    for name, value in values.items():  # all three are public: every visitor's browser gets them
        run("vercel", "env", "add", name, "production", "--force", "--yes", "--type", "config", stdin=value)
    print("Building the website (1 to 3 minutes).")
    run("vercel", "deploy", "--prod", "--yes")
    aliases = json.loads(run("vercel", "api", f"/v9/projects/{project['id']}")).get("targets", {}).get("production", {}).get("alias") or [f"{NAME}.vercel.app"]
    site = "https://" + min(aliases, key=len)
    if run("vercel", "git", "connect", f"https://github.com/{repo}", "--yes", ok=True) is None:
        print("  One thing is left for later: Vercel may not see your GitHub yet. To publish every push by itself, open\n"
              f"  https://vercel.com/dashboard → {NAME} → Settings → Git and connect {repo}.")
    return site


# ---------------------------------------------------------------- sign-in settings and first update

def sign_in_settings(ref: str, site: str) -> None:
    say("5 of 5  Sign-in settings and first update")
    print("Supabase asks new people to confirm their email, but its free email service does not reach your friends.\n"
          "Turning this off lets them in at once. The risk: somebody can sign up with an email that is not theirs.")
    off = yes("Turn off email confirmation?")
    with tempfile.TemporaryDirectory() as tmp:  # a small file of its own: only these settings change
        folder = Path(tmp) / "supabase"
        folder.mkdir()
        (folder / "config.toml").write_text(
            f'project_id = "{ref}"\n\n[auth]\nsite_url = "{site}"\nadditional_redirect_urls = ["{site}/**"]\n'
            + ("\n[auth.email]\nenable_confirmations = false\n" if off else ""))
        if run("supabase", "config", "push", f"--remote={ref}", "--yes", "--workdir", tmp, ok=True) is None:
            print(f"  Not saved. Do it by hand at https://supabase.com/dashboard/project/{ref}/auth/url-configuration\n"
                  f"  Site URL: {site}" + (f"\n  and turn off “Confirm email” at https://supabase.com/dashboard/project/{ref}/auth/providers" if off else ""))


def main() -> None:
    if not sys.stdin.isatty():
        stop("run this in your own terminal: it needs you to sign in.")
    repo = sign_ins()
    ref, url = database()
    bring_posts(url)
    github(repo, url)
    site = vercel(repo, ref)
    sign_in_settings(ref, site)
    started = run("gh", "workflow", "run", "collect.yml", "--repo", repo, ok=True) is not None
    say(f"Your app is online: {site}")
    print("Create your account there, then send the link to your friends.")
    print("The first update is running." if started else "The first update starts by itself within 6 hours.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit("\nStopped. Run the same command again to go on.")
