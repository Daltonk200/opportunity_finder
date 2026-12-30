"use client";

import type { ReactNode } from "react";
import { countryName, DEGREE_LABELS, describeRegion, FIELD_LABELS, LANG_LABELS, LEVEL_LABELS } from "@/lib/match";
import type { Item, Status } from "./Feed";
import { Icon, type IconName } from "./ui/Icon";

export const FUNDING: Record<string, string> = { full: "Fully funded", partial: "Partly funded", paid: "Paid", none: "Not funded" };
export const typeName = (t: string) => t[0].toUpperCase() + t.slice(1);
const WHO: Record<string, string> = { organization: "Organisations", team_or_startup: "Startups or teams", individual: "Individuals" };

function Detail({ item: { o, m }, sites, wrong }: { item: Item; sites: Record<string, string>; wrong: ReactNode }) {
  const read = o.ai_status === "done";
  const closes = m.nextDeadline
    ? `${new Date(`${m.nextDeadline}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })} (${m.daysLeft === 0 ? "today" : m.daysLeft === 1 ? "tomorrow" : `in ${m.daysLeft} days`})`
    : o.deadline_status === "rolling" ? "No fixed date, apply early" : "Not found in the post";
  const age = o.min_age != null && o.max_age != null ? `${o.min_age} to ${o.max_age}` : o.max_age != null ? `Up to ${o.max_age}` : o.min_age != null ? `From ${o.min_age}` : null;
  const education = [o.min_degree && (o.min_degree === "none" ? "No degree needed" : `${DEGREE_LABELS[o.min_degree]} or higher`),
    o.enrolled_in?.length && `Studying now: ${o.enrolled_in.map((l) => LEVEL_LABELS[l] ?? l).join(" or ")}`].filter(Boolean).join(". ");
  const facts: [string, string | null | undefined][] = [
    ["Closes", closes],
    ["Open to", o.nationality ? describeRegion(o.nationality) : "Not clear from the post"],
    ["Live or work in", o.residence ? describeRegion(o.residence) : null],
    ["Age", age],
    ["Education", education || (read ? "No requirement stated" : "Not read yet")],
    ["Field", o.fields?.length ? (o.fields.includes("any") ? "Any field" : o.fields.map((x) => FIELD_LABELS[x] ?? x).join(", ")) : read ? null : "Not read yet"],
    ["Who applies", o.applicant_type ? WHO[o.applicant_type] : null],
    ["Experience", o.min_experience ? `${o.min_experience}+ years` : null],
    ["Language", read && o.languages?.length ? o.languages.map((l) => LANG_LABELS[l] ?? l.toUpperCase()).join(" or ") : null],
    ["Where", [o.mode === "online" ? "Online" : o.mode === "hybrid" ? "Partly online" : null, o.host_country && countryName(o.host_country)].filter(Boolean).join(", ")],
    ["Found on", [o.source, ...o.also_on.map((a) => a.source)].map((s) => sites[s] ?? "A removed site").join(", ")],
  ];
  const points: [string[], IconName, string][] = [[m.fails, "noCircle", "text-red"], [m.unknowns, "ask", "text-amber"], [m.notes, "info", "text-ink-2"]];
  const verdict = m.verdict === "yes" ? ["Everything fits your profile", "bg-green-bg"] : m.verdict === "no" ? ["Not for this profile", "bg-red-bg"] : ["Check before you apply", "bg-amber-bg"];
  return (
    <>
      <div className="flex min-h-7 flex-wrap gap-1.5 pt-0.5 pr-12">
        {o.type && <span className="tag bg-panel">{typeName(o.type)}</span>}
        {o.funding && <span className={`tag ${o.funding === "full" || o.funding === "paid" ? "bg-green-bg text-green" : "bg-panel"}`}>{FUNDING[o.funding]}</span>}
        {o.women_only && <span className="tag bg-blue-bg text-blue">Women only</span>}
      </div>
      <p aria-hidden className="mt-2 text-[1.375rem] leading-snug font-bold tracking-[-0.01em] text-pretty [overflow-wrap:anywhere]">{o.title}</p>
      {o.summary && <p className="mt-2 text-pretty">{o.summary}</p>}
      <section className={`mt-5 rounded-lg px-4 py-3 ${verdict[1]}`}>
        <h3 className="font-semibold">{verdict[0]}</h3>
        <ul className="mt-1 space-y-1">
          {points.flatMap(([xs, icon, color]) => xs.map((x) => <li key={x} className="flex gap-2"><Icon name={icon} size={18} className={`mt-[3px] ${color}`} /><span>{x[0].toUpperCase() + x.slice(1)}</span></li>))}
        </ul>
      </section>
      {wrong}
      <dl className="mt-3">
        {facts.filter(([, v]) => v).map(([k, v]) => <div key={k} className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3 border-b border-line py-2.5"><dt className="text-ink-2">{k}</dt><dd className="[overflow-wrap:anywhere]">{v}</dd></div>)}
      </dl>
    </>
  );
}

function Actions({ item: { o }, status, onStatus }: { item: Item; status: Status; onStatus: (id: number, s: Status) => void }) {
  const button = (key: Exclude<Status, null>, icon: IconName, label: string, on: string) => (
    <button type="button" aria-pressed={status === key} onClick={() => onStatus(o.id, status === key ? null : key)}
      className={`btn btn-quiet flex-1 px-2 ${status === key ? "border-accent text-accent" : ""}`}><Icon name={icon} size={18} fill={key === "saved" && status === key} />{status === key ? on : label}</button>
  );
  return (
    <div className="space-y-2">
      <a href={/^https?:/.test(o.url) ? o.url : undefined} target="_blank" rel="noopener noreferrer" className="btn btn-main w-full">Read the post and apply<Icon name="open" size={18} /></a>
      <div className="flex gap-2">{button("saved", "bookmark", "Save", "Saved")}{button("applied", "sent", "I applied", "Applied")}{button("dismissed", "eyeOff", "Hide", "Unhide")}</div>
    </div>
  );
}
export default Object.assign(Detail, { Actions });
