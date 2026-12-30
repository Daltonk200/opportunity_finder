"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { fixPost, hidePost, unfixPost } from "@/app/admin-actions";
import type { AdminPost } from "@/lib/admin";
import { DEGREE_LABELS, FIELD_LABELS, LANG_LABELS, LEVEL_LABELS, type Region } from "@/lib/match";
import { FUNDING, typeName } from "./Detail";
import { Icon } from "./ui/Icon";
import { Select, type Option } from "./ui/Select";
import { useToast } from "./ui/Toast";

const NOT = { value: "", label: "Not stated" };
const from = (labels: Record<string, string>): Option[] => Object.entries(labels).map(([value, label]) => ({ value, label }));
const TYPES = ["scholarship", "fellowship", "internship", "conference", "exchange", "training", "competition", "grant", "award", "job", "volunteer", "other"].map((value) => ({ value, label: typeName(value) }));
const MONTHS = Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1).padStart(2, "0"), label: new Date(Date.UTC(2000, i)).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" }) }));
const DAYS = Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1).padStart(2, "0"), label: String(i + 1) }));
const NAMES: Record<string, string> = { type: "type", deadline: "deadline", nationality: "open to", residence: "live or work in", min_age: "youngest age", max_age: "oldest age", min_degree: "education", enrolled_in: "studying now",
  fields: "field", applicant_type: "who applies", women_only: "women only", min_experience: "experience", languages: "languages", funding: "funding", app_fee: "application fee", special: "other condition" };
export const fixedNames = (p: AdminPost) => Object.keys(p.fixed ?? {}).filter((k) => NAMES[k]).map((k) => NAMES[k]).join(", ");

type Draft = Pick<AdminPost, "type" | "nationality" | "residence" | "min_degree" | "enrolled_in" | "fields" | "applicant_type" | "women_only" | "languages" | "funding" | "app_fee"> & { dated: boolean; open: boolean; d: string; m: string; y: string; min_age: string; max_age: string; min_experience: string; special: string };
const num = (s: string) => (s.trim() ? Number(s) : null);
const list = (xs: string[] | null) => (xs?.length ? [...xs].sort() : null);
const region = (r: Region) => (r ? { mode: r.mode, include: r.mode === "all" ? [] : [...r.include].sort(), exclude: [...r.exclude].sort() } : null);

/** Corrects what the app read in a post, for everybody. Only what changed is sent, and later readings keep it. */
export default function FixPost({ post: o, places, closes = 0, onSaved }: { post: AdminPost; places: Option[]; closes?: number; onSaved: (undo?: boolean) => void }) {
  const toast = useToast();
  const [y, m, d] = (o.deadline ?? "").split("-");
  const [f, setF] = useState<Draft>({ type: o.type, nationality: o.nationality, residence: o.residence, min_degree: o.min_degree, enrolled_in: o.enrolled_in, fields: o.fields, applicant_type: o.applicant_type, women_only: o.women_only,
    languages: o.languages, funding: o.funding, app_fee: o.app_fee, dated: !!o.deadline, open: o.deadline_status === "rolling", d: d ?? "", m: m ?? "", y: y ?? String(new Date().getFullYear()),
    min_age: String(o.min_age ?? ""), max_age: String(o.max_age ?? ""), min_experience: String(o.min_experience ?? ""), special: o.special ?? "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<Draft>) => setF((x) => ({ ...x, ...patch }));
  const thisYear = new Date().getFullYear();
  const years = [...new Set([y || String(thisYear), ...[0, 1, 2].map((n) => String(thisYear + n))])].sort().map((v) => ({ value: v, label: v }));

  const changes = () => {
    const now: Record<string, unknown> = { type: f.type, deadline: f.dated ? `${f.y}-${f.m}-${f.d}` : null, nationality: region(f.nationality), residence: region(f.residence), min_age: num(f.min_age), max_age: num(f.max_age), min_degree: f.min_degree || null,
      enrolled_in: list(f.enrolled_in), fields: list(f.fields), applicant_type: f.applicant_type || null, women_only: f.women_only || null, min_experience: num(f.min_experience), languages: list(f.languages), funding: f.funding || null, app_fee: f.app_fee || null, special: f.special.trim() || null };
    const was: Record<string, unknown> = { type: o.type, deadline: o.deadline, nationality: region(o.nationality), residence: region(o.residence), min_age: o.min_age, max_age: o.max_age, min_degree: o.min_degree, enrolled_in: list(o.enrolled_in), fields: list(o.fields),
      applicant_type: o.applicant_type, women_only: o.women_only || null, min_experience: o.min_experience, languages: list(o.languages), funding: o.funding, app_fee: o.app_fee || null, special: o.special ?? null };
    const out = Object.fromEntries(Object.entries(now).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(was[k])));
    if (f.dated === false && f.open && o.deadline_status !== "rolling") out.deadline = null; // said on purpose: open without a date
    return out;
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (f.dated && (!f.d || !f.m)) return setError("Choose the day and the month of the deadline.");
    for (const r of [f.nationality, f.residence]) if (r?.mode === "restricted" && !r.include.length) return setError("Add at least one country, or choose All countries.");
    const fix = changes();
    if (!Object.keys(fix).length) return setError("Nothing was changed yet.");
    setBusy(true); setError(null);
    const problem = await fixPost(o.id, fix).catch(() => "The connection was lost. Try again.");
    setBusy(false);
    if (problem) return setError(problem);
    toast({ text: "Corrected for everybody." });
    onSaved();
  };
  const quick = async (run: () => Promise<string | null>, said: string, undo = false) => {
    setBusy(true); setError(null);
    const problem = await run().catch(() => "The connection was lost. Try again.");
    setBusy(false);
    if (problem) return setError(problem);
    toast({ text: said }); onSaved(undo);
  };
  const toggle = (key: "fields" | "languages" | "enrolled_in", v: string) => {
    const now = f[key] ?? [];
    if (v === "any") return set({ [key]: now.includes("any") ? null : ["any"] });
    set({ [key]: now.includes(v) ? now.filter((x) => x !== v) : [...now.filter((x) => x !== "any"), v] });
  };
  return (
    <form onSubmit={save} className="space-y-6">
      <div>
        <h3 className="text-[1.25rem] leading-snug font-bold tracking-[-0.01em] [overflow-wrap:anywhere]">{o.title}</h3>
        {o.summary && <p className="mt-1.5 text-pretty text-ink-2">{o.summary}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          {/^https?:/.test(o.url) && <a href={o.url} target="_blank" rel="noopener noreferrer" className="btn btn-quiet">Open the post<Icon name="open" size={18} /></a>}
          <button type="button" disabled={busy} className="btn btn-quiet" onClick={() => quick(() => hidePost(o.id, !o.hidden), o.hidden ? "Everybody can see it again." : "Hidden for everybody.", o.hidden)}><Icon name={o.hidden ? "eye" : "eyeOff"} size={18} />{o.hidden ? "Show it again" : "Hide for everybody"}</button>
        </div>
        {o.fixed && <p className="mt-3 rounded-md bg-accent-soft px-3 py-2.5">Corrected by the team: {fixedNames(o)}. <button type="button" disabled={busy} className="font-medium underline underline-offset-4" onClick={() => quick(() => unfixPost(o.id), "Back to what the app read.", true)}>Undo all</button></p>}
      </div>

      <Field label="Deadline">{(l) => <>
        <Select labelledBy={l} title="Deadline" value={f.dated ? "date" : f.open ? "open" : "unknown"} onChange={(v) => set({ dated: v === "date", open: v === "open" })} options={[{ value: "date", label: "On a date" }, { value: "open", label: "Open, no fixed date" }, ...(o.deadline_status === "unknown" ? [{ value: "unknown", label: "Not found in the post" }] : [])]} />
        {f.dated && <div className="mt-2 grid grid-cols-[4.5rem_minmax(0,1fr)_5.5rem] gap-2">
          <Select title="Day" placeholder="Day" value={f.d} onChange={(d) => set({ d })} options={DAYS} /><Select title="Month" placeholder="Month" value={f.m} onChange={(m) => set({ m })} options={MONTHS} /><Select title="Year" value={f.y} onChange={(y) => set({ y })} options={years} /></div>}</>}</Field>
      <Places label="Open to people from" value={f.nationality} onChange={(nationality) => set({ nationality })} places={places} unknown="Not clear" />
      <Places label="Must live or work in" value={f.residence} onChange={(residence) => set({ residence })} places={places} unknown="Not stated" />
      <div className="grid gap-x-4 gap-y-6 sm:grid-cols-2">
        <Field label="Education needed">{(l) => <Select labelledBy={l} title="Education needed" value={f.min_degree ?? ""} onChange={(min_degree) => set({ min_degree })} options={[NOT, ...from(DEGREE_LABELS).map((x) => (x.value === "none" ? { ...x, label: "No degree needed" } : { ...x, label: `${x.label} or higher` }))]} />}</Field>
        <Field label="Type">{(l) => <Select labelledBy={l} title="Type" value={f.type ?? ""} onChange={(type) => set({ type })} options={TYPES} />}</Field>
        <Field label="Funding">{(l) => <Select labelledBy={l} title="Funding" value={f.funding ?? ""} onChange={(funding) => set({ funding })} options={[NOT, ...from(FUNDING)]} />}</Field>
        <Field label="Who applies">{(l) => <Select labelledBy={l} title="Who applies" value={f.applicant_type ?? ""} onChange={(applicant_type) => set({ applicant_type })} options={[NOT, { value: "individual", label: "Individuals" }, { value: "team_or_startup", label: "Startups or teams" }, { value: "organization", label: "Organisations" }]} />}</Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        {([["min_age", "Youngest age"], ["max_age", "Oldest age"], ["min_experience", "Years of work"]] as const).map(([k, label]) => (
          <label key={k} className="flex flex-col justify-end font-medium">{label}<input value={f[k]} onChange={(e) => set({ [k]: e.target.value.replace(/\D/g, "").slice(0, 2) })} inputMode="numeric" placeholder="None" className="field mt-1.5 font-normal tabular-nums" /></label>))}
      </div>
      <Chips legend="Only for people studying now" options={LEVEL_LABELS} chosen={f.enrolled_in} onToggle={(v) => toggle("enrolled_in", v)} />
      <Chips legend="Field" options={{ any: "Any field", ...FIELD_LABELS }} chosen={f.fields} onToggle={(v) => toggle("fields", v)} />
      <Chips legend="Language needed (any of these)" options={LANG_LABELS} chosen={f.languages} onToggle={(v) => toggle("languages", v)} />
      <div>
        <label className="flex min-h-11 cursor-pointer items-center gap-3"><input type="checkbox" checked={!!f.women_only} onChange={(e) => set({ women_only: e.target.checked })} />Women only</label>
        <label className="flex min-h-11 cursor-pointer items-center gap-3"><input type="checkbox" checked={!!f.app_fee} onChange={(e) => set({ app_fee: e.target.checked })} />Charges an application fee</label>
      </div>
      <label className="block font-medium">Another condition to check
        <input value={f.special} onChange={(e) => set({ special: e.target.value })} maxLength={200} placeholder="Must already have a job offer" className="field mt-1.5 font-normal" /></label>
      <div className="sticky -bottom-6 z-[2] -mx-5 -mb-6 border-t border-line bg-bg px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:-mx-6 sm:px-6">
        {error && <p role="alert" className="mb-3 flex gap-2 rounded-md bg-red-bg px-3 py-2.5"><Icon name="alert" size={18} className="mt-[3px] text-red" />{error}</p>}
        <button disabled={busy} className="btn btn-main min-h-12 w-full sm:min-h-12">{busy ? "One moment…" : closes ? `Save and mark ${closes === 1 ? "the report" : `${closes} reports`} as fixed` : "Save for everybody"}</button></div>
    </form>
  );
}

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div><p id={id} className="mb-1.5 font-medium">{label}</p>{children(id)}</div>;
}

function Places({ label, value, onChange, places, unknown }: { label: string; value: Region; onChange: (r: Region) => void; places: Option[]; unknown: string }) {
  const kind = !value ? "" : value.mode === "restricted" ? "some" : value.exclude.length ? "except" : "all";
  const [picked, setPicked] = useState(kind);
  const side = picked === "some" ? "include" : "exclude";
  const names = value?.[side] ?? [];
  const pick = (v: string) => { setPicked(v); onChange(v === "" ? null : { mode: v === "some" ? "restricted" : "all", include: v === "some" ? value?.include ?? [] : [], exclude: v === "all" ? [] : value?.exclude ?? [] }); };
  const change = (xs: string[]) => value && onChange({ ...value, [side]: xs });
  return (
    <Field label={label}>{(l) => <>
      <Select labelledBy={l} title={label} value={picked} onChange={pick} options={[{ value: "", label: unknown }, { value: "all", label: "All countries" }, { value: "some", label: "Only some places" }, { value: "except", label: "All countries except some" }]} />
      {(picked === "some" || picked === "except") && <div className="mt-2 flex max-h-56 flex-wrap items-center gap-1.5 overflow-y-auto">
        {names.map((c) => { const name = places.find((p) => p.value === c)?.label ?? c; return <span key={c} className="flex min-h-10 items-center gap-1 rounded-md bg-accent-soft px-3 text-accent-strong">{name}<button type="button" aria-label={`Remove ${name}`} className="-mr-2 flex size-9 items-center justify-center" onClick={() => change(names.filter((x) => x !== c))}><Icon name="x" size={16} /></button></span>; })}
        <Select quiet title="Add a place" placeholder="Add a place" value="" options={places.filter((p) => !names.includes(p.value))} onChange={(v) => change([...names, v])} /></div>}</>}</Field>
  );
}

function Chips({ legend, options, chosen, onToggle }: { legend: string; options: Record<string, string>; chosen: string[] | null; onToggle: (v: string) => void }) {
  return (
    <fieldset><legend className="font-medium">{legend}</legend><div className="mt-2 flex flex-wrap gap-2">
      {Object.entries(options).map(([k, label]) => <button key={k} type="button" aria-pressed={!!chosen?.includes(k)} onClick={() => onToggle(k)}
        className={`min-h-10 rounded-md border px-3 transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.97] ${chosen?.includes(k) ? "border-accent bg-accent-soft text-accent-strong" : "border-line-strong"}`}>{label[0].toUpperCase() + label.slice(1)}</button>)}</div></fieldset>
  );
}
