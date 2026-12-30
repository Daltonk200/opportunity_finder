"""The online updater: one normal collector run, started by a timer in the database (see scripts/online_updates.py)."""
import hmac
import json
import logging
import os
import sys
from http.server import BaseHTTPRequestHandler
from pathlib import Path

import psycopg

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

# A run may last 5 minutes here, so it takes smaller bites; the rest waits for the next run.
os.environ.setdefault("MEMBER_SITE_POSTS", "60")
from collector.ai_errors import redact  # noqa: E402
from collector.run import main  # noqa: E402

log = logging.getLogger("updater")


class handler(BaseHTTPRequestHandler):
    def answer(self, code: int, **body) -> None:
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps(body).encode())

    def do_POST(self) -> None:
        secret = os.environ.get("UPDATE_SECRET", "")
        given = self.headers.get("Authorization", "")
        if not secret or not hmac.compare_digest(given.encode(), f"Bearer {secret}".encode()):
            return self.answer(401, error="not allowed")
        try:
            # Held by this connection: a second start while one is running does nothing.
            with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as lock:
                if not lock.execute("select pg_try_advisory_lock(420003)").fetchone()[0]:
                    return self.answer(200, status="already running")
                main(["--ai-limit", "60"])
        except Exception as e:
            log.exception("the update failed")
            return self.answer(500, status="failed", error=redact(f"{type(e).__name__}: {e}")[:300])
        self.answer(200, status="done")
