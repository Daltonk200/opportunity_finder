import type { Metadata } from "next";
import Profiles from "@/components/Profiles";
import { allCountries } from "@/lib/match";
import { session } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Profiles" };

export default async function ProfilesPage() {
  const { profiles, profile } = await session();
  return (
    <Profiles profiles={profiles} currentId={profile?.id ?? null}
      countries={allCountries().map((c) => ({ value: c.code, label: c.name }))} />
  );
}
