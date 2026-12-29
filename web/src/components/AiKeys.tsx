"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { deleteKey, saveKey, switchKey } from "@/app/actions";
import { checkKey, KeyError, PROVIDERS, providerOf, type Model, type ProviderId } from "@/lib/providers";
import { canSeal, seal } from "@/lib/seal";
import Shell from "./Shell";
import { Drawer } from "./ui/Drawer";
import { Art, Icon } from "./ui/Icon";
import { Select } from "./ui/Select";
import { useToast } from "./ui/Toast";

type P = { id: string; name: string };
export type KeyRow = { id: string; provider: ProviderId; model: string; hint: string; monthly_budget: number; enabled: boolean; problem: { code: string; title: string; fix: string } | null; spent: number; posts: number };
const OPTIONS = (Object.keys(PROVIDERS) as ProviderId[]).map((value) => ({ value, label: PROVIDERS[value].label }));
const money = (n: number) => (n > 0 && n < 0.01 ? "under $0.01" : `$${n.toFixed(2)}`);

export default function AiKeys({ keys, userId, email, profiles, profile }: { keys: KeyRow[]; userId: string; email: string; profiles: P[]; profile: P | null }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<KeyRow | null>(null);
  const [round, setRound] = useState(0); // a fresh form each time it opens, so no key stays behind
  const show = (k: KeyRow | null) => { setEditing(k); setRound((r) => r + 1); setOpen(true); };
  return (
    <Shell profile={profile} profiles={profiles} email={email} active="ai">
      <main className="page-in mx-auto max-w-3xl px-4 pt-4 pb-24 sm:px-6 lg:pt-8">
        <section className="relative overflow-hidden rounded-lg bg-panel px-4 py-6 sm:px-7 sm:py-8">
          <div className="max-w-md pr-28 sm:pr-10"><h1 className="text-[1.5rem] leading-tight font-bold tracking-[-0.015em] sm:text-[1.875rem]">AI keys</h1>
            <p className="mt-2 text-pretty">The AI reads each new post once, for everybody. Add your own key to help, and decide what it may spend.</p></div>
          <Art name="reader" className="absolute right-1 bottom-0 w-32 sm:right-5 sm:w-52" />
        </section>
        {keys.length > 0 && <ul className="mt-6 border-t border-line">{keys.map((k) => <Row key={k.id} k={k} onEdit={() => show(k)} />)}</ul>}
        <button type="button" className="btn btn-main mt-5 max-sm:w-full" onClick={() => show(null)}><Icon name="plus" size={18} />{keys.length ? "Add another key" : "Add your key"}</button>

        <h2 className="mt-10 text-[1.125rem] font-semibold">How your key is protected</h2>
        <ul className="mt-3 max-w-[65ch] space-y-3">
          {[["lock", "It is locked in your browser before it is sent. The database and this website only ever hold the locked version."],
            ["eyeOff", "Nobody can read it back here, not even you. You can only replace it or delete it."],
            ["book", "Only the reading program can open it, for the moment it reads posts. Whoever runs that program holds its unlock key, so also set a spending limit at your provider."],
            ["check", "Your key is used before the shared one, and it stops at your budget."]].map(([icon, text]) => (
            <li key={icon} className="flex gap-3"><Icon name={icon as "lock"} className="mt-0.5 text-accent" /><span className="text-pretty">{text}</span></li>))}
        </ul>
      </main>
      <Drawer open={open} onClose={() => setOpen(false)} title={editing ? `${PROVIDERS[editing.provider].label} key` : "Add a key"}>
        <KeyForm key={round} old={editing} taken={keys.map((k) => k.provider)} userId={userId} onDone={() => setOpen(false)} />
      </Drawer>
    </Shell>
  );
}

function Row({ k, onEdit }: { k: KeyRow; onEdit: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [on, setOn] = useState(k.enabled);
  useEffect(() => setOn(k.enabled), [k.enabled]);
  const full = k.spent >= k.monthly_budget * 0.98;
  const turn = async () => {
    setOn(!on);
    const problem = await switchKey(k.id, !on);
    if (problem) { setOn(on); toast({ text: problem, bad: true }); } else router.refresh();
  };
  return (
    <li className="border-b border-line py-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold">{PROVIDERS[k.provider].label}<span className="font-normal text-ink-2 tabular-nums">•••• {k.hint}</span>
            {!on ? <span className="tag bg-panel font-normal">Off</span> : full && <span className="tag bg-amber-bg font-normal text-amber">Budget used</span>}</p>
          <p className="text-ink-2 [overflow-wrap:anywhere]">{k.model}</p>
        </div>
        <button type="button" role="switch" aria-checked={on} aria-label={`Use the ${PROVIDERS[k.provider].label} key`} onClick={turn} className="flex h-11 items-center sm:h-10"><span className="switch" /></button>
        <button type="button" className="btn btn-icon -mr-2" aria-label={`Change the ${PROVIDERS[k.provider].label} key`} onClick={onEdit}><Icon name="pencil" size={18} /></button>
      </div>
      <div role="progressbar" aria-label="Budget used this month" aria-valuemin={0} aria-valuemax={k.monthly_budget} aria-valuenow={Math.min(k.spent, k.monthly_budget)} className="mt-3 h-1.5 overflow-hidden rounded-full bg-line-strong">
        <div className={`h-full origin-left rounded-full transition-transform duration-700 ease-out-soft ${full ? "bg-amber" : "bg-accent"}`} style={{ transform: `scaleX(${Math.min(1, k.spent / k.monthly_budget)})` }} /></div>
      <p className="mt-1.5 text-ink-2 tabular-nums">{money(k.spent)} of ${k.monthly_budget.toFixed(2)} this month · {k.posts} {k.posts === 1 ? "answer" : "answers"}</p>
      {on && k.problem && <p className="mt-2 flex gap-2 rounded-md bg-red-bg px-3 py-2.5"><Icon name="alert" size={18} className="mt-[3px] text-red" /><span><span className="font-semibold">{k.problem.title}.</span> {k.problem.fix}</span></p>}
    </li>
  );
}

function KeyForm({ old, taken, userId, onDone }: { old: KeyRow | null; taken: ProviderId[]; userId: string; onDone: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [provider, setProvider] = useState<ProviderId>(old?.provider ?? "openrouter");
  const [key, setKey] = useState("");
  const [see, setSee] = useState(false);
  const [models, setModels] = useState<Model[] | null>(null);
  const [model, setModel] = useState(old?.model ?? "");
  const [budget, setBudget] = useState(String(old?.monthly_budget ?? 2));
  const [busy, setBusy] = useState<"check" | "save" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const asked = useRef(0); // only the newest check may answer
  const [safe, setSafe] = useState(true);
  useEffect(() => setSafe(canSeal()), []);
  const label = PROVIDERS[provider].label;

  const change = (p: ProviderId, k = key, why: string | null = null) => { asked.current++; setProvider(p); setKey(k); setModels(null); setModel(old && p === old.provider ? old.model : ""); setError(null); setNote(why); setBusy(null); };
  const paste = (v: string) => {
    const k = v.trim();
    const from = providerOf(k);
    if (from && from !== provider && !old) return change(from, k, `This is a ${PROVIDERS[from].label} key, so we switched to it.`);
    change(provider, k);
  };
  const test = async () => {
    const from = providerOf(key);
    if (from && from !== provider) return setError(`This is a ${PROVIDERS[from].label} key. Close this and add it as a new key.`);
    if (/[^\x21-\x7e]/.test(key) || key.length < 12 || key.length > 300) return setError("This does not look like a whole key. Copy it again.");
    const n = ++asked.current;
    setBusy("check"); setError(null);
    try {
      const found = await checkKey(provider, key);
      if (n !== asked.current) return;
      setModels(found);
      setModel(found.some((m) => m.id === old?.model) ? old!.model : found[0].id);
    } catch (e) {
      if (n === asked.current) setError(e instanceof KeyError ? e.message : `${label} sent an answer we did not understand. Try again in a few minutes.`);
    }
    if (n === asked.current) setBusy(null);
  };
  const save = async () => {
    setBusy("save"); setError(null);
    try {
      const locked = key ? { sealed: await seal(key, userId, provider), hint: key.slice(-4) } : {};
      const problem = await saveKey({ provider, model, budget: Number(budget.replace(",", ".")), ...locked });
      if (problem) { setError(problem); setBusy(null); return; }
    } catch { setError("The key was not saved. Check your connection and try again."); setBusy(null); return; }
    toast({ text: old && !key ? "Saved." : `Your ${label} key is saved and locked.` });
    router.refresh(); onDone();
  };
  const remove = async () => {
    setBusy("delete");
    const problem = await deleteKey(old!.id);
    if (problem) { setError(problem); setBusy(null); return; }
    toast({ text: `Your ${label} key is deleted.` });
    router.refresh(); onDone();
  };

  const ready = models !== null || (old && !key);
  const month = models?.find((m) => m.id === model)?.month;
  const cap = Number(budget.replace(",", "."));
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (busy) return; if (ready) save(); else test(); }} autoComplete="off" className="space-y-6 pt-1">
      {!safe && <p role="alert" className="flex gap-2 rounded-md bg-amber-bg px-3 py-2.5"><Icon name="alert" size={18} className="mt-[3px] text-amber" />This page can&apos;t lock keys here. Open the app over https (or on localhost) and make sure its lock is set up (see the README).</p>}
      {!old && <div><p id="prov" className="mb-1.5 font-medium">Provider</p>
        <Select title="Provider" labelledBy="prov" options={OPTIONS.map((o) => (taken.includes(o.value as ProviderId) ? { ...o, label: `${o.label} (replaces yours)` } : o))} value={provider} onChange={(v) => change(v as ProviderId)} /></div>}
      <div>
        <div className="flex items-baseline justify-between gap-3"><label htmlFor="secret" className="font-medium">{old ? "New key" : "Key"}</label>
          <a href={PROVIDERS[provider].keyUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-accent-strong underline underline-offset-4">Get a key<Icon name="open" size={16} /></a></div>
        <div className="relative mt-1.5">
          {/* No name: a key must never be sent with a form. */}
          <input id="secret" type={see ? "text" : "password"} value={key} onChange={(e) => paste(e.target.value)} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true" placeholder={old ? `Leave empty to keep •••• ${old.hint}` : "Paste it here"} className="field pr-12" />
          <button type="button" onClick={() => setSee(!see)} aria-label={see ? "Hide key" : "Show key"} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-ink-2"><Icon name={see ? "eyeOff" : "eye"} /></button>
        </div>
        <p className="mt-1.5 text-ink-2" aria-live="polite">{note ?? `We test it from your browser, directly at ${label}.`}</p>
      </div>
      {models && <p className="flex gap-2 rounded-md bg-green-bg px-3 py-2.5"><Icon name="checkCircle" size={18} className="mt-[3px] text-green" />The key works.</p>}
      <div className="fold" data-closed={ready ? undefined : ""} inert={!ready}><div className="space-y-6">
        {models ? <div><p id="model" className="mb-1.5 font-medium">Model</p>
          <Select title="Model" labelledBy="model" value={model} onChange={setModel} options={models.map((m, i) => ({ value: m.id, label: i === 0 ? `${m.id} (recommended)` : m.id }))} />
          <p className="mt-1.5 text-ink-2">{month === 0 ? "Free, but free models are often busy." : month == null ? "We don't know its price, so we count it at a high one." : <>Reading a whole month alone costs {month < 0.01 ? "under $0.01" : `about $${month.toFixed(2)}`}{month > cap ? ". That is more than your budget, so it stops earlier" : ""}.</>}</p></div>
          : old && <p className="text-ink-2">Model: {old.model}. Paste the key again to choose another one.</p>}
        <div className="p-[3px] -m-[3px]"><label htmlFor="budget" className="font-medium">Budget a month</label>
          <div className="mt-1.5 flex flex-wrap gap-2">
            <div className="relative w-28"><span className="absolute inset-y-0 left-3 flex items-center text-ink-2">$</span><input id="budget" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value.replace(/[^\d.,]/g, "").slice(0, 6))} className="field pl-7 tabular-nums" /></div>
            {["1", "2", "5"].map((b) => <button key={b} type="button" aria-pressed={cap === Number(b)} onClick={() => setBudget(b)} className={`btn btn-quiet px-3 tabular-nums ${cap === Number(b) ? "border-accent text-accent-strong" : ""}`}>${b}</button>)}
          </div>
          <p className="mt-1.5 text-ink-2">Reading with your key stops there until next month.</p></div>
      </div></div>
      {error && <p role="alert" className="flex gap-2 rounded-md bg-red-bg px-3 py-2.5"><Icon name="alert" size={18} className="mt-[3px] text-red" />{error}</p>}
      <button disabled={!!busy || !safe || (!key && !old) || (!!ready && !model)} className="btn btn-main min-h-12 w-full">{busy === "check" ? `Asking ${label}…` : busy === "save" ? "Locking and saving…" : ready ? "Save" : "Check the key"}</button>
      {old && (sure ? <div className="flex flex-wrap items-center gap-2"><p className="mr-auto">Delete this key?</p><button type="button" className="btn btn-quiet" onClick={() => setSure(false)}>Keep</button><button type="button" disabled={!!busy} className="btn bg-red-bg text-red" onClick={remove}>Delete</button></div>
        : <button type="button" className="btn btn-ghost w-full text-red" onClick={() => setSure(true)}><Icon name="trash" size={18} />Delete this key</button>)}
    </form>
  );
}
