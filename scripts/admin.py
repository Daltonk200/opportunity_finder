"""Decides who is an admin of the online app. Only possible from this computer, never from the website.

    .venv/bin/python scripts/admin.py                    # who is an admin
    .venv/bin/python scripts/admin.py add EMAIL          # make somebody an admin (they need an account first)
    .venv/bin/python scripts/admin.py remove EMAIL
    .venv/bin/python scripts/admin.py new-phone EMAIL    # lost the phone: forget its code, a new one is set up at the next visit
"""
from __future__ import annotations

import sys

import psycopg

from go_online import stop
from online_updates import online_url


def main(args: list[str]) -> None:
    if args and (args[0] not in ("add", "remove", "new-phone") or len(args) != 2):
        stop("use: admin.py [add | remove | new-phone] EMAIL")
    with psycopg.connect(online_url()) as db:
        if args:
            what, email = args[0], args[1].strip().lower()
            row = db.execute("select id from auth.users where lower(email) = %s", (email,)).fetchone()
            if not row:
                stop(f"{email} has no account on the website.")
            if what == "add":
                db.execute("insert into admins values (%s) on conflict do nothing", row)
            elif what == "remove":
                db.execute("delete from admins where user_id = %s", row)
            else:
                db.execute("delete from auth.mfa_factors where user_id = %s", row)
                db.execute("delete from auth.sessions where user_id = %s", row)  # signed out everywhere, in case the phone was stolen
            print("Done.")
        print("Admins:")
        for email, lock in db.execute("select u.email, exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified') "
                                      "from admins a join auth.users u on u.id = a.user_id order by 1"):
            print(f"  {email}  ({'code set up' if lock else 'no code yet'})")


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except psycopg.Error as e:
        stop(f"the online database said: {e}")
