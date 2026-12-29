"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { addSite, removeSite } from "@/app/actions";
import type { Site, SiteProblem, SiteRow } from "@/lib/sites";
import Shell, { Avatar } from "./Shell";
import { Icon } from "./ui/Icon";
import { SiteScene, type Mood } from "./ui/SiteScene";
import { useToast } from "./ui/Toast";

type P = { id: string; name: string };
type Stage = { id: number; link: string; site?: Site; posts?: number; later?: boolean };
const MOOD: Record<string, Mood> = { not_opportunities: "stones", login: "locked", asleep: "asleep", duplicate: "gold" };
const short = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

export default function Sites({ sites, online, email, profiles, profile }: { sites: SiteRow[]; online: boolean; email: string; profiles: P[]; profile: P | null }) {
  const router = useRouter();
  const toast = useToast();
  const [link, setLink] = useState("");
  const [name, setName] = useState(profile?.name ?? "");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A check goes on without this page; coming back shows it again.
  const [stage, setStage] = useState<Stage | null>(() => {
    const open = sites.findLast((s) => s.mine && s.status === "checking");
    return open ? { id: open.id, link: short(open.url), later: online } : null;
  });
  const box = useRef<HTMLElement>(null);
  const waiting = !!stage && !stage.later && (!stage.site || stage.site.status === "checking" || !!stage.site.step);
  const listed = sites.filter((s) => s.status === "active");
  const refused = sites.filter((s) => s.mine && s.status === "refused" && s.id !== stage?.id);

  useEffect(() => {
    if (!waiting || !stage) return;
    let on = true, misses = 0;
    const id = stage.id;
    const tick = async () => {
      try {
        const r = await fetch(`/api/sites?id=${id}`, { cache: "no-store" });
        const next = await r.json();
        if (!r.ok) throw new Error(next.error);
        if (!on) return;
        misses = 0;
        setStage((s) => (s?.id === id ? { ...s, ...next } : s));
        if (next.site.status !== "checking" && !next.site.step) router.refresh();
      } catch {
        if (on && ++misses === 5) { setStage(null); setError("The connection was lost. The check goes on; reload the page to see the result."); }
      }
    };
    const timer = setInterval(tick, 1200);
    tick();
    return () => { on = false; clearInterval(timer); };
  }, [waiting, stage?.id, router]); // eslint-disable-line react-hooks/exhaustive-deps

  // On a phone the answer appears below the form: bring it into view once it has unfolded.
  useEffect(() => {
    if (!stage?.id) return;
    const t = setTimeout(() => box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 300);
    return () => clearTimeout(t);
  }, [stage?.id, stage?.site?.status]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null); setSending(true);
    const res = await addSite(link, name).catch(() => ({ error: "The connection was lost. Try again.", id: undefined, later: false }));
    setSending(false);
    if (res.error || !res.id) return setError(res.error ?? "The link was not saved. Try again.");
    setStage({ id: res.id, link: short(link.trim()), later: res.later });
    setLink("");
  };
  const done = async (id: number) => { setStage(null); await removeSite(id); router.refresh(); };

  return (
    <Shell profile={profile} profiles={profiles} email={email} active="sites">
      <main className="page-in mx-auto max-w-3xl px-4 pt-4 pb-24 sm:px-6 lg:pt-8">
        <section className="rounded-lg bg-panel px-4 py-6 sm:px-7 sm:py-8">
          <h1 className="text-[1.5rem] leading-tight font-bold tracking-[-0.015em] sm:text-[1.875rem]">Sites</h1>
          <p className="mt-2 max-w-[60ch] text-pretty">Your opportunities come from these sites. Know another good one? Add it, and everybody here gets its posts.</p>
          <form onSubmit={submit} className="mt-5 grid gap-x-3 gap-y-4 sm:grid-cols-[minmax(0,1fr)_11rem]">
            <label className="block font-medium">Link of the site
              <input value={link} onChange={(e) => setLink(e.target.value)} required maxLength={500} inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="example.org" className="field mt-1.5 font-normal" /></label>
            <label className="block font-medium">Added by
              <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={40} className="field mt-1.5 font-normal" /></label>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 sm:col-span-2">
              <button disabled={sending || waiting} className="btn btn-main max-sm:w-full"><Icon name="search" size={18} />{sending ? "One moment…" : waiting ? "Checking…" : "Check and add"}</button>
              <p className="text-ink-2">Everybody can see this name next to the site.</p>
            </div>
          </form>
          {error && <p role="alert" className="mt-4 flex gap-2 rounded-md bg-red-bg px-3 py-2.5"><Icon name="alert" size={18} className="mt-[3px] text-red" />{error}</p>}
        </section>

        <div className="fold" data-closed={stage ? undefined : ""}><div>
          {stage && <Result ref={box} key={stage.id} stage={stage} onClose={() => (stage.site?.status === "refused" ? done(stage.id) : setStage(null))} />}
        </div></div>

        {refused.length > 0 && <>
          <h2 className="mt-9 text-[1.125rem] font-semibold">Your links we could not take</h2>
          <ul className="mt-2 border-t border-line">
            {refused.map((s) => (
              <li key={s.id} className="flex items-start gap-3 border-b border-line py-3">
                <div className="min-w-0 flex-1"><p className="font-medium [overflow-wrap:anywhere]">{short(s.url)}</p><p className="text-pretty text-ink-2">{s.problem?.title}. {s.problem?.fix}</p></div>
                <button type="button" className="btn btn-icon" aria-label={`Clear ${short(s.url)}`} onClick={() => done(s.id)}><Icon name="x" size={18} /></button>
              </li>))}
          </ul>
        </>}

        <h2 className="mt-9 text-[1.125rem] font-semibold">{listed.length} sites in use</h2>
        <ul className="mt-2 border-t border-line">
          {listed.map((s) => <Row key={s.id} s={s} onRemove={async () => {
            const problem = await removeSite(s.id);
            toast(problem ? { text: problem, bad: true } : { text: `${s.name} was removed. Its open posts stay until they close.` });
            router.refresh();
          }} />)}
        </ul>
      </main>
    </Shell>
  );
}

function Row({ s, onRemove }: { s: SiteRow; onRemove: () => void }) {
  const [sure, setSure] = useState(false);
  return (
    <li className="border-b border-line py-3.5">
      <div className="flex items-center gap-3">
        <Avatar name={s.name ?? "?"} size={40} />
        <div className="min-w-0 flex-1">
          <a href={/^https?:/.test(s.url) ? s.url : `https://${s.host}`} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1.5 font-semibold underline-offset-4 hover:underline"><span className="truncate">{s.name}</span><Icon name="open" size={14} className="text-ink-2" /></a>
          <p className="text-ink-2 [overflow-wrap:anywhere]">{s.is_default ? "Here from the start" : <><span className="font-medium text-accent-strong">{s.added_by_name}</span> added this{s.mine ? " (you)" : ""}</>} · {s.posts} {s.posts === 1 ? "post" : "posts"}</p>
          {s.last_error && <p className="text-amber">Not answering at the last update. We keep trying.</p>}
        </div>
        {s.mine && !sure && <button type="button" className="btn btn-icon" aria-label={`Remove ${s.name}`} onClick={() => setSure(true)}><Icon name="trash" size={18} /></button>}
      </div>
      {s.mine && <div className="fold" data-closed={sure ? undefined : ""} inert={!sure}><div>
        <div className="mt-2 flex flex-wrap items-center gap-2 pl-[3.25rem]"><p className="mr-auto">Remove it for everybody?</p>
          <button type="button" className="btn btn-quiet" onClick={() => setSure(false)}>Keep</button><button type="button" className="btn bg-red-bg text-red" onClick={onRemove}>Remove</button></div>
      </div></div>}
    </li>
  );
}

function Result({ stage: { link, site, posts, later }, onClose, ref }: { stage: Stage; onClose: () => void; ref: React.Ref<HTMLElement> }) {
  let mood: Mood = "checking", title = `Looking for gold on ${link}`, text = `${site?.step ?? "Starting"}…`;
  const problem: SiteProblem | null = site?.status === "refused" ? site.problem : null;
  if (later) { title = `${link} is on the list`; text = "It is checked at the next update, within 6 hours. You find the answer here."; }
  else if (problem) { mood = MOOD[problem.code] ?? "lost"; title = problem.title; text = problem.fix; }
  else if (site?.status === "active") {
    mood = "gold"; title = `${site.name} is in!`;
    text = site.step ? "Collecting its posts. This can take a minute, and you can leave this page." : posts ? `${posts} ${posts === 1 ? "post" : "posts"} collected. The AI now reads who can apply, and those still open reach your lists.` : "Nothing new there today. New posts arrive with every update.";
  }
  const over = later || problem || (site?.status === "active" && !site.step);
  return (
    <section ref={ref} aria-label="Result of the check" className="relative mt-4 scroll-my-4 flex flex-col items-center gap-x-6 gap-y-1 rounded-lg border border-line px-4 pt-3 pb-5 sm:flex-row sm:px-7 sm:py-5">
      <SiteScene key={mood} mood={mood} className="w-56 shrink-0 sm:w-60" />
      <div key={title} aria-live="polite" className="view-enter min-w-0 max-sm:text-center" style={{ "--dy": "8px" } as React.CSSProperties}>
        <p className="text-[1.125rem] leading-snug font-semibold text-balance [overflow-wrap:anywhere]">{title}</p>
        <p className="mt-1 text-pretty text-ink-2">{text}</p>
        {over && <div className="mt-3 flex flex-wrap gap-2 max-sm:justify-center">
          {site?.status === "active" && <Link href="/" className="btn btn-main">See my list</Link>}
          <button type="button" className="btn btn-quiet" onClick={onClose}>{problem ? "Try another link" : "Close"}</button></div>}
      </div>
    </section>
  );
}
