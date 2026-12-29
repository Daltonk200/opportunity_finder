"use client";

import { useEffect, useState } from "react";
import { countryName, DEGREE_LABELS, FIELD_LABELS, LEVEL_LABELS, type Profile } from "@/lib/match";
import ProfileForm from "./ProfileForm";
import Shell, { Avatar } from "./Shell";
import { Drawer } from "./ui/Drawer";
import { Art, Icon } from "./ui/Icon";
import type { Option } from "./ui/Select";

export default function Profiles({ profiles, currentId, email, start, countries }: { profiles: Profile[]; currentId: string | null; email: string; start: string | null; countries: Option[] }) {
  const [open, setOpen] = useState<string | null>(start); // a profile id, "new" or closed
  const [shown, setShown] = useState(start); // what the drawer shows while it slides out
  useEffect(() => { setOpen(start); if (start) setShown(start); }, [start]);
  const show = (key: string) => { setShown(key); setOpen(key); };
  const close = () => { setOpen(null); window.history.replaceState(null, "", "/profiles"); };
  const editing = profiles.find((p) => p.id === shown) ?? null;

  if (!profiles.length) {
    return (
      <Shell profile={null} profiles={[]} email={email} active="profiles">
        <main className="page-in mx-auto max-w-2xl px-4 pt-4 pb-10 sm:px-6 lg:pt-8">
          <section className="relative overflow-hidden rounded-lg bg-panel px-4 py-6 sm:px-7 sm:py-8">
            <div className="max-w-sm pr-28 sm:pr-10"><h1 className="text-[1.5rem] leading-tight font-bold tracking-[-0.015em] sm:text-[1.875rem]">Tell us about you</h1>
              <p className="mt-2 text-pretty">Once is enough. After that you only see what you can apply for.</p></div>
            <Art name="hello" className="absolute right-1 bottom-0 w-32 sm:right-5 sm:w-52" />
          </section>
          <div className="mt-6"><ProfileForm profile={null} countries={countries} id="first" /><button form="first" className="btn btn-main mt-8 min-h-12 w-full sm:w-auto">Show my opportunities</button></div>
        </main>
      </Shell>
    );
  }
  return (
    <Shell profile={profiles.find((p) => p.id === currentId) ?? profiles[0]} profiles={profiles} email={email} active="profiles">
      <main className="page-in mx-auto max-w-3xl px-4 pt-4 pb-24 sm:px-6 lg:pt-8">
        <section className="relative overflow-hidden rounded-lg bg-panel px-4 py-6 sm:px-7 sm:py-8">
          <div className="max-w-md pr-28 sm:pr-16"><h1 className="text-[1.5rem] leading-tight font-bold tracking-[-0.015em] sm:text-[1.875rem]">Profiles</h1>
            <p className="mt-2 text-pretty">One for you, one for a younger brother or sister. Each has its own lists.</p></div>
          <Art name="friends" className="absolute right-1 bottom-0 w-32 sm:right-5 sm:w-52" />
        </section>
        <ul className="mt-6 border-t border-line">
          {profiles.map((p) => (
            <li key={p.id} className="hoverable relative -mx-2 flex items-center gap-3 rounded-md border-b border-line px-2 py-4 transition-colors duration-150">
              <Avatar name={p.name} size={44} />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 font-semibold"><button type="button" onClick={() => show(p.id)} className="truncate text-left after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:rounded-md focus-visible:after:outline-2 focus-visible:after:outline-accent">{p.name}</button>
                  {p.id === currentId && <span className="tag bg-accent-soft font-normal text-accent-strong">In use</span>}</p>
                <p className="text-ink-2">{[p.nationalities.map(countryName).join(", "), p.birth_year && `born ${p.birth_year}`, DEGREE_LABELS[p.highest_degree],
                  p.enrolled_in && `studying (${LEVEL_LABELS[p.enrolled_in]})`, p.fields.length ? p.fields.map((f) => FIELD_LABELS[f] ?? f).join(", ") : "all fields"].filter(Boolean).join(" · ")}</p>
              </div>
              <Icon name="pencil" size={18} className="mr-1 text-ink-2" />
            </li>
          ))}
        </ul>
        <button type="button" className="btn btn-main mt-5 max-sm:w-full" onClick={() => show("new")}><Icon name="plus" size={18} />Add a profile</button>
      </main>
      <Drawer open={open !== null} onClose={close} title={shown === "new" ? "New profile" : `Edit ${editing?.name ?? "profile"}`} footer={<ProfileForm.Footer key={shown} profile={editing} form="profile" />}>
        <ProfileForm key={shown} profile={editing} countries={countries} id="profile" />
      </Drawer>
    </Shell>
  );
}
