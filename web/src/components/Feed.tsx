"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { setStatus } from "@/app/actions";
import type { AiState } from "@/lib/ai-types";
import type { Report } from "@/lib/feedback";
import { countryName, type MatchResult, type Opportunity } from "@/lib/match";
import AiReader from "./AiReader";
import Detail, { FUNDING, typeName } from "./Detail";
import { LISTS, useShell, type ListKey } from "./Shell";
import Wrong from "./Wrong";
import { Drawer } from "./ui/Drawer";
import { Art, Icon } from "./ui/Icon";
import { Select } from "./ui/Select";
import { TabScroller, Tabs } from "./ui/Tabs";
import { useToast } from "./ui/Toast";

export type Status = "saved" | "applied" | "dismissed" | null;
export type Item = { o: Opportunity; m: MatchResult; status: Status };

const TYPES: [string, string][] = [
  ["scholarship", "Scholarships"], ["fellowship", "Fellowships"], ["internship", "Internships"],
  ["conference", "Conferences"], ["exchange", "Exchanges and summer schools"], ["training", "Trainings and courses"],
  ["competition", "Competitions"], ["grant", "Grants"], ["award", "Awards"], ["job", "Jobs"],
  ["volunteer", "Volunteering"], ["other", "Other"],
];
const SWITCHES = [["funded", "Fully funded or paid"], ["noFee", "No application fee"], ["online", "Online"], ["soon", "Closes within 14 days"]] as const;
type Switch = (typeof SWITCHES)[number][0];
type Filters = { q: string; types: string[]; sort: "deadline" | "newest" } & Record<Switch, boolean>;
const NONE: Filters = { q: "", types: [], funded: false, noFee: false, online: false, soon: false, sort: "deadline" };
const PAGE = 25;

const INTRO: Record<ListKey, [string, string]> = {
  yes: ["You qualify", "Every requirement in these posts fits this profile."],
  check: ["Check yourself", "Nothing rules you out here, but something in the post is unclear or not read yet."],
  no: ["Not for you", "Each one shows the requirement that does not fit."],
  saved: ["Saved", "What you want to come back to."],
  applied: ["Applied", "What you have already sent."],
  dismissed: ["Hidden", "What you put away. Nothing is deleted."],
};
const EMPTY: Record<ListKey, [string, string]> = {
  yes: ["No match yet", "Posts land here once the AI has read them and everything fits."],
  check: ["Nothing left to check", "Every open post is sorted."],
  no: ["Nothing was ruled out", "Posts you cannot apply for would be listed here with the reason."],
  saved: ["Nothing saved yet", "Tap the bookmark on a post to keep it here."],
  applied: ["No applications yet", "Mark a post as applied and it moves here."],
  dismissed: ["Nothing hidden", "Posts you hide can be brought back from here."],
};

function stored(): Filters {
  try { return { ...NONE, ...JSON.parse(localStorage.getItem("feed-filters") ?? "{}"), q: "" }; } catch { return NONE; }
}
const shortName = (name: string) => (name.length > 24 ? `${name.slice(0, 23)}…` : name);

/** What was saved, applied or hidden since these posts were loaded. The page is remembered for a few minutes
 *  (staleTimes in next.config.ts), so it must still be right when somebody comes back to it. */
const changed = new WeakMap<Item[], Map<number, Status>>();
const statusesOf = (items: Item[]) => new Map([...items.map((i) => [i.o.id, i.status] as const), ...(changed.get(items) ?? [])]);

export default function Feed({ items, profile, greeting, dateLine, ai, sites, reports }: {
  items: Item[]; profile: { id: string; name: string }; greeting: string; dateLine: string; ai: AiState; sites: Record<string, string>; reports: Record<number, Report>;
}) {
  const { list, go, setCounts } = useShell();
  const [from, setFrom] = useState(list);
  const [dir, setDir] = useState(0);
  const [f, setF] = useState<Filters>(NONE);
  const [ready, setReady] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [statuses, setStatuses] = useState(() => statusesOf(items));
  const [openId, setOpenId] = useState<number | null>(null);
  const [filtering, setFiltering] = useState(false);
  const [leaving, setLeaving] = useState<number | null>(null);
  const shownItem = useRef<Item | null>(null); // stays while the drawer slides out
  const toast = useToast();

  useEffect(() => { setF(stored()); setReady(true); }, []);
  useEffect(() => { if (ready) try { localStorage.setItem("feed-filters", JSON.stringify(f)); } catch { /* private mode */ } }, [f, ready]);
  useEffect(() => setStatuses(statusesOf(items)), [items]);
  if (list !== from) {
    const at = (k: ListKey) => LISTS.findIndex((l) => l.key === k);
    setDir(Math.sign(at(list) - at(from)));
    setFrom(list);
    setLimit(PAGE);
  }
  const change = (patch: Partial<Filters>) => { setF((x) => ({ ...x, ...patch })); setLimit(PAGE); };

  const inList = (i: Item, key: ListKey) => {
    const s = statuses.get(i.o.id) ?? null;
    if (key === "saved" || key === "applied" || key === "dismissed") return s === key;
    return s !== "dismissed" && s !== "applied" && i.m.verdict === key;
  };
  const passes = ({ o, m }: Item) => {
    const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length) {
      const hay = `${o.title} ${o.summary ?? ""} ${o.host_country ? countryName(o.host_country) : ""}`.toLowerCase();
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return (!f.types.length || f.types.includes(o.type ?? "other")) && (!f.funded || o.funding === "full" || o.funding === "paid") &&
      (!f.noFee || !o.app_fee) && (!f.online || o.mode === "online") && (!f.soon || (m.daysLeft != null && m.daysLeft <= 14));
  };
  const { counts, all } = useMemo(() => {
    const counts = Object.fromEntries(LISTS.map((l) => [l.key, 0])) as Record<ListKey, number>;
    const all: Item[] = [];
    for (const i of items) {
      if (!passes(i)) continue;
      for (const l of LISTS) if (inList(i, l.key)) counts[l.key]++;
      if (inList(i, list)) all.push(i);
    }
    const newest = (a: Item, b: Item) => b.o.posted_at.localeCompare(a.o.posted_at);
    all.sort((a, b) => f.sort === "newest" ? newest(a, b) : (a.m.nextDeadline ?? "9999").localeCompare(b.m.nextDeadline ?? "9999") || newest(a, b));
    return { counts, all };
  }, [items, f, statuses, list]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => setCounts(counts), [counts, setCounts]);

  const typeCounts = useMemo(() => {
    const c = new Map<string, number>();
    for (const i of items) if (inList(i, list)) c.set(i.o.type ?? "other", (c.get(i.o.type ?? "other") ?? 0) + 1);
    return c;
  }, [items, statuses, list]); // eslint-disable-line react-hooks/exhaustive-deps

  const groups = useMemo(() => {
    if (f.sort === "newest") return [{ label: "Newest first", items: all }];
    const g = [
      { label: "Closing this week", items: [] as Item[] }, { label: "Closing this month", items: [] as Item[] },
      { label: "Later", items: [] as Item[] }, { label: "No fixed date", items: [] as Item[] },
    ];
    for (const i of all) g[i.m.daysLeft == null ? 3 : i.m.daysLeft <= 7 ? 0 : i.m.daysLeft <= 31 ? 1 : 2].items.push(i);
    return g.filter((x) => x.items.length);
  }, [all, f.sort]);

  const setTo = async (id: number, next: Status, undoable = true) => {
    const before = statuses.get(id) ?? null;
    const item = items.find((i) => i.o.id === id)!;
    const goes = next === "applied" || next === "dismissed" || (list !== "yes" && list !== "check" && list !== "no");
    if (goes && undoable) {
      setOpenId(null);
      setLeaving(id);
      await new Promise((r) => setTimeout(r, 240));
      setLeaving(null);
    }
    const mark = (status: Status) => {
      changed.set(items, new Map(changed.get(items)).set(id, status));
      setStatuses((m) => new Map(m).set(id, status));
    };
    mark(next);
    const error = await setStatus(profile.id, id, next).catch(() => "The app could not be reached. Check your connection.");
    if (error) {
      mark(before);
      toast({ text: `Not saved. ${error}`, bad: true });
    } else if (undoable) {
      const said = next === "saved" ? "Saved" : next === "applied" ? "Moved to Applied" : next === "dismissed" ? "Hidden" : before === "dismissed" ? "Back in your lists" : `Removed from ${before === "applied" ? "Applied" : "Saved"}`;
      toast({ text: said, undo: () => setTo(item.o.id, before, false) });
    }
  };

  const fits = items.filter((i) => inList(i, "yes"));
  const week = fits.filter((i) => i.m.daysLeft != null && i.m.daysLeft <= 7).length;
  const chosen = [...f.types.map((t) => ({ key: t, label: TYPES.find(([k]) => k === t)?.[1] ?? t, off: () => change({ types: f.types.filter((x) => x !== t) }) })),
    ...SWITCHES.filter(([k]) => f[k]).map(([k, label]) => ({ key: k, label, off: () => change({ [k]: false }) }))];
  const clear = () => change({ ...NONE, sort: f.sort });
  const current = items.find((i) => i.o.id === openId) ?? null;
  if (current) shownItem.current = current;
  let left = limit;

  return (
    <>
      <div className="sticky top-0 z-10 border-b border-line bg-bg py-1.5 lg:hidden">
        <TabScroller active={list}><Tabs label="Lists" items={LISTS.map((l) => ({ ...l, count: counts[l.key] }))} active={list} onPick={(k) => go(k as ListKey)} /></TabScroller>
      </div>
      <main className="page-in mx-auto max-w-3xl px-4 pt-4 pb-24 sm:px-6 lg:pt-8">
        <div key={`head-${list}`} className="view-enter" style={{ "--dx": `${dir * 16}px` } as React.CSSProperties}>
          {list === "yes" ? (
            <section className="relative overflow-hidden rounded-lg bg-panel px-4 py-6 sm:px-7 sm:py-8">
              <div className="relative z-[1] max-w-md pr-28 sm:pr-24">
                <p className="text-ink-2">{dateLine}</p>
                <h1 className="mt-1 text-[1.5rem] leading-tight font-bold tracking-[-0.015em] text-balance [overflow-wrap:anywhere] sm:text-[1.875rem]">{greeting}, {shortName(profile.name)}</h1>
                <p className="mt-2 text-pretty">
                  {fits.length ? <><strong className="font-semibold">{fits.length}</strong> {fits.length === 1 ? "opportunity fits" : "opportunities fit"} you{week ? <>, <strong className="font-semibold">{week}</strong> {week === 1 ? "closes" : "close"} this week</> : ""}.</>
                    : "Your matches appear here as soon as posts are read."}
                </p>
              </div>
              <Art name="hello" className="absolute right-1 bottom-0 w-32 sm:right-5 sm:w-52" />
            </section>
          ) : (
            <><h1 className="text-[1.5rem] leading-tight font-bold tracking-[-0.015em] sm:text-[1.875rem]">{INTRO[list][0]}</h1><p className="mt-1.5 text-ink-2">{INTRO[list][1]}</p></>
          )}
        </div>

        <div className="mt-4 empty:hidden">{(list === "yes" || list === "check") && <AiReader initial={ai} />}</div>

        <div className="mt-5 flex items-center gap-1">
          <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-md bg-panel px-3 text-ink-2 focus-within:outline-2 focus-within:outline-accent sm:min-h-10">
            <Icon name="search" size={18} />
            <input type="search" value={f.q} onChange={(e) => change({ q: e.target.value })} placeholder="Search" aria-label="Search posts" enterKeyHint="search" className="w-full min-w-0 bg-transparent text-ink outline-none" />
            {f.q && <button type="button" aria-label="Clear search" onClick={() => change({ q: "" })} className="-mr-1 p-1"><Icon name="x" size={16} /></button>}
          </label>
          <button type="button" className="btn btn-ghost" onClick={() => setFiltering(true)}>
            <Icon name="filter" size={18} /><span className="max-[380px]:sr-only">Filter</span>
            {chosen.length > 0 && <span className="tag bg-accent-soft text-accent-strong tabular-nums">{chosen.length}</span>}
          </button>
          <Select quiet className="max-sm:hidden" title="Sort by" value={f.sort} onChange={(v) => change({ sort: v as Filters["sort"] })} options={[{ value: "deadline", label: "Deadline first" }, { value: "newest", label: "Newest first" }]} />
        </div>
        {chosen.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {chosen.map((c) => (
              <button key={c.key} type="button" onClick={c.off} aria-label={`Remove filter ${c.label}`} className="flex min-h-9 items-center gap-1.5 rounded-md bg-accent-soft pr-2 pl-2.5 text-accent-strong transition-transform duration-150 active:scale-[0.97]">{c.label}<Icon name="x" size={14} /></button>
            ))}
            <button type="button" onClick={clear} className="min-h-9 px-2 text-ink-2 underline underline-offset-4">Clear all</button>
          </div>
        )}

        <div key={`list-${list}`} className="view-enter mt-2" style={{ "--dx": `${dir * 16}px` } as React.CSSProperties}>
          {groups.map((g) => {
            const rows = g.items.slice(0, Math.max(0, left));
            left -= rows.length;
            return rows.length > 0 && (
              <section key={g.label} aria-label={g.label} className="mt-6">
                <h2 className="mb-1 flex items-baseline gap-2 font-semibold">{g.label}<span className="text-[0.875rem] font-normal text-ink-2 tabular-nums">{g.items.length}</span></h2>
                <ul className="border-t border-line">
                  {rows.map((i) => <Row key={i.o.id} item={i} marked={list === "saved"} saved={statuses.get(i.o.id) === "saved"} leaving={leaving === i.o.id}
                    onOpen={() => setOpenId(i.o.id)} onSave={() => setTo(i.o.id, statuses.get(i.o.id) === "saved" ? null : "saved")} />)}
                </ul>
              </section>
            );
          })}
          {all.length > limit && <button type="button" className="btn btn-quiet mt-5 w-full" onClick={() => setLimit(limit + PAGE)}>Show {Math.min(PAGE, all.length - limit)} more of {all.length - limit}</button>}
          {!all.length && (
            <div className="mx-auto mt-10 flex max-w-sm flex-col items-center text-center">
              <Art name="empty" className="w-56" />
              <p className="mt-4 text-[1.125rem] font-semibold">{f.q || chosen.length ? "Nothing matches" : EMPTY[list][0]}</p>
              <p className="mt-1 text-pretty text-ink-2">{f.q || chosen.length ? "Try fewer filters or another word." : EMPTY[list][1]}</p>
              {f.q || chosen.length ? <button className="btn btn-quiet mt-4" onClick={clear}>Clear filters</button>
                : list === "yes" && counts.check > 0 && <button className="btn btn-quiet mt-4" onClick={() => go("check")}>See the {counts.check} to check</button>}
            </div>
          )}
        </div>
      </main>

      <Drawer open={openId !== null} onClose={() => setOpenId(null)} title={shownItem.current?.o.title ?? ""} hideTitle
        footer={shownItem.current && <Detail.Actions item={shownItem.current} status={statuses.get(shownItem.current.o.id) ?? null} onStatus={setTo} />}>
        {shownItem.current && <Detail item={shownItem.current} sites={sites} wrong={<Wrong key={shownItem.current.o.id} item={shownItem.current} profileId={profile.id} report={reports[shownItem.current.o.id]} />} />}
      </Drawer>
      <Drawer open={filtering} onClose={() => setFiltering(false)} title="Filter"
        footer={<div className="flex gap-2"><button className="btn btn-quiet" onClick={clear} disabled={!chosen.length && !f.q}>Clear</button>
          <button className="btn btn-main flex-1" onClick={() => setFiltering(false)}>Show {all.length} {all.length === 1 ? "post" : "posts"}</button></div>}>
        <fieldset className="sm:hidden"><legend className="mb-2 font-semibold">Sort by</legend>
          <Tabs stretch label="Sort by" active={f.sort} onPick={(v) => change({ sort: v as Filters["sort"] })} items={[{ key: "deadline", label: "Deadline" }, { key: "newest", label: "Newest" }]} /></fieldset>
        <fieldset className="max-sm:mt-6"><legend className="mb-1 font-semibold">Only show</legend>
          {SWITCHES.map(([k, label]) => <label key={k} className="flex min-h-11 cursor-pointer items-center gap-3"><input type="checkbox" checked={f[k]} onChange={(e) => change({ [k]: e.target.checked })} />{label}</label>)}</fieldset>
        <fieldset className="mt-5"><legend className="mb-1 font-semibold">Type</legend>
          {TYPES.map(([k, label]) => <label key={k} className={`flex min-h-11 cursor-pointer items-center gap-3 ${typeCounts.get(k) ? "" : "text-ink-2"}`}>
            <input type="checkbox" checked={f.types.includes(k)} onChange={(e) => change({ types: e.target.checked ? [...f.types, k] : f.types.filter((x) => x !== k) })} />
            <span className="flex-1">{label}</span><span className="text-[0.875rem] text-ink-2 tabular-nums">{typeCounts.get(k) ?? 0}</span></label>)}</fieldset>
      </Drawer>
    </>
  );
}

function Row({ item: { o, m }, marked, saved, leaving, onOpen, onSave }: { item: Item; marked: boolean; saved: boolean; leaving: boolean; onOpen: () => void; onSave: () => void }) {
  const soon = m.daysLeft != null && m.daysLeft <= 7;
  const date = m.nextDeadline ? new Date(`${m.nextDeadline}T00:00:00Z`) : null;
  const unread = o.ai_status !== "done";
  // One reason is enough here; the rest is in the detail.
  const why = m.fails[0] ?? (unread ? null : m.unknowns[0]);
  const where = o.mode === "online" ? "Online" : o.host_country ? countryName(o.host_country) : null;
  return (
    <li className="fold" data-closed={leaving ? "" : undefined}>
      <div>
        <div className="hoverable relative -mx-2 flex items-start gap-3 rounded-md border-b border-line px-2 py-3.5 transition-colors duration-150">
          <div className={`flex w-12 shrink-0 flex-col items-center rounded-md py-1 leading-tight ${soon ? "bg-red-bg text-red" : "bg-panel"}`}>
            {date ? <><span className="text-[1.125rem] font-semibold tabular-nums">{date.getUTCDate()}</span><span className="text-[0.875rem]">{date.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }).slice(0, 3)}</span></>
              : <span className="py-2 text-ink-2"><Icon name="clock" /></span>}
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="leading-snug font-medium text-pretty [overflow-wrap:anywhere]">
              <button type="button" onClick={onOpen} className="line-clamp-3 text-left select-text after:absolute after:inset-0 after:rounded-md focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-accent">{o.title}</button>
            </h3>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {soon && <span className="tag bg-red-bg font-medium text-red">{m.daysLeft === 0 ? "Closes today" : m.daysLeft === 1 ? "Closes tomorrow" : `${m.daysLeft} days left`}</span>}
              {o.funding && o.funding !== "none" && <span className={`tag ${o.funding === "partial" ? "bg-panel" : "bg-green-bg text-green"}`}>{FUNDING[o.funding]}</span>}
              {o.type && <span className="tag bg-panel">{typeName(o.type)}</span>}
              {where && <span className="tag bg-panel">{where}</span>}
              {unread && marked && <span className="tag bg-amber-bg text-amber">Not read yet</span>}
            </div>
            {why && <p className="mt-1.5 flex gap-1.5 text-ink-2"><Icon name={m.fails.length ? "x" : "ask"} size={16} className={`mt-1 ${m.fails.length ? "text-red" : "text-amber"}`} />{why}</p>}
          </div>
          <button type="button" onClick={onSave} aria-pressed={saved} aria-label={saved ? "Remove from Saved" : "Save"}
            className={`relative z-[1] -mr-1 flex size-11 shrink-0 items-center justify-center rounded-md transition-[color,transform] duration-150 active:scale-90 ${saved ? "text-accent" : "text-hint"}`}><Icon name="bookmark" fill={saved} /></button>
        </div>
      </div>
    </li>
  );
}
