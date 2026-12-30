"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { blockPerson, checkSite, dismissSite, findPosts, updateNow, useSite as setSiteUse } from "@/app/admin-actions";
import { seenTicket, setTicketStatus } from "@/app/actions";
import { ACTIONS, type AdminPost, type AdminSite, type Health, type LogRow, type Person } from "@/lib/admin";
import { closed, REASONS, type TicketRow } from "@/lib/feedback";
import { Answer, Detail, isNew, look, Row } from "./Feedback";
import FixPost, { fixedNames } from "./FixPost";
import { Avatar } from "./Shell";
import { Drawer } from "./ui/Drawer";
import { Icon } from "./ui/Icon";
import type { Option } from "./ui/Select";
import { Tabs, TabScroller } from "./ui/Tabs";
import { useToast } from "./ui/Toast";

type View = "inbox" | "sites" | "posts" | "health" | "people";
const VIEWS: View[] = ["inbox", "sites", "posts", "health", "people"];
const LABEL: Record<View, string> = { inbox: "Inbox", sites: "Sites", posts: "Posts", health: "Health", people: "People" };
const LOST = "The connection was lost. Try again.";
const short = (url: string) => url.trim().replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Douala" });
const time = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Douala" });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
function ago(iso: string | null, now: number): string {
  if (!iso) return "never";
  const min = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  return min < 2 ? "just now" : min < 60 ? `${min} minutes ago` : min < 2880 ? plural(Math.round(min / 60), "hour") + " ago" : plural(Math.round(min / 1440), "day") + " ago";
}

type Props = { tickets: TicketRow[]; sites: AdminSite[]; people: Person[]; health: Health; log: LogRow[]; places: Option[]; loadedAt: number };
export default function Desk({ tickets, sites, people, health, log, places, loadedAt }: Props) {
  const [view, setView] = useState<View>("inbox");
  const [dir, setDir] = useState(0);
  const [post, setPost] = useState<AdminPost | null>(null);
  const [fixing, setFixing] = useState(false);
  const [round, setRound] = useState(0); // a correction was saved: the Posts tab looks again
  const router = useRouter();
  const toast = useToast();
  useEffect(() => { document.title = "Admin · Opportunity Filter"; }, []);
  const [reports, setReports] = useState<number[]>([]); // open reports on this post, when it was opened from one
  const fix = (p: AdminPost, from: number[] = []) => { setPost(p); setReports(from); setFixing(true); };
  const fixById = async (id: number) => {
    const res = await findPosts(`#${id}`).catch(() => ({ posts: [], error: LOST }));
    if (res.posts[0]) fix(res.posts[0], tickets.filter((t) => t.kind === "match" && t.opportunity_id === id && !closed(t)).map((t) => t.id)); else toast({ text: res.error ?? "This post does not exist any more.", bad: true });
  };
  const refused = useMemo(() => groupRefused(sites), [sites]);
  const count: Partial<Record<View, number>> = { inbox: tickets.filter((t) => !t.mine && !closed(t)).length, sites: refused.length };
  return (
    <>
      <main className="page-in mx-auto max-w-3xl px-4 pt-4 pb-24 sm:px-6 lg:pt-8">
        <h1 className="text-[1.5rem] leading-tight font-bold tracking-[-0.015em] sm:text-[1.875rem]">Admin</h1>
        <p className="mt-1.5 text-pretty text-ink-2">What you change here changes for everybody.</p>
        <div className="-mx-4 mt-5"><TabScroller active={view}><Tabs label="Admin" active={view} items={VIEWS.map((key) => ({ key, label: LABEL[key], count: count[key] || undefined }))}
          onPick={(k) => { setDir(Math.sign(VIEWS.indexOf(k as View) - VIEWS.indexOf(view))); setView(k as View); }} /></TabScroller></div>
        <div key={view} className="view-enter" style={{ "--dx": `${dir * 16}px` } as React.CSSProperties}>
          {view === "inbox" && <Inbox tickets={tickets} onFix={fixById} />}
          {view === "sites" && <SitesTab refused={refused} sites={sites} now={loadedAt} />}
          {view === "posts" && <Posts key={round} onFix={fix} />}
          {view === "health" && <HealthTab h={health} sites={sites} log={log} now={loadedAt} />}
          {view === "people" && <People people={people} now={loadedAt} />}
        </div>
      </main>
      <Drawer open={fixing} onClose={() => setFixing(false)} title="Correct a post">
        {post && <FixPost key={`${post.id}-${round}`} post={post} places={places} closes={reports.length}
          onSaved={async (undo) => { setFixing(false); setRound((n) => n + 1); if (!undo) for (const id of reports) await setTicketStatus(id, "done"); router.refresh(); }} />}
      </Drawer>
    </>
  );
}

function Search({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return <label className="relative mt-4 block"><span className="sr-only">{label}</span><Icon name="search" size={18} className="absolute top-1/2 left-3 -translate-y-1/2 text-ink-2" />
    <input value={value} onChange={(e) => onChange(e.target.value)} type="search" placeholder={label} className="field pl-10" /></label>;
}
const Empty = ({ title, text }: { title: string; text: string }) => <div className="px-4 py-12 text-center"><p className="text-[1.125rem] font-semibold">{title}</p><p className="mx-auto mt-1 max-w-sm text-pretty text-ink-2">{text}</p></div>;
const H2 = ({ children }: { children: ReactNode }) => <h2 className="mt-8 text-[1.125rem] font-semibold">{children}</h2>;

// ---------------------------------------------------------------- inbox
const FILTERS = [["all", "All"], ["bug", "Problems"], ["match", "Wrong posts"], ["idea", "Ideas"], ["question", "Questions"]] as const;
function Inbox({ tickets, onFix }: { tickets: TicketRow[]; onFix: (id: number) => Promise<void> }) {
  const [kind, setKind] = useState<string>("all");
  const [find, setFind] = useState("");
  const [open, setOpen] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [fresh] = useState(() => new Set(tickets.filter((t) => isNew(t, true)).map((t) => t.id))); // as it was on arrival, so opening one moves nothing
  const shown = tickets.find((t) => t.id === openId);
  const list = tickets.filter((t) => (kind === "all" || t.kind === kind) && `${t.title} ${t.body} ${t.author_name} ${t.reason ? REASONS[t.reason] : ""}`.toLowerCase().includes(find.trim().toLowerCase()))
    .sort((a, b) => Number(fresh.has(b.id)) - Number(fresh.has(a.id)) || b.id - a.id);
  const also = (t: TicketRow) => (t.kind === "match" && t.opportunity_id ? tickets.filter((x) => x.id !== t.id && x.kind === "match" && x.opportunity_id === t.opportunity_id && !closed(x)).length : 0);
  const groups = [{ label: "", items: list.filter((t) => !closed(t)) }, { label: "Finished", items: list.filter(closed) }];
  return (
    <>
      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Show">
        {FILTERS.map(([k, label]) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
          className={`min-h-10 rounded-md border px-3 transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.97] ${kind === k ? "border-accent bg-accent-soft text-accent-strong" : "border-line-strong"}`}>{label}</button>)}</div>
      {tickets.length > 6 && <Search value={find} onChange={setFind} label="Search the inbox" />}
      {!list.length ? <Empty title={find ? "Nothing matches" : "Nothing here"} text={find ? "Try another word." : "What people report, ask or suggest arrives here."} />
        : groups.map((g) => g.items.length > 0 && <section key={g.label}>{g.label && <H2>{g.label}</H2>}
          <ul className={g.label ? "mt-2 border-t border-line" : "mt-3"}>{g.items.map((t) => <Row key={t.id} t={t} admin also={also(t)} onOpen={() => { setOpenId(t.id); setOpen(true); if (isNew(t, true)) seenTicket(t.id); }} />)}</ul></section>)}
      <Drawer open={open && !!shown} onClose={() => setOpen(false)} title={shown ? look(shown.kind).name : "Ticket"} footer={shown ? <Answer key={shown.id} t={shown} /> : undefined}>
        {shown && <Detail key={shown.id} t={shown} admin onGone={() => setOpen(false)}>
          {shown.opportunity_id && <button type="button" disabled={busy} className="btn btn-main" onClick={async () => { setBusy(true); await onFix(shown.opportunity_id!); setBusy(false); setOpen(false); }}><Icon name="pencil" size={18} />{busy ? "One moment…" : "Correct this post"}</button>}
        </Detail>}
      </Drawer>
    </>
  );
}

// ---------------------------------------------------------------- sites
type Refusal = { host: string; tries: AdminSite[]; people: string[]; last: AdminSite };
/** One entry per website, the most wanted first: how many different people tried to add it. */
function groupRefused(sites: AdminSite[]): Refusal[] {
  const used = new Set(sites.filter((s) => s.status === "checking" || (s.collectable && s.status === "active")).map((s) => s.host)); // or being checked right now
  const by = new Map<string, AdminSite[]>();
  for (const s of sites) if (s.problem && !s.collectable && s.status !== "checking" && s.problem.code !== "duplicate" && !used.has(s.host)) by.set(s.host, [...(by.get(s.host) ?? []), s]);
  return [...by].map(([host, tries]) => {
    const names = new Map(tries.map((t) => [t.added_by ?? t.added_by_name ?? "", t.added_by_name ?? "Somebody"]));
    return { host, tries, people: [...names.values()], last: tries[0] }; // newest first, as the database gives them
  }).sort((a, b) => b.people.length - a.people.length || b.last.id - a.last.id);
}
// What an admin's word can change. The others need another link, or the site itself to change.
const OVERRULE = new Set(["not_opportunities", "no_posts"]);

function SitesTab({ refused, sites, now }: { refused: Refusal[]; sites: AdminSite[]; now: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [host, setHost] = useState<string | null>(null);
  const shown = refused.find((r) => r.host === host);
  const checking = sites.filter((s) => s.status === "checking" || (s.step && s.status === "active"));
  const used = sites.filter((s) => s.collectable && s.status === "active"), stopped = sites.filter((s) => s.collectable && s.status === "removed");
  const busy = checking.length > 0;
  // While a check runs, look again every few seconds; online it can take until the update, so not forever.
  useEffect(() => {
    if (!busy) return;
    let n = 0;
    const timer = setInterval(() => { if (++n > 40) clearInterval(timer); else if (!document.hidden) router.refresh(); }, 4000);
    return () => clearInterval(timer);
  }, [busy, router]);
  return (
    <>
      {checking.length > 0 && <ul className="mt-4 space-y-2">{checking.map((s) => <li key={s.id} className="flex items-center gap-3 rounded-lg bg-accent-soft px-4 py-3"><Icon name="search" className="text-accent" /><p className="min-w-0 [overflow-wrap:anywhere]"><span className="font-semibold">{short(s.url)}</span>: {s.step ?? "waiting for its check"}…</p></li>)}</ul>}
      <H2>Links the app refused</H2>
      {!refused.length ? <p className="mt-1 text-ink-2">None at the moment. When somebody adds a site and it is refused, you see it here.</p> : <>
        <p className="mt-1 text-pretty text-ink-2">The most wanted come first. Open one to see why, and take it anyway if it is good.</p>
        <ul className="mt-2 border-t border-line">{refused.map((r) => (
          <li key={r.host} className="hoverable relative -mx-2 flex items-center gap-3 rounded-md border-b border-line px-2 py-3.5">
            <span className={`flex size-11 shrink-0 flex-col items-center justify-center rounded-md ${r.people.length > 1 ? "bg-amber-bg text-amber" : "bg-panel text-ink-2"}`}><span className="leading-none font-semibold tabular-nums">{r.people.length}</span><Icon name="users" size={14} className="mt-0.5" /></span>
            <div className="min-w-0 flex-1"><button type="button" onClick={() => { setHost(r.host); setOpen(true); }} className="text-left font-semibold [overflow-wrap:anywhere] after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:rounded-md focus-visible:after:outline-2 focus-visible:after:outline-accent">{r.host}</button>
              <p className="text-pretty text-ink-2">{r.last.problem!.title}</p>
              <p className="truncate text-ink-2">{r.people.slice(0, 3).join(", ")}{r.people.length > 3 && ` and ${r.people.length - 3} more`}, {day(r.last.created_at)}</p></div>
            <Icon name="right" size={18} className="text-ink-2" />
          </li>))}</ul></>}
      <H2>{plural(used.length, "site")} in use</H2>
      <ul className="mt-2 border-t border-line">{used.map((s) => <SiteLine key={s.id} s={s} now={now} />)}</ul>
      {stopped.length > 0 && <><H2>Not in use</H2><ul className="mt-2 border-t border-line">{stopped.map((s) => <SiteLine key={s.id} s={s} now={now} />)}</ul></>}
      <Drawer open={open && !!shown} onClose={() => setOpen(false)} title="Refused link">{shown && <Refused key={shown.host} r={shown} onDone={() => setOpen(false)} />}</Drawer>
    </>
  );
}

function Refused({ r, onDone }: { r: Refusal; onDone: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const p = r.last.problem!;
  const can = OVERRULE.has(p.code);
  const [link, setLink] = useState(r.last.url.trim());
  const [trust, setTrust] = useState(can);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const check = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    const res = await checkSite(r.last.id, link, trust).catch(() => ({ error: LOST, now: false }));
    setBusy(false);
    if (res.error) return setError(res.error);
    toast({ text: res.now ? "Checking it now. The result shows up in a minute or two." : "It is checked at the next update, within 6 hours." });
    router.refresh(); onDone();
  };
  const aside = async () => {
    setBusy(true); setError(null);
    const problem = await dismissSite(r.tries.map((t) => t.id)).catch(() => LOST);
    setBusy(false);
    if (problem) return setError(problem);
    toast({ text: `${r.host} was set aside. It comes back if somebody adds it again.` });
    router.refresh(); onDone();
  };
  return (
    <div className="[overflow-wrap:anywhere]">
      <h3 className="text-[1.375rem] leading-snug font-bold tracking-[-0.01em]">{r.host}</h3>
      <p className="mt-1.5 text-ink-2">{plural(r.people.length, "person", "people")} tried to add it: {r.people.join(", ")}</p>
      <div className="mt-4 rounded-lg bg-panel px-4 py-3"><p className="font-semibold">{p.title}</p><p className="mt-0.5 text-pretty">{p.fix}</p>{p.detail && <p className="mt-1 text-ink-2">{p.detail}</p>}</div>
      <a href={/^https?:/.test(link) ? link : `https://${link}`} target="_blank" rel="noopener noreferrer" className="btn btn-quiet mt-3">Look at the site<Icon name="open" size={18} /></a>
      <form onSubmit={check} className="mt-6 space-y-4 border-t border-line pt-5">
        <label className="block font-medium">Link to read
          <input value={link} onChange={(e) => setLink(e.target.value)} required maxLength={500} inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} className="field mt-1.5 font-normal" /></label>
        <p className="text-pretty text-ink-2">The page that lists its opportunities often works better than the front page.</p>
        <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2"><input type="checkbox" checked={trust} onChange={(e) => setTrust(e.target.checked)} className="mt-0.5" /><span><span className="font-medium">I looked: it is about opportunities</span><span className="block text-pretty text-ink-2">The app then skips that question. Sites behind a login, or that keep programs out, still can&apos;t be read.</span></span></label>
        {error && <p role="alert" className="flex gap-2 rounded-md bg-red-bg px-3 py-2.5"><Icon name="alert" size={18} className="mt-[3px] text-red" />{error}</p>}
        <div className="flex flex-wrap gap-2"><button disabled={busy} className="btn btn-main flex-1">{busy ? "One moment…" : trust ? "Take this site" : "Check it again"}</button>
          <button type="button" disabled={busy} onClick={aside} className="btn btn-quiet">Set aside</button></div>
      </form>
    </div>
  );
}

/** A line with one action that asks before it acts. */
function Sure({ label, ask, yes, bad = false, run, children }: { label: string; ask: string; yes: string; bad?: boolean; run: () => Promise<string | null>; children: ReactNode }) {
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const toast = useToast();
  return (
    <li className="border-b border-line py-3.5">
      <div className="flex items-center gap-3">{children}{!sure && <button type="button" className="btn btn-quiet" onClick={() => setSure(true)}>{label}</button>}</div>
      <div className="fold" data-closed={sure ? undefined : ""} inert={!sure}><div><div className="mt-2 flex flex-wrap items-center gap-2"><p className="mr-auto min-w-0 basis-60 text-pretty max-sm:basis-full">{ask}</p>
        <button type="button" className="btn btn-quiet" onClick={() => setSure(false)}>Cancel</button>
        <button type="button" disabled={busy} className={`btn ${bad ? "bg-red-bg text-red" : "btn-main"}`} onClick={async () => { setBusy(true); const problem = await run().catch(() => LOST); setBusy(false); if (problem) toast({ text: problem, bad: true }); else { setSure(false); router.refresh(); } }}>{busy ? "One moment…" : yes}</button></div></div></div>
    </li>
  );
}

function SiteLine({ s, now }: { s: AdminSite; now: number }) {
  const on = s.status === "active";
  return (
    <Sure label={on ? "Stop" : "Use again"} bad={on} yes={on ? "Stop" : "Use again"} run={() => setSiteUse(s.id, !on)}
      ask={on ? "Stop collecting from it? Posts already here stay until they close." : "Collect from it again at the next update?"}>
      <Avatar name={s.name ?? s.host} size={40} />
      <div className="min-w-0 flex-1"><a href={/^https?:/.test(s.url) ? s.url : `https://${s.host}`} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1.5 font-semibold underline-offset-4 hover:underline"><span className="truncate">{s.name ?? s.host}</span><Icon name="open" size={14} className="text-ink-2" /></a>
        <p className="text-ink-2">{s.is_default ? "From the start" : `Added by ${s.added_by_name ?? "somebody"}`}{s.approved && ", taken by an admin"} · {plural(s.posts, "post")}</p>
        {on && <p className={s.last_error ? "text-amber" : "text-ink-2"}>{s.last_error ? `Failed at the last update. Last read ${ago(s.last_ok_at, now)}.` : `Read ${ago(s.last_ok_at, now)}`}</p>}
        {on && s.last_error && <details><summary className="w-fit cursor-pointer text-ink-2">Technical detail</summary><code className="block text-[0.875rem] [overflow-wrap:anywhere]">{s.last_error}</code></details>}</div>
    </Sure>
  );
}

// ---------------------------------------------------------------- posts
function Posts({ onFix }: { onFix: (p: AdminPost) => void }) {
  const [text, setText] = useState(() => (typeof window === "undefined" ? "" : sessionStorage.getItem("desk-find") ?? ""));
  const [res, setRes] = useState<{ posts: AdminPost[]; error?: string } | null>(null);
  const turn = useRef(0);
  useEffect(() => {
    sessionStorage.setItem("desk-find", text);
    const mine = ++turn.current;
    const t = setTimeout(async () => { const r = await findPosts(text).catch(() => ({ posts: [], error: LOST })); if (mine === turn.current) setRes(r); }, text ? 300 : 0);
    return () => clearTimeout(t);
  }, [text]);
  return (
    <>
      <Search value={text} onChange={setText} label="Words from the title, or the link of the post" />
      {!res ? <p className="py-12 text-center text-ink-2">Looking…</p> : res.error ? <p role="alert" className="mt-4 flex gap-2 rounded-md bg-red-bg px-3 py-2.5"><Icon name="alert" size={18} className="mt-[3px] text-red" />{res.error}</p>
        : !res.posts.length ? <Empty title={text.trim() ? "No post matches" : "Nothing corrected yet"} text={text.trim() ? "Try fewer words, or paste the link of the post." : "Search for a post to correct its deadline, countries or anything else, or to hide it. Those you changed are listed here."} />
        : <>{!text.trim() && <H2>Corrected or hidden</H2>}
          <ul className={text.trim() ? "mt-3" : "mt-2 border-t border-line"}>{res.posts.map((p) => (
            <li key={p.id} className="hoverable relative -mx-2 flex items-center gap-3 rounded-md border-b border-line px-2 py-3.5"><div className="min-w-0 flex-1">
              <button type="button" onClick={() => onFix(p)} className="line-clamp-2 text-left font-semibold [overflow-wrap:anywhere] after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:rounded-md focus-visible:after:outline-2 focus-visible:after:outline-accent">{p.title}</button>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-ink-2">{p.hidden && <span className="tag bg-red-bg text-red">Hidden</span>}{p.fixed && <span className="tag bg-accent-soft text-accent-strong">Corrected: {fixedNames(p)}</span>}
                <span>{p.deadline ? `Closes ${day(p.deadline)}` : p.deadline_status === "rolling" ? "No fixed date" : "No deadline found"}</span></p></div>
              <Icon name="right" size={18} className="text-ink-2" /></li>))}</ul>
          {res.posts.length === 25 && <p className="mt-3 text-ink-2">Only the newest 25 are shown. Add a word to narrow it down.</p>}</>}
    </>
  );
}

// ---------------------------------------------------------------- health
const RUN: Record<string, string> = { running: "Reading", done: "Finished", limit: "Stopped at a limit", stopped: "Stopped", crashed: "Broke off" };
function HealthTab({ h, sites, log, now }: { h: Health; sites: AdminSite[]; log: LogRow[]; now: number }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const failing = sites.filter((s) => s.status === "active" && s.last_error);
  const late = !h.last_sites || now - Date.parse(h.last_sites) > 8 * 3600_000;
  const refusedCall = !!h.answer && (h.answer.error !== null || (h.answer.code ?? 200) >= 400);
  const last = h.runs[0];
  const trouble = [
    ...(h.timer && !h.timer.on ? ["The timer is switched off, so nothing updates by itself."] : []),
    ...(late ? [`No site was read since ${h.last_sites ? time(h.last_sites) : "the start"}. Updates should come every 6 hours.`] : []),
    ...(refusedCall ? [`The last update call failed: ${h.answer!.error ?? `answer ${h.answer!.code}`}.`] : []),
    ...(failing.length ? [`${plural(failing.length, "site")} did not answer: ${failing.map((s) => s.name ?? s.host).join(", ")}.`] : []),
    ...(last && last.status !== "done" && last.status !== "running" ? [`The AI stopped before it was done${last.errors?.[0] ? `: ${last.errors[0].title}. ${last.errors[0].fix}` : "."}`] : []),
  ];
  const facts: [string, string, string?][] = [
    ["Last update", ago(h.last_sites, now), h.last_sites ? time(h.last_sites) : undefined], ["Open opportunities", String(h.open_posts), `${h.new_day} new today, ${h.new_week} this week`],
    ["Waiting for the AI", String(h.waiting)], ["AI cost this month", `$${Number(h.cost).toFixed(2)}`, Number(h.members_cost) > 0 ? `and $${Number(h.members_cost).toFixed(2)} on members' keys` : undefined],
    ["Database size", `${h.db_mb} MB`, "500 MB are free"],
  ];
  return (
    <>
      <div className={`mt-5 flex gap-3 rounded-lg px-4 py-4 ${trouble.length ? "bg-amber-bg" : "bg-green-bg"}`}><Icon name={trouble.length ? "alert" : "checkCircle"} className={`mt-0.5 ${trouble.length ? "text-amber" : "text-green"}`} />
        <div className="min-w-0"><p className="font-semibold">{trouble.length ? "Something needs a look" : "Everything works"}</p>{trouble.map((t) => <p key={t} className="mt-0.5 text-pretty [overflow-wrap:anywhere]">{t}</p>)}</div></div>
      <dl className="mt-4 border-t border-line">{facts.map(([k, v, more]) => <div key={k} className="flex items-baseline justify-between gap-4 border-b border-line py-3"><dt>{k}</dt><dd className="text-right"><span className="font-semibold tabular-nums">{v}</span>{more && <span className="block text-ink-2">{more}</span>}</dd></div>)}</dl>
      <div className="mt-4 flex flex-wrap items-center gap-3"><button type="button" disabled={busy} className="btn btn-quiet max-sm:w-full" onClick={async () => { setBusy(true); const problem = await updateNow().catch(() => LOST); setBusy(false); toast(problem ? { text: problem, bad: true } : { text: "The update started. It takes up to 5 minutes." }); if (!problem) router.refresh(); }}>{busy ? "Starting…" : "Update now"}</button>
        <p className="text-ink-2">It also runs by itself every 6 hours.</p></div>
      <H2>What the AI read</H2>
      {!h.runs.length ? <p className="mt-1 text-ink-2">Nothing yet.</p> : <ul className="mt-2 border-t border-line">{h.runs.map((r) => <li key={r.id} className="flex items-baseline justify-between gap-4 border-b border-line py-3"><div><p>{time(r.started_at)}</p><p className="text-ink-2">{RUN[r.status] ?? r.status}</p></div><p className="text-right tabular-nums">{plural(r.read_count, "post")}{r.failed_count > 0 && <span className="text-red">, {r.failed_count} failed</span>}<span className="block text-ink-2">${Number(r.cost_usd ?? 0).toFixed(3)}</span></p></li>)}</ul>}
      <H2>What admins did</H2>
      {!log.length ? <p className="mt-1 text-ink-2">Nothing yet. Every change made here is written down, and nobody can erase it from the website.</p> : <ul className="mt-2 border-t border-line">{log.map((l) => <li key={l.id} className="border-b border-line py-3"><p>{ACTIONS[l.action] ?? l.action}</p><p className="text-ink-2 [overflow-wrap:anywhere]">{l.target}, {time(l.at)}</p></li>)}</ul>}
    </>
  );
}

// ---------------------------------------------------------------- people
function People({ people, now }: { people: Person[]; now: number }) {
  const [find, setFind] = useState("");
  const active = people.filter((p) => p.last_seen && now - Date.parse(p.last_seen) < 7 * 86400_000).length;
  const fresh = people.filter((p) => now - Date.parse(p.joined) < 7 * 86400_000).length;
  const list = people.filter((p) => p.email.toLowerCase().includes(find.trim().toLowerCase()));
  return (
    <>
      <p className="mt-5"><span className="font-semibold">{plural(people.length, "account")}</span>, {active} active and {fresh} new in the last 7 days.</p>
      <p className="mt-1 text-pretty text-ink-2">What somebody saves or applies to is theirs, so it is not shown here.</p>
      {people.length > 6 && <Search value={find} onChange={setFind} label="Search by email" />}
      <ul className="mt-3 border-t border-line">{list.map((p) => {
        const about = <><Avatar name={p.email} size={40} /><div className="min-w-0 flex-1"><p className="font-semibold [overflow-wrap:anywhere]">{p.email}</p>
          <p className="text-ink-2">{p.admin && <span className="tag mr-2 bg-accent-soft text-accent-strong">Admin</span>}{p.blocked && <span className="tag mr-2 bg-red-bg text-red">Blocked</span>}Joined {day(p.joined)}, last here {ago(p.last_seen, now)}</p>
          <p className="text-ink-2">{plural(p.profiles, "profile")}, {plural(p.tickets, "ticket")}, {plural(p.sites, "site")} added</p></div></>;
        return p.admin ? <li key={p.id} className="flex items-center gap-3 border-b border-line py-3.5">{about}</li>
          : <Sure key={p.id} label={p.blocked ? "Unblock" : "Block"} bad={!p.blocked} yes={p.blocked ? "Unblock" : "Block"} run={() => blockPerson(p.id, !p.blocked)}
            ask={p.blocked ? "Let this person sign in again?" : "Sign this person out and refuse the next sign-in? Nothing of theirs is deleted."}>{about}</Sure>; })}</ul>
      {!list.length && <Empty title="Nobody matches" text="Try another part of the email." />}
    </>
  );
}
