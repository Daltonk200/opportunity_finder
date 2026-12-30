"""Lets the app send its emails (forgot password) through your Gmail or another mail server.

    .venv/bin/python scripts/email_setup.py

Reads SMTP_SERVER, SMTP_PORT, SMTP_USERNAME, SMTP_PASSWORD and FROM_EMAIL from .env, checks that they work,
and gives them to the online Supabase project, which sends the emails. Run it again after changing one of them.
"""
from __future__ import annotations

import json
import smtplib
import ssl
import sys
import tempfile
from pathlib import Path

from go_online import NAME, ROOT, hidden, projects, read_env, run, say, stop

SENDER = "Opportunity Filter"


def settings() -> dict[str, str]:
    env = read_env(ROOT / ".env")
    names = ("SMTP_SERVER", "SMTP_PORT", "SMTP_USERNAME", "SMTP_PASSWORD", "FROM_EMAIL")
    missing = [n for n in names if not env.get(n)]
    if missing:
        stop(f"add {', '.join(missing)} to .env first.")
    s = {n: env[n] for n in names}
    if "gmail" in s["SMTP_SERVER"]:
        s["SMTP_PASSWORD"] = s["SMTP_PASSWORD"].replace(" ", "")  # Google shows it in groups of four
    if not s["SMTP_PORT"].isdigit():
        stop("SMTP_PORT must be a number, such as 587.")
    hidden.add(s["SMTP_PASSWORD"])
    return s


def check(s: dict[str, str]) -> None:
    say("1 of 2  Signing in to the mail server")
    port, tls = int(s["SMTP_PORT"]), ssl.create_default_context()
    try:
        with (smtplib.SMTP_SSL(s["SMTP_SERVER"], port, timeout=20, context=tls) if port == 465 else smtplib.SMTP(s["SMTP_SERVER"], port, timeout=20)) as mail:
            if port != 465:
                mail.starttls(context=tls)
            mail.login(s["SMTP_USERNAME"], s["SMTP_PASSWORD"])
    except smtplib.SMTPAuthenticationError:
        stop("the mail server refused the username or password. For Gmail, use an app password from\n"
             "https://myaccount.google.com/apppasswords, not your normal password.")
    except (OSError, smtplib.SMTPException) as e:
        stop(f"could not reach {s['SMTP_SERVER']} on port {port} ({type(e).__name__}). Check the server, the port and your connection.")
    print("It works.")


def config(folder: Path, ref: str, s: dict[str, str]) -> None:
    """Only these settings: everything else online stays as it is. The password goes through the environment, not the file."""
    (folder / "supabase").mkdir()
    q = json.dumps  # a quoted TOML string
    (folder / "supabase/config.toml").write_text(
        f'project_id = "{ref}"\n\n[auth.email.smtp]\nenabled = true\nhost = {q(s["SMTP_SERVER"])}\nport = {int(s["SMTP_PORT"])}\n'
        f'user = {q(s["SMTP_USERNAME"])}\npass = "env(SMTP_PASSWORD)"\nadmin_email = {q(s["FROM_EMAIL"])}\nsender_name = {q(SENDER)}\n')


def online(command: str, s: dict[str, str]) -> str:
    project = next((p for p in projects() if p["name"] == NAME), None) or stop("run scripts/go_online.py first.")
    ref = project.get("ref") or project["id"]
    with tempfile.TemporaryDirectory() as tmp:
        config(Path(tmp), ref, s)
        extra = ("--yes",) if command == "push" else ()
        return run("supabase", "config", command, f"--remote={ref}", *extra, "--output-format", "json", "--workdir", tmp, env={"SMTP_PASSWORD": s["SMTP_PASSWORD"]})


def took_password(report: str) -> None:
    """The command can succeed without sending a secret; its report says which ones it sent."""
    line = next((x for x in report.splitlines() if x.startswith("{") and '"secrets"' in x), None)
    secrets = json.loads(line)["secrets"] if line else {}
    if not (secrets.get("sent") or secrets.get("unchanged")):
        said = ", ".join(k for k, v in secrets.items() if v) or "nothing"
        stop(f"Supabase did not confirm the password (it reported: {said}). Paste it by hand at\nhttps://supabase.com/dashboard/project/_/auth/smtp and press Save.")


def main() -> None:
    s = settings()
    check(s)
    say("2 of 2  Giving them to Supabase")
    took_password(online("push", s))
    say("Done. The app now sends its emails from " + s["FROM_EMAIL"])
    print("Try it: open the website, press “Forgot password?” and enter your email.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit("\nStopped. Run the same command again to go on.")
