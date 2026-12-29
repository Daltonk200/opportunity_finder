import countryData from "./countries.json";

export type Region = { mode: "all" | "restricted"; include: string[]; exclude: string[] } | null;

export type Opportunity = {
  id: number;
  source: string;
  url: string;
  title: string;
  posted_at: string;
  summary: string | null;
  special?: string | null; // a hard condition no other field covers
  type: string | null;
  deadline: string | null;
  deadline_status: "date" | "rolling" | "unknown";
  deadlines: string[];
  min_age: number | null;
  max_age: number | null;
  nationality: Region;
  residence: Region;
  min_degree: string | null;
  enrolled_in: string[] | null;
  fields: string[] | null;
  applicant_type: string | null;
  women_only: boolean | null;
  min_experience: number | null;
  languages: string[] | null;
  funding: string | null;
  paid: boolean | null;
  app_fee: boolean | null;
  ielts_required: boolean | null;
  mode: string | null;
  host_country: string | null;
  title_years: number[];
  also_on: { source: string; url: string }[];
  ai_status: string;
};

export type Profile = {
  id: string;
  name: string;
  nationalities: string[];
  residence: string | null;
  birth_year: number | null;
  gender: string | null;
  highest_degree: string;
  enrolled_in: string | null;
  fields: string[];
  languages: string[];
  experience_years: number;
  has_organization: boolean;
  has_startup: boolean;
};

export type Verdict = "yes" | "check" | "no";

export type MatchResult = {
  verdict: Verdict;
  fails: string[];      // why you don't qualify
  unknowns: string[];   // what to check yourself
  notes: string[];      // good to know (IELTS, later round, ...)
  nextDeadline: string | null;
  daysLeft: number | null;
  hidden: string | null; // reason it should not be shown at all (expired / stale)
};

type C = { code: string; name: string; groups: string[] };
const COUNTRIES = countryData as C[];
const BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]));

export const GROUP_LABELS: Record<string, string> = {
  AFRICA: "Africa", SUB_SAHARAN_AFRICA: "Sub-Saharan Africa", NORTH_AFRICA: "North Africa",
  WEST_AFRICA: "West Africa", CENTRAL_AFRICA: "Central Africa", EAST_AFRICA: "East Africa",
  SOUTHERN_AFRICA: "Southern Africa", COMMONWEALTH: "Commonwealth countries", FRANCOPHONE: "Francophone countries",
  LDC: "Least developed countries", DEVELOPING: "Developing countries", HIGH_INCOME: "High-income countries",
  EU: "EU countries", ASIA: "Asia", EUROPE: "Europe", MIDDLE_EAST: "Middle East", LATIN_AMERICA: "Latin America",
  NORTH_AMERICA: "North America", OCEANIA: "Oceania",
};

export const DEGREE_LABELS: Record<string, string> = {
  none: "No degree", high_school: "High school", bachelor: "Bachelor's", masters: "Master's", phd: "PhD",
};
export const LEVEL_LABELS: Record<string, string> = {
  high_school: "high school", undergraduate: "undergraduate", masters: "Master's", phd: "PhD",
};
export const FIELD_LABELS: Record<string, string> = {
  tech: "Tech / IT / AI", medicine_health: "Medicine & health", science: "Science", engineering: "Engineering",
  business: "Business & finance", agriculture: "Agriculture", law_policy: "Law & policy",
  social_sciences: "Social sciences", education: "Education", arts_media: "Arts & creative",
  journalism: "Journalism & media", environment_climate: "Environment & climate", humanities: "Humanities",
};
export const LANG_LABELS: Record<string, string> = {
  en: "English", fr: "French", es: "Spanish", pt: "Portuguese", ar: "Arabic", de: "German", zh: "Chinese",
};
const NEEDS_LABELS: Record<string, string> = {
  high_school: "a high school certificate", bachelor: "a Bachelor's degree", masters: "a Master's degree", phd: "a PhD",
};
const DEGREE_RANK: Record<string, number> = { none: 0, high_school: 1, bachelor: 2, masters: 3, phd: 4 };

export function countryName(code: string): string {
  return BY_CODE.get(code)?.name ?? GROUP_LABELS[code] ?? code;
}

export function allCountries(): C[] {
  return COUNTRIES;
}

export function tokenCovers(token: string, country: string): boolean {
  if (token === country) return true;
  return BY_CODE.get(country)?.groups.includes(token) ?? false;
}

export function regionAllows(r: Region, country: string): boolean | null {
  if (!r) return null;
  const excluded = r.exclude.some((t) => tokenCovers(t, country));
  if (r.mode === "all") return !excluded;
  return r.include.some((t) => tokenCovers(t, country)) && !excluded;
}

export function describeRegion(r: Region): string {
  if (!r) return "not stated";
  const names = (xs: string[]) => xs.map(countryName).join(", ");
  if (r.mode === "all") return r.exclude.length ? `All countries except ${names(r.exclude)}` : "All countries";
  return names(r.include) + (r.exclude.length ? ` (except ${names(r.exclude)})` : "");
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
}

/** Today's date in Cameroon (YYYY-MM-DD). */
export function todayInDouala(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Douala" }).format(now);
}

export function match(o: Opportunity, p: Profile, today: string): MatchResult {
  const fails: string[] = [];
  const unknowns: string[] = [];
  const notes: string[] = [];
  const aiDone = o.ai_status === "done";

  // ---- dates
  const deadlines = [...new Set([...(o.deadlines ?? []), ...(o.deadline ? [o.deadline] : [])])].sort();
  const upcoming = deadlines.filter((d) => d >= today);
  let hidden: string | null = null;
  if (deadlines.length && !upcoming.length) hidden = "deadline passed";
  const thisYear = Number(today.slice(0, 4));
  if (!deadlines.length && o.title_years?.length && Math.max(...o.title_years) < thisYear) hidden = "old post";
  const nextDeadline = upcoming[0] ?? null;
  if (o.deadline && o.deadline < today && nextDeadline) {
    notes.push(`The main deadline (${o.deadline}) has passed; a later round closes ${nextDeadline}.`);
  }
  if (o.deadline_status === "rolling") notes.push("Rolling or unspecified deadline: apply early.");
  if (o.deadline_status === "unknown" && !deadlines.length) unknowns.push("No deadline found in the post");

  // ---- nationality / residence
  const nat = o.nationality;
  if (!nat) {
    unknowns.push("Eligible countries are not clear");
  } else {
    const ok = p.nationalities.some((c) => regionAllows(nat, c));
    if (!ok) fails.push(`Open to: ${describeRegion(nat)}`);
  }
  if (o.residence && p.residence) {
    if (!regionAllows(o.residence, p.residence)) fails.push(`Must live or be allowed to work in: ${describeRegion(o.residence)}`);
  }

  // ---- age
  if (o.min_age != null || o.max_age != null) {
    if (!p.birth_year) {
      unknowns.push(`Age limit ${o.min_age ?? ""}–${o.max_age ?? ""}: add your birth year to check`);
    } else {
      const refYear = Number((nextDeadline ?? today).slice(0, 4));
      const oldest = refYear - p.birth_year;     // if your birthday already passed that year
      const youngest = oldest - 1;
      const lo = o.min_age ?? 0;
      const hi = o.max_age ?? 200;
      if (youngest > hi || oldest < lo) {
        fails.push(o.max_age != null && youngest > hi ? `Age limit: ${o.max_age} or younger` : `Minimum age: ${o.min_age}`);
      } else if (oldest > hi || youngest < lo) {
        unknowns.push(`Age limit ${o.min_age ?? "–"} to ${o.max_age ?? "–"}: depends on your exact birthday`);
      }
    }
  }

  // ---- education
  // Before the AI has read a post, education is a keyword guess: warn, never hide.
  const education = aiDone ? fails : unknowns;
  const seems = aiDone ? "" : "Possibly: ";
  if (o.min_degree && DEGREE_RANK[o.min_degree] > (DEGREE_RANK[p.highest_degree] ?? 0)) {
    education.push(`${seems}needs ${NEEDS_LABELS[o.min_degree]}`);
  }
  if (o.enrolled_in?.length && (!p.enrolled_in || !o.enrolled_in.includes(p.enrolled_in))) {
    education.push(`${seems}for current ${o.enrolled_in.map((l) => LEVEL_LABELS[l] ?? l).join(" or ")} students`);
  }
  // Rules alone never see the field or subtle conditions, so such a post can't be a "yes" yet.
  if (!aiDone) unknowns.push("Not fully read yet: check the education and field requirements");

  // ---- field
  if (o.fields?.length && !o.fields.includes("any") && p.fields.length) {
    if (!o.fields.some((f) => p.fields.includes(f))) {
      fails.push(`For: ${o.fields.map((f) => FIELD_LABELS[f] ?? f).join(", ")}`);
    }
  }

  // ---- who applies
  if (o.special) unknowns.push(o.special);
  if (o.applicant_type === "organization" && !p.has_organization) fails.push("Only organisations can apply");
  if (o.applicant_type === "team_or_startup" && !p.has_startup && !p.has_organization) {
    fails.push("For startups or teams");
  }
  if (o.women_only && !p.gender) unknowns.push("Women only: add your gender to your profile, or check yourself");
  else if (o.women_only && p.gender !== "female") fails.push("Women only");
  if (o.min_experience && o.min_experience > (p.experience_years ?? 0)) {
    fails.push(`Needs ${o.min_experience}+ years of work experience`);
  }
  const langs = (o.languages ?? []).filter((l) => l.length === 2);
  if (langs.length && !langs.some((l) => p.languages.includes(l))) {
    fails.push(`Language: ${langs.map((l) => LANG_LABELS[l] ?? l.toUpperCase()).join(" or ")}`);
  }

  // ---- good to know
  if (o.ielts_required) notes.push("Asks for IELTS/TOEFL (or another English test).");
  if (o.app_fee) notes.push("Charges an application fee.");

  const verdict: Verdict = fails.length ? "no" : unknowns.some((u) => !u.startsWith("No deadline")) ? "check" : "yes";
  return {
    verdict, fails, unknowns, notes, nextDeadline,
    daysLeft: nextDeadline ? daysBetween(today, nextDeadline) : null,
    hidden,
  };
}
