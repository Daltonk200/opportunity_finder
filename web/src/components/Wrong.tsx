"use client";

import { useRef, useState, type FormEvent } from "react";
import { deleteTicket, reportPost } from "@/app/actions";
import { REASONS, reasonsFor, type Reason, type Report } from "@/lib/feedback";
import type { Item } from "./Feed";
import { Icon } from "./ui/Icon";

const LOST = "The connection was lost. Try again.";

/** "This is wrong": one tap on a reason sends it. A detail can follow, and it can be taken back. */
export default function Wrong({ item: { o, m }, profileId, report }: { item: Item; profileId: string; report?: Report }) {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState<Report | null>(report ?? null);
  const [note, setNote] = useState(report?.note ?? "");
  const [busy, setBusy] = useState<Reason | "note" | "undo" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const send = async (reason: Reason, text: string, step: Reason | "note") => {
    setBusy(step); setError(null);
    const res = await reportPost({ profile: profileId, post: o.id, reason, note: text, verdict: m.verdict, why: [...m.fails, ...m.unknowns] }).catch(() => ({ error: LOST, id: undefined }));
    setBusy(null);
    if (res.error || !res.id) return setError(res.error ?? LOST);
    setSent({ id: res.id, reason, note: text.trim() });
  };
  const undo = async () => {
    setBusy("undo"); setError(null);
    const problem = await deleteTicket(sent!.id).catch(() => LOST);
    setBusy(null);
    if (problem) return setError(problem);
    setSent(null); setNote("");
  };
  return (
    <div ref={box} className="mt-1.5 scroll-my-4">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="btn btn-ghost -ml-3 px-3 text-ink-2">
        <Icon name="flag" size={18} fill={!!sent} className={sent ? "text-accent" : ""} />{sent ? "You reported this" : "This is wrong"}
        <Icon name="down" size={16} className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      <div className="fold" data-closed={open ? undefined : ""} inert={!open}
        onTransitionEnd={(e) => { if (open && e.target === e.currentTarget && e.propertyName === "grid-template-rows") box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }}><div>
        <div className="mt-1 mb-3 rounded-lg border border-line p-4">
          <div aria-live="polite">
            {sent ? (
              <div className="view-enter">
                <p className="flex gap-2 font-semibold"><Icon name="checkCircle" size={20} className="mt-0.5 text-accent" />Thank you. The team will look at it.</p>
                <p className="mt-1 text-pretty text-ink-2">You said: {REASONS[sent.reason]}. The answer will be under Feedback, in Yours.</p>
              </div>
            ) : <p className="font-semibold">What is wrong?</p>}
          </div>
          {sent ? (
            <form className="mt-3" onSubmit={(e: FormEvent) => { e.preventDefault(); send(sent.reason, note, "note"); }}>
              <label className="block font-medium">{sent.note ? "Your detail" : "Add a detail, if you like"}
                <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={2} placeholder={{ cannot: "It is only for people in Kenya", can: "It says all African countries", deadline: "The post says 15 March" }[sent.reason as string] ?? "What did you see?"}
                  className="field mt-1.5 block resize-none py-2.5 font-normal [field-sizing:content]" /></label>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button disabled={!!busy || note.trim() === sent.note} className="btn btn-quiet">{busy === "note" ? "Sending…" : sent.note && note.trim() === sent.note ? "Sent" : "Send detail"}</button>
                <button type="button" disabled={!!busy} onClick={undo} className="btn btn-ghost text-ink-2">{busy === "undo" ? "One moment…" : "Take it back"}</button>
              </div>
            </form>
          ) : (
            <>
              <div className="-mx-2 mt-1">
                {reasonsFor(m.verdict).map((r) => (
                  <button key={r} type="button" disabled={!!busy} onClick={() => send(r, "", r)} className="hoverable flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-left transition-transform duration-150 active:scale-[0.98]">
                    <span className="flex-1">{REASONS[r]}</span>{busy === r ? <span className="text-ink-2">Sending…</span> : <Icon name="right" size={18} className="text-ink-2" />}</button>))}
              </div>
              <p className="mt-2 text-pretty text-ink-2">Only the team sees it, with the name and answers of this profile, such as age and studies, to find the mistake.</p>
            </>
          )}
          {error && <p role="alert" className="mt-3 flex gap-2 rounded-md bg-red-bg px-3 py-2.5"><Icon name="alert" size={18} className="mt-[3px] text-red" />{error}</p>}
        </div>
      </div></div>
    </div>
  );
}
