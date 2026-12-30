"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useOptimistic, useRef, useState, useTransition, type ClipboardEvent, type FormEvent, type ReactNode } from "react";
import { createTicket, deleteTicket, replyTicket, seenTicket, setTicketStatus, voteTicket } from "@/app/actions";
import { closed, MAX_SHOTS, REASONS, shrink, STATUSES, statusLabel, type Kind, type Status, type TicketRow } from "@/lib/feedback";
import { countryName, DEGREE_LABELS, FIELD_LABELS, LANG_LABELS, LEVEL_LABELS } from "@/lib/match";
import { useShell } from "./Shell";
import { Drawer } from "./ui/Drawer";
import { Art, Icon, type IconName } from "./ui/Icon";
import { Select } from "./ui/Select";
import { Tabs } from "./ui/Tabs";
import { useToast } from "./ui/Toast";

type View = "mine" | "ideas";
type Writable = Exclude<Kind, "match">; // reports on a post are written there (Wrong.tsx)
const KINDS: Record<Writable, { icon: IconName; name: string; button: string; title: string; hint: string; body: string; example: string }> = {
  bug: { icon: "bug", name: "Problem", button: "Report a problem", title: "What went wrong?", hint: "The Save button does nothing", body: "What did you do, and what happened?", example: "I opened a post, pressed Save, and it was not in my Saved list." },
  idea: { icon: "bulb", name: "Idea", button: "Share an idea", title: "Your idea in a few words", hint: "A reminder before a deadline", body: "How would it help you?", example: "I saved three posts last month and missed all their deadlines." },
  question: { icon: "ask", name: "Question", button: "Ask a question", title: "Your question", hint: "Can I add my sister's profile?", body: "Anything that helps us answer", example: "" },
};
export const look = (kind: Kind): { icon: IconName; name: string } => (kind === "match" ? { icon: "flag", name: "Report on a post" } : KINDS[kind]);
const TONE: Record<Status, string> = { open: "bg-panel text-ink-2", planned: "bg-amber-bg text-amber", doing: "bg-amber-bg text-amber", done: "bg-green-bg text-green", declined: "bg-panel text-ink-2" };
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(new Date(iso).getFullYear() !== new Date().getFullYear() && { year: "numeric" }) });
export const isNew = (t: TicketRow, admin: boolean) => (t.mine ? t.unread_author : admin && t.unread_team);

export default function Feedback({ tickets, me }: { tickets: TicketRow[]; me: string }) {
  const mine = tickets.filter((t) => t.mine);
  const [view, setView] = useState<View>(mine.length ? "mine" : "ideas");
  const [dir, setDir] = useState(0);
  const [find, setFind] = useState("");
  const [writing, setWriting] = useState(false);
  const [draft, setDraft] = useState<{ kind: Writable; n: number }>({ kind: "bug", n: 0 }); // n: a fresh form after each sent ticket
  const [open, setOpen] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const shown = tickets.find((t) => t.id === openId);
  const router = useRouter();
  const { unread, setUnread } = useShell();
  const fresh = tickets.filter((t) => isNew(t, false)).length;
  const first = useRef(true), asked = useRef(false);
  useEffect(() => { if (!first.current) setUnread(fresh); first.current = false; }, [fresh, setUnread]);
  // This page may be the remembered one: when the menu knows of other news, load it again, once.
  useEffect(() => { if (unread !== null && unread !== fresh && !asked.current) { asked.current = true; router.refresh(); } }, [unread]); // eslint-disable-line react-hooks/exhaustive-deps
  const views: View[] = ["ideas", "mine"];

  const all = view === "mine" ? mine : tickets.filter((t) => t.kind === "idea");
  const list = all.filter((t) => `${t.title} ${t.body} ${t.author_name} ${t.reason ? REASONS[t.reason] : ""}`.toLowerCase().includes(find.trim().toLowerCase()));
  if (view === "ideas") list.sort((a, b) => b.votes - a.votes || b.id - a.id);
  else list.sort((a, b) => Number(isNew(b, false)) - Number(isNew(a, false)));
  const groups = [{ label: "", items: list.filter((t) => !closed(t)) }, { label: "Finished", items: list.filter(closed) }];

  const write = (kind: Writable) => { setDraft((d) => ({ ...d, kind })); setWriting(true); };
  const show = (t: TicketRow) => { setOpenId(t.id); setOpen(true); if (isNew(t, false)) seenTicket(t.id); };
  const go = (to: View) => { setDir(Math.sign(views.indexOf(to) - views.indexOf(view))); setView(to); setFind(""); };

  return (
    <>
      <main className="page-in mx-auto max-w-3xl px-4 pt-4 pb-24 sm:px-6 lg:pt-8">
        <section className="relative overflow-hidden rounded-lg bg-panel px-4 py-6 sm:px-7 sm:py-8">
          <div className="max-w-sm pr-28 sm:pr-0"><h1 className="text-[1.5rem] leading-tight font-bold tracking-[-0.015em] sm:text-[1.875rem]">Feedback</h1>
            <p className="mt-2 text-pretty">Something broken? Something missing? Tell us, and follow what happens with it here.</p></div>
          <Art name="ideas" className="absolute right-1 bottom-0 w-32 sm:right-5 sm:w-52" />
        </section>

        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          {(Object.keys(KINDS) as Writable[]).map((k) => (
            <button key={k} type="button" onClick={() => write(k)} className="hoverable flex min-h-14 items-center gap-3 rounded-lg border border-line px-4 text-left font-medium transition-transform duration-150 active:scale-[0.98]">
              <Icon name={KINDS[k].icon} className="text-accent" />{KINDS[k].button}</button>))}
        </div>

        <div className="mt-8"><Tabs stretch label="Tickets" active={view} onPick={(k) => go(k as View)}
          items={views.map((v) => ({ key: v, label: { ideas: "Ideas", mine: "Yours" }[v], count: (v === "mine" ? mine : tickets.filter((t) => t.kind === "idea")).filter((t) => !closed(t)).length }))} /></div>

        <div key={view} className="view-enter" style={{ "--dx": `${dir * 16}px` } as React.CSSProperties}>
          {all.length > 6 && <label className="relative mt-4 block"><span className="sr-only">Search tickets</span><Icon name="search" size={18} className="absolute top-1/2 left-3 -translate-y-1/2 text-ink-2" />
            <input value={find} onChange={(e) => setFind(e.target.value)} type="search" placeholder="Search" className="field pl-10" /></label>}
          {!list.length ? (
            <div className="px-4 py-12 text-center"><p className="text-[1.125rem] font-semibold">{find ? "Nothing matches" : { ideas: "No ideas yet", mine: "You sent nothing yet" }[view]}</p>
              <p className="mx-auto mt-1 max-w-sm text-pretty text-ink-2">{find ? "Try another word." : { ideas: "Be the first. Everybody here can vote for it.", mine: "Your problems, ideas and questions show up here, with our answers." }[view]}</p></div>
          ) : groups.map((g) => g.items.length > 0 && (
            <section key={g.label || "open"}>
              {g.label && <h2 className="mt-8 text-[1.125rem] font-semibold">{g.label}</h2>}
              <ul className={g.label ? "mt-2 border-t border-line" : "mt-3"}>{g.items.map((t) => <Row key={t.id} t={t} admin={false} onOpen={() => show(t)} />)}</ul>
            </section>))}
        </div>
      </main>

      <Drawer open={writing} onClose={() => setWriting(false)} title="Write to us">
        <Form key={draft.n} kind={draft.kind} setKind={(kind) => setDraft((d) => ({ ...d, kind }))} name={me}
          onSent={(kind) => { setWriting(false); setDraft((d) => ({ ...d, n: d.n + 1 })); go(kind === "idea" ? "ideas" : "mine"); }} />
      </Drawer>
      <Drawer open={open && !!shown} onClose={() => setOpen(false)} title={shown ? look(shown.kind).name : "Ticket"}
        footer={shown?.mine ? <Answer key={shown.id} t={shown} /> : undefined}>
        {shown && <Detail key={shown.id} t={shown} admin={false} onGone={() => setOpen(false)} />}
      </Drawer>
    </>
  );
}

export function Row({ t, admin, onOpen, also = 0 }: { t: TicketRow; admin: boolean; onOpen: () => void; also?: number }) {
  const fresh = isNew(t, admin);
  return (
    <li className="hoverable relative -mx-2 flex items-center gap-3 rounded-md border-b border-line px-2 py-3.5">
      {t.kind === "idea" ? <Vote t={t} /> : <span className="flex w-12 shrink-0 justify-center text-ink-2"><Icon name={look(t.kind).icon} /></span>}
      <div className="min-w-0 flex-1">
        <button type="button" onClick={onOpen} className={`line-clamp-2 text-left [overflow-wrap:anywhere] after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:rounded-md focus-visible:after:outline-2 focus-visible:after:outline-accent ${fresh ? "font-bold" : "font-semibold"}`}>{t.title}</button>
        {t.reason && <p className="mt-0.5">{REASONS[t.reason]}</p>}
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-ink-2">
          {(t.status !== "open" || t.mine) && <span className={`tag ${TONE[t.status]}`}>{statusLabel(t.kind, t.status)}</span>}
          <span className="min-w-0 truncate">{t.mine ? "You" : t.author_name}, {day(t.created_at)}</span>
          {also > 0 && <span className="tag bg-amber-bg text-amber">{also + 1} reports on this post</span>}
          {t.replies.length > 0 && <span className="inline-flex items-center gap-1"><Icon name="chat" size={16} />{t.replies.length}<span className="sr-only"> {t.replies.length === 1 ? "answer" : "answers"}</span></span>}
        </p>
      </div>
      {fresh ? <span className="tag bg-accent-soft font-semibold text-accent-strong">New</span> : <Icon name="right" size={18} className="text-ink-2" />}
    </li>
  );
}

function Vote({ t }: { t: TicketRow }) {
  const toast = useToast();
  const [, start] = useTransition();
  const [now, setNow] = useOptimistic({ on: t.voted, n: t.votes });
  return (
    <button type="button" aria-pressed={now.on} aria-label={`Vote for ${t.title}, ${now.n} ${now.n === 1 ? "vote" : "votes"}`}
      onClick={() => start(async () => { setNow({ on: !now.on, n: now.n + (now.on ? -1 : 1) }); const problem = await voteTicket(t.id, !now.on); if (problem) toast({ text: problem, bad: true }); })}
      className={`relative z-10 flex min-h-13 w-12 shrink-0 flex-col items-center justify-center rounded-md border transition-[transform,background-color,border-color] duration-150 active:scale-95 ${now.on ? "border-accent bg-accent-soft text-accent-strong" : "border-line-strong bg-bg text-ink-2"}`}>
      <Icon name="up" size={16} /><span className="leading-tight font-semibold tabular-nums">{now.n}</span>
    </button>
  );
}

function Form({ kind, setKind, name: first, onSent }: { kind: Writable; setKind: (k: Writable) => void; name: string; onSent: (kind: Writable) => void }) {
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [name, setName] = useState(first);
  const [shots, setShots] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);     // shrinking pictures
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const k = KINDS[kind];

  const add = async (files: Iterable<File>) => {
    const pictures = [...files].filter((f) => f.type.startsWith("image/") || /\.(png|jpe?g|webp|heic)$/i.test(f.name));
    if (!pictures.length) return setError("Only pictures can be added, such as a PNG or JPG screenshot.");
    setError(pictures.length > MAX_SHOTS - shots.length ? `Up to ${MAX_SHOTS} screenshots fit. The others were left out.` : null);
    setBusy(true);
    try {
      for (const f of pictures.slice(0, MAX_SHOTS - shots.length)) { const small = await shrink(f); setShots((s) => (s.includes(small) ? s : [...s, small].slice(0, MAX_SHOTS))); }
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  const paste = (e: ClipboardEvent) => { if (e.clipboardData.files.length) { e.preventDefault(); add(e.clipboardData.files); } };
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setError(null); setSending(true);
    const device = `${navigator.userAgent.slice(0, 240)}, ${innerWidth}×${innerHeight}`;
    const res = await createTicket({ kind, title, body, name, page: sessionStorage.getItem("last-page") ?? "", device, shots })
      .catch(() => ({ error: "The connection was lost. Your text is still here; try again." }));
    setSending(false);
    if (res.error) return setError(res.error);
    toast({ text: kind === "idea" ? "Your idea is on the list. Others can vote for it now." : "Sent. The answer will show up here." });
    onSent(kind);
  };

  return (
    <form onSubmit={send} onPaste={paste} className="space-y-5 pt-1">
      <Tabs stretch label="What is it about?" active={kind} onPick={(v) => setKind(v as Writable)} items={(Object.keys(KINDS) as Writable[]).map((key) => ({ key, label: KINDS[key].name }))} />
      <label className="block font-medium">{k.title}
        <input value={title} onChange={(e) => setTitle(e.target.value)} required minLength={3} maxLength={120} placeholder={k.hint} className="field mt-1.5 font-normal" /></label>
      <label className="block font-medium">{k.body}
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={5} maxLength={4000} placeholder={k.example} className="field mt-1.5 block resize-y py-2.5 font-normal" /></label>

      <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}>
        <p id="shots" className="font-medium">Screenshots <span className="font-normal text-ink-2">(up to {MAX_SHOTS})</span></p>
        <input ref={picker} type="file" accept="image/*" multiple hidden onChange={(e) => { if (e.target.files?.length) add([...e.target.files]); e.target.value = ""; }} />
        <div className="mt-1.5 grid grid-cols-3 gap-2">
          {shots.map((s, i) => (
            <div key={s.length + s.slice(-40)} className="view-enter relative aspect-[4/5] overflow-hidden rounded-md border border-line bg-panel" style={{ "--dy": "8px" } as React.CSSProperties}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`data:image/jpeg;base64,${s}`} alt={`Screenshot ${i + 1}`} className="size-full object-cover object-top" />
              <button type="button" aria-label={`Remove screenshot ${i + 1}`} onClick={() => setShots(shots.filter((x) => x !== s))} className="absolute top-0 right-0 flex size-11 items-start justify-end p-1.5"><span className="flex size-7 items-center justify-center rounded-full bg-ink text-bg"><Icon name="x" size={16} /></span></button>
            </div>))}
          {shots.length < MAX_SHOTS && (
            <button type="button" disabled={busy} onClick={() => picker.current?.click()} aria-describedby="shots"
              className={`hoverable flex flex-col items-center justify-center gap-1 rounded-md border border-dashed px-2 py-4 text-ink-2 transition-colors duration-150 ${shots.length ? "aspect-[4/5]" : "col-span-3"} ${over ? "border-accent bg-accent-soft" : "border-line-strong"}`}>
              <Icon name="image" /><span className="font-medium text-ink">{busy ? "One moment…" : shots.length ? "Add more" : "Add a screenshot"}</span>
              {!shots.length && <span className="hidden sm:inline">or drop it here, or paste it with Ctrl+V</span>}
            </button>)}
        </div>
        <p className="mt-2 text-pretty text-ink-2">Check that no password or private message is on it.</p>
      </div>

      <label className="block font-medium">Your name
        <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={40} className="field mt-1.5 font-normal" /></label>
      <p className="text-pretty text-ink-2">{kind === "idea" ? "Everybody here can see your idea, your name and the screenshots."
        : kind === "bug" ? "Only you and the team can see this. We also send which page you were on and your browser, to find the problem." : "Only you and the team can see this."}</p>
      {error && <p role="alert" className="flex gap-2 rounded-md bg-red-bg px-3 py-2.5"><Icon name="alert" size={18} className="mt-[3px] text-red" />{error}</p>}
      <div className="sticky -bottom-6 -mx-5 -mb-6 border-t border-line bg-bg px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:-mx-6 sm:px-6"><button disabled={sending || busy} className="btn btn-main min-h-12 w-full sm:min-h-12">{sending ? "Sending…" : "Send"}</button></div>
    </form>
  );
}

export function Detail({ t, admin, onGone, children }: { t: TicketRow; admin: boolean; onGone: () => void; children?: ReactNode }) {
  const toast = useToast();
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const statuses = useMemo(() => STATUSES.map((value) => ({ value, label: statusLabel(t.kind, value) })), [t.kind]);
  const end = useRef<HTMLDivElement>(null);
  const count = useRef(t.replies.length);
  useEffect(() => { if (t.replies.length > count.current) end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); count.current = t.replies.length; }, [t.replies.length]);
  return (
    <div className="[overflow-wrap:anywhere]">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1"><h3 className="text-[1.375rem] leading-snug font-bold tracking-[-0.01em]">{t.title}</h3>
          <p className="mt-1.5 flex flex-wrap items-center gap-2 text-ink-2">{!admin && <span className={`tag ${TONE[t.status]}`}>{statusLabel(t.kind, t.status)}</span>}{t.mine ? "You" : t.author_name}, {day(t.created_at)}</p></div>
        {t.kind === "idea" && <Vote t={t} />}
      </div>
      {admin && <Select className="mt-4" title="Status" value={t.status} options={statuses} onChange={async (v) => { const problem = await setTicketStatus(t.id, v); toast(problem ? { text: problem, bad: true } : { text: `Marked as ${statusLabel(t.kind, v as Status)}.` }); }} />}
      {t.reason && t.about && <About t={t} admin={admin}>{children}</About>}
      {t.body && <p className="mt-4 whitespace-pre-wrap">{t.body}</p>}
      {t.shots.length > 0 && <div className="mt-4 grid grid-cols-3 gap-2">{t.shots.map((id, i) => (
        <a key={id} href={`/api/shots/${id}`} target="_blank" rel="noopener" className="block aspect-[4/5] overflow-hidden rounded-md border border-line bg-panel transition-transform duration-150 active:scale-[0.98]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/shots/${id}`} alt={`Screenshot ${i + 1}, opens in full size`} loading="lazy" className="size-full object-cover object-top" /></a>))}</div>}
      {admin && t.kind === "bug" && (t.page || t.device) && <p className="mt-4 rounded-md bg-panel px-3 py-2.5 text-ink-2">{t.page && <>Page: {t.page}<br /></>}{t.device}</p>}

      {t.replies.length > 0 && <ul className="mt-6 space-y-3 border-t border-line pt-5">{t.replies.map((r) => (
        <li key={r.id} className={`rounded-lg px-3.5 py-2.5 ${r.from_team ? "mr-6 bg-accent-soft" : "ml-6 bg-panel"}`}>
          <p className="text-[0.875rem] text-ink-2"><span className="font-semibold text-ink">{r.author_name}</span>, {day(r.created_at)}</p><p className="mt-0.5 whitespace-pre-wrap">{r.body}</p></li>))}</ul>}
      <div ref={end} />

      {(t.mine || admin) && <div className="mt-6">
        {!sure && <button type="button" className="btn btn-ghost -ml-3 text-ink-2" onClick={() => setSure(true)}><Icon name="trash" size={18} />Delete</button>}
        <div className="fold" data-closed={sure ? undefined : ""} inert={!sure}><div><div className="flex flex-wrap items-center gap-2 py-1"><p className="mr-auto">Delete it for good, with its answers?</p>
          <button type="button" className="btn btn-quiet" onClick={() => setSure(false)}>Keep</button>
          <button type="button" disabled={busy} className="btn bg-red-bg text-red" onClick={async () => { setBusy(true); const problem = await deleteTicket(t.id); setBusy(false); toast(problem ? { text: problem, bad: true } : { text: "The ticket was deleted." }); if (!problem) onGone(); }}>Delete</button></div></div></div>
      </div>}
    </div>
  );
}

/** A report on a post: what they say next to what the app said. The team also sees the profile it was judged for. */
function About({ t: { reason, about, mine }, admin, children }: { t: TicketRow; admin: boolean; children?: ReactNode }) {
  const { url, verdict, why, profile: p } = about!;
  const facts: [string, string][] = [
    ["From", p.nationalities.map(countryName).join(", ")], ["Lives in", p.residence ? countryName(p.residence) : "Not said"],
    ["Born", p.birth_year ? String(p.birth_year) : "Not said"], ["Gender", p.gender ? p.gender[0].toUpperCase() + p.gender.slice(1) : "Not said"],
    ["Education", [DEGREE_LABELS[p.highest_degree], p.enrolled_in && `studying (${LEVEL_LABELS[p.enrolled_in]})`].filter(Boolean).join(", ")],
    ["Field", p.fields.length ? p.fields.map((f) => FIELD_LABELS[f] ?? f).join(", ") : "All fields"],
    ["Languages", p.languages.map((l) => LANG_LABELS[l] ?? l).join(", ")], ["Experience", `${p.experience_years} ${p.experience_years === 1 ? "year" : "years"}`],
    ["Has", [p.has_organization && "an organisation", p.has_startup && "a startup"].filter(Boolean).join(", ")],
  ];
  return (
    <>
      <dl className="mt-4 rounded-lg bg-panel px-4 py-3">
        <dt className="text-ink-2">{mine ? "You said" : "They say"}</dt><dd className="font-semibold">{REASONS[reason!]}</dd>
        <dt className="mt-2.5 text-ink-2">The app said</dt><dd><span className="font-semibold">{{ yes: "You qualify", check: "Check yourself", no: "Not for you" }[verdict]}</span>
          {why.length > 0 && <ul className="mt-0.5">{why.map((w) => <li key={w}>{w[0].toUpperCase() + w.slice(1)}</li>)}</ul>}</dd>
      </dl>
      <div className="mt-3 flex flex-wrap gap-2">{/^https?:/.test(url) && <a href={url} target="_blank" rel="noopener noreferrer" className="btn btn-quiet">Open the post<Icon name="open" size={18} /></a>}{children}</div>
      {admin && <details className="mt-4"><summary className="w-fit cursor-pointer py-1 font-medium">The profile it was judged for</summary>
        <dl className="mt-1">{facts.filter(([, v]) => v).map(([k, v]) => <div key={k} className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3 border-b border-line py-2"><dt className="text-ink-2">{k}</dt><dd>{v}</dd></div>)}</dl></details>}
    </>
  );
}

export function Answer({ t }: { t: TicketRow }) {
  const toast = useToast();
  const router = useRouter();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setSending(true);
    const problem = await replyTicket(t.id, text).catch(() => "The connection was lost. Try again.");
    setSending(false);
    if (problem) return toast({ text: problem, bad: true });
    setText(""); router.refresh();
  };
  return (
    <form onSubmit={send} className="flex items-end gap-2">
      <textarea value={text} onChange={(e) => setText(e.target.value)} required maxLength={4000} rows={1} aria-label={t.mine ? "Add something" : `Answer ${t.author_name}`} placeholder={t.mine ? "Add something" : `Answer ${t.author_name}`}
        className="field block max-h-40 flex-1 resize-none py-2.5 [field-sizing:content]" />
      <button disabled={sending || !text.trim()} aria-label="Send" className="btn btn-main w-12 shrink-0 px-0"><Icon name="sent" size={18} /></button>
    </form>
  );
}
