"use client";

import { useActionState, useId, useState } from "react";
import { useFormStatus } from "react-dom";
import { deleteProfile, saveProfile } from "@/app/actions";
import { FIELD_LABELS, LANG_LABELS, type Profile } from "@/lib/match";
import { Icon } from "./ui/Icon";
import { Select, type Option } from "./ui/Select";

const DEGREES: Option[] = [{ value: "none", label: "None yet" }, { value: "high_school", label: "High school" }, { value: "bachelor", label: "Bachelor's degree" }, { value: "masters", label: "Master's degree" }, { value: "phd", label: "PhD" }];
const STUDYING: Option[] = [{ value: "", label: "Not studying" }, { value: "high_school", label: "High school" }, { value: "undergraduate", label: "Bachelor's" }, { value: "masters", label: "Master's" }, { value: "phd", label: "PhD" }];
const GENDERS: Option[] = [{ value: "", label: "Prefer not to say" }, { value: "female", label: "Female" }, { value: "male", label: "Male" }, { value: "other", label: "Other" }];

function ProfileForm({ profile, countries, id }: { profile: Profile | null; countries: Option[]; id: string }) {
  const [state, action, pending] = useActionState(saveProfile, {});
  const [nats, setNats] = useState(profile?.nationalities ?? ["CM"]);
  const [years, setYears] = useState(profile?.experience_years ?? 0);
  const [birthYears] = useState<Option[]>(() => { const y = new Date().getFullYear() - 8; return [{ value: "", label: "Not set" }, ...Array.from({ length: 70 }, (_, i) => ({ value: String(y - i), label: String(y - i) }))]; });
  const label = (c: string) => countries.find((x) => x.value === c)?.label ?? c;
  return (
    <form id={id} action={action} aria-busy={pending} className="space-y-6">
      {profile && <input type="hidden" name="id" value={profile.id} />}
      {state.error && <p role="alert" className="flex gap-2 rounded-md bg-red-bg px-3 py-2.5"><Icon name="alert" size={18} className="mt-[3px] text-red" />{state.error}</p>}
      <label className="block font-medium">Name<input name="name" defaultValue={profile?.name ?? ""} placeholder="Me, or my little sister" maxLength={60} required className="field mt-1.5 font-normal" /></label>

      <fieldset>
        <legend className="font-medium">Nationality</legend>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {nats.map((c) => (
            <span key={c} className="flex min-h-10 items-center gap-1 rounded-md bg-accent-soft px-3 text-accent-strong">{label(c)}<input type="hidden" name="nationalities" value={c} />
              {nats.length > 1 && <button type="button" aria-label={`Remove ${label(c)}`} className="-mr-2 flex size-9 items-center justify-center" onClick={() => setNats(nats.filter((x) => x !== c))}><Icon name="x" size={16} /></button>}</span>
          ))}
          <Select quiet title="Add a nationality" placeholder="Add another" value="" options={countries.filter((c) => !nats.includes(c.value))} onChange={(v) => setNats([...nats, v])} />
        </div>
      </fieldset>

      <div className="grid gap-x-4 gap-y-6 sm:grid-cols-2">
        <Labelled label="Country you live in">{(l) => <Select name="residence" title="Country you live in" labelledBy={l} options={countries} defaultValue={profile?.residence ?? "CM"} />}</Labelled>
        <Labelled label="Birth year" hint="Needed for age limits.">{(l) => <Select name="birth_year" title="Birth year" labelledBy={l} options={birthYears} defaultValue={String(profile?.birth_year ?? "")} />}</Labelled>
        <Labelled label="Highest finished education">{(l) => <Select name="highest_degree" title="Highest finished education" labelledBy={l} options={DEGREES} defaultValue={profile?.highest_degree ?? "high_school"} />}</Labelled>
        <Labelled label="Studying now?">{(l) => <Select name="enrolled_in" title="Studying now?" labelledBy={l} options={STUDYING} defaultValue={profile?.enrolled_in ?? ""} />}</Labelled>
        <Labelled label="Gender" hint="Only for posts open to women only.">{(l) => <Select name="gender" title="Gender" labelledBy={l} options={GENDERS} defaultValue={profile?.gender ?? ""} />}</Labelled>
        <Labelled label="Years of work experience">{(l) => (
          <div role="group" aria-labelledby={l} className="flex h-11 items-center rounded-md border border-line-strong">
            <button type="button" aria-label="One year less" disabled={years <= 0} onClick={() => setYears(years - 1)} className="flex h-full w-11 items-center justify-center text-ink-2 disabled:opacity-35"><Icon name="minus" size={18} /></button>
            <output className="flex-1 text-center tabular-nums">{years}</output><input type="hidden" name="experience_years" value={years} />
            <button type="button" aria-label="One year more" disabled={years >= 50} onClick={() => setYears(years + 1)} className="flex h-full w-11 items-center justify-center text-ink-2 disabled:opacity-35"><Icon name="plus" size={18} /></button>
          </div>)}</Labelled>
      </div>

      <Chips legend="Your fields" hint="Posts only for other fields go to Not for you. Choose none to see every field." name="fields" options={FIELD_LABELS} chosen={profile?.fields ?? []} />
      <Chips legend="Languages you can work in" name="languages" options={LANG_LABELS} chosen={profile?.languages ?? ["en", "fr"]} />
      <fieldset>
        <legend className="font-medium">Do you have…</legend>
        <label className="flex min-h-11 cursor-pointer items-center gap-3"><input type="checkbox" name="has_startup" defaultChecked={profile?.has_startup} />a startup or a team project</label>
        <label className="flex min-h-11 cursor-pointer items-center gap-3"><input type="checkbox" name="has_organization" defaultChecked={profile?.has_organization} /><span>a registered organisation (NGO, association, company)</span></label>
      </fieldset>
    </form>
  );
}

function Labelled({ label, hint, children }: { label: string; hint?: string; children: (id: string) => React.ReactNode }) {
  const id = useId();
  return <div><p id={id} className="mb-1.5 font-medium">{label}</p>{children(id)}{hint && <p className="mt-1 text-ink-2">{hint}</p>}</div>;
}

function Chips({ legend, hint, name, options, chosen }: { legend: string; hint?: string; name: string; options: Record<string, string>; chosen: string[] }) {
  return (
    <fieldset>
      <legend className="font-medium">{legend}</legend>
      {hint && <p className="text-pretty text-ink-2">{hint}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {Object.entries(options).map(([k, label]) => (
          <label key={k} className="flex min-h-10 cursor-pointer items-center rounded-md border border-line-strong px-3 transition-[background-color,border-color,color,transform] duration-150 select-none active:scale-[0.97] has-checked:border-accent has-checked:bg-accent-soft has-checked:text-accent-strong has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">
            <input type="checkbox" name={name} value={k} defaultChecked={chosen.includes(k)} className="sr-only" />{label}</label>
        ))}
      </div>
    </fieldset>
  );
}

function Remove({ onKeep }: { onKeep: () => void }) {
  const { pending } = useFormStatus();
  return <><button type="button" className="btn btn-quiet flex-1" onClick={onKeep} disabled={pending}>Keep it</button><button className="btn flex-1 bg-red text-bg" disabled={pending}>{pending ? "Deleting…" : "Yes, delete"}</button></>;
}

/** Pinned under the drawer, so saving never needs a scroll. */
function Footer({ profile, form }: { profile: Profile | null; form: string }) {
  const [asking, setAsking] = useState(false);
  if (asking && profile) {
    return <form action={deleteProfile} className="view-enter"><input type="hidden" name="id" value={profile.id} />
      <p className="mb-2">Delete {profile.name} with its saved and applied lists? This cannot be undone.</p><div className="flex gap-2"><Remove onKeep={() => setAsking(false)} /></div></form>;
  }
  return <div className="flex gap-2">{profile && <button type="button" className="btn btn-quiet text-red" onClick={() => setAsking(true)}><Icon name="trash" size={18} />Delete</button>}<button form={form} className="btn btn-main flex-1">Save profile</button></div>;
}
export default Object.assign(ProfileForm, { Footer });
