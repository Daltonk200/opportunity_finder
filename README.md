# Opportunity Filter

Collects opportunities from four sites, plus any site members add, and shows each person only what they qualify for:

- opportunitiescorners.com, opportunitiesforyouth.org, opportunitiesforafricans.com (WordPress API)
- scholarships365.info (sitemap + article pages)

```
collector/   Python: fetch posts → rule extraction → (AI for hard fields) → Postgres
web/         Next.js dashboard: sign-in, profiles, filtered feed
supabase/    database schema (migrations) and local dev config
shared/      country list with groups (Africa, Commonwealth, Francophone, developing...)
```

## How it decides

1. **Rules (free)** read every post: deadline, age limits, "open to all nationalities",
   "for young Nigerians", U.S.-only, Africa-only, funding, application fee, IELTS, women-only, type.
2. **AI (cents a month)** reads only posts that are still open, not guides, not duplicates and not clearly
   closed to everyone in `FOCUS_COUNTRIES`. It sends a trimmed version (intro + eligibility + deadline
   lines) and gets back countries (with exceptions), education, fields, who can apply, languages, and any special
   condition ("Must be a practising STEM teacher"), which sends the post to Check yourself.
   Each post is read once; the result is shared by everyone.
3. **Matching** happens in the dashboard per profile: **You qualify / Check yourself / Not for you**,
   with the reason shown on every card.

Expired posts disappear automatically (Cameroon time). Posts with no deadline stay 45 days
(120 if the deadline is "rolling"), and posts whose title year is in the past are hidden.

## Sites members add

On the **Sites** page anyone can paste a link; everybody sees who added it. `collector/sites.py` checks it first:
can it be opened without a login, does it list posts we can read (WordPress API, RSS/Atom feed or sitemap), are they
recent, and are at least 40% of the newest ones opportunities? The AI judges that (about $0.0001 a check; key words
when no AI is available). A refusal says why: needs a login, not about opportunities, asleep, blocks programs,
already here, wrong address. `robots.txt` is respected, and links to private or local addresses are never opened.
On this computer the check starts at once; online it waits for the next update.

## Members' own AI keys

On the **AI keys** page a member adds a key (OpenRouter, Gemini, Claude, OpenAI, Groq, Mistral or DeepSeek) and a monthly
budget. The browser tests it directly at the provider, then locks it with a public key (RSA-OAEP, tied to that person and
provider). The database and the website only hold the locked text, and no page can show it again.

- Only the collector opens it, with `READER_PRIVATE_KEY` from `.env`. **Whoever has that value and the database can open the
  keys**, so keep it secret, and keep a copy: if it is lost, members must add their keys again.
- Members' keys are used first (least used budget first), the app's own key last. A call only starts if its highest price
  still fits the budget. OpenRouter reports real costs; for the others the cost is worked out from list prices.
- Problems with a key (not accepted, no credit...) are shown to its owner only.

Run `.venv/bin/python -m collector.vault` once to create the key pair; it never replaces an existing one.

## The admin page
Admins get **Admin** in the menu (`/desk`); everybody else gets the same 404 as for any unknown address. The address is not
what protects it: this code is public. Every admin function in the database (`supabase/migrations/20261231120000_admin.sql`) checks

1. that the person is in the table `admins`, and
2. that they gave a code from an authenticator app in this session, in the last 12 hours. The first visit sets the phone up.

What admins can do: answer tickets, take refused sites anyway, correct or hide posts (later readings keep the corrections), start an
update, see who has an account, and block somebody. Each of these is written to `admin_log`, which the website cannot change.

Admins are only named from this computer:

```bash
.venv/bin/python scripts/admin.py                   # who is an admin
.venv/bin/python scripts/admin.py add EMAIL         # or: remove EMAIL
.venv/bin/python scripts/admin.py new-phone EMAIL   # lost the phone
```

## Run it locally

Needs Python 3.12, Node 20 and Docker.

```bash
supabase start                         # local Postgres + Auth, applies supabase/migrations
cp .env.example .env                   # add your OPENROUTER_API_KEY (needed for "You qualify")
python3 -m venv .venv && .venv/bin/pip install -r collector/requirements.txt
cp web/.env.example web/.env.local     # anon key: `supabase status`
.venv/bin/python -m collector.vault    # the lock for members' AI keys
.venv/bin/python -m collector.run --backfill 30
```

```bash
cd web
npm install && npm run dev             # http://localhost:3000
```

### Let the AI read the waiting posts

Press **Read them now** in the dashboard, or run `.venv/bin/python -m collector.run --ai-only`.
Keys are read from `.env` at every start, so a corrected key needs no restart. The dashboard shows
progress, and when it stops it says why: key not accepted, no key, daily limit used up, no credit,
model not found, provider down, no internet. The same text is in `logs/ai.log`; every run is a row in `ai_runs`.

### Which model, and what it costs

About 100 to 150 posts arrive a week, so 600 a month at most. Measured on 2026-12-28 with 20 real posts
(150 facts checked by hand):

| Model | Correct | 600 posts |
|---|---|---|
| `deepseek/deepseek-v4.1-flash-1214` (used) | 150 of 150 | $0.12 |
| `google/gemma-4-31b-it` (backup) | 149 | $0.18 |
| `openai/gpt-6-luna` | 149 | $0.14 |
| `qwen/qwen4-35b-a3b` | 148, guesses degree rules | $0.06 |

After changing the question in `collector/ai.py`, re-read the stored posts (about 7 cents): set `ai_status='pending'` and
`ai_attempts=0` where `ai_status='done'`, then run `--ai-only --ai-limit 1000`.

Free models were tried too: busy most of the time, or up to 49 seconds a post. `AI_MONTHLY_BUDGET` stops
the reading before it can cost more than you chose; set a limit on the key at OpenRouter as well.

Tests:

```bash
.venv/bin/python -m pytest collector/tests
cd web && npm run test:match
```

## Put it online (all free tiers)

```bash
.venv/bin/python scripts/go_online.py
```

It signs you in, creates the Supabase project and its tables, copies the posts already read, sets the GitHub secrets,
publishes the website on Vercel and starts the first update. It can be run again at any time. The online database
password is kept in `.env.online` (never committed). 

Then turn on the automatic updates (every 6 hours, on Vercel, started by a timer in the Supabase database):

```bash
.venv/bin/python scripts/online_updates.py
```

From then on, one `git push` to `main` publishes both the website and the collector. Two things are not published by a
push: a changed key in `.env` (run the command above again) and a new file in `supabase/migrations`
(`supabase db push --remote`).

So that people get the forgot-password email, put `SMTP_SERVER`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD` and
`FROM_EMAIL` in `.env` and run `.venv/bin/python scripts/email_setup.py`.

By hand, the same steps are:

1. **Supabase**: create a project, then `supabase link --project-ref <ref>` and `supabase db push`.
   Under Authentication → URL configuration, set the site URL to your Vercel URL.
2. **Vercel**: import the repo, set the root directory to `web`, add `NEXT_PUBLIC_SUPABASE_URL`
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `NEXT_PUBLIC_READER_KEY` (from `web/.env.local`).
3. **GitHub Actions**: add repository secrets `DATABASE_URL` (Supabase session-pooler URI),
   `OPENROUTER_API_KEY`, `READER_PRIVATE_KEY` (from `.env`) and optionally `GEMINI_API_KEY`. The workflow in
   `.github/workflows/collect.yml` runs every 6 hours; run it once by hand to backfill.

## Useful knobs (env)

| Variable | Default | What it does |
|---|---|---|
| `FOCUS_COUNTRIES` | `CM` | Skip AI for posts clearly closed to these nationalities |
| `AI_MAX_PER_RUN` | `150` | AI calls per run |
| `AI_DELAY` | `4` | Seconds between calls to free models (paid ones run in parallel, `AI_PARALLEL`, default 5) |
| `AI_MONTHLY_BUDGET` | `2` | Dollars a month; reading stops there |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Any Gemini model your key can use |
| `OPENROUTER_MODELS` | `deepseek/deepseek-v4.1-flash-1214,google/gemma-4-31b-it` | Tried in order, comma-separated |

The illustrations in `web/public/art` are drawn by `web/scripts/build-art.mjs` (Open Peeps, CC0).

After changing rules in `collector/rules.py`, run `python -m collector.run --reprocess` to apply them to stored posts.
When the country list changes (`shared/countries.tsv`), run `python -m collector.export_countries`.
