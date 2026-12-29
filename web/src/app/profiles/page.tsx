import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import Profiles from "@/components/Profiles";
import { allCountries, type Profile } from "@/lib/match";
import { supabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function ProfilesPage({ searchParams }: { searchParams: Promise<{ edit?: string; new?: string }> }) {
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data, error } = await supabase.from("profiles").select("*").order("created_at");
  if (error) throw new Error(error.message);
  const profiles = data as Profile[];
  const wanted = (await cookies()).get("profile")?.value;
  return (
    <Profiles profiles={profiles} currentId={(profiles.find((p) => p.id === wanted) ?? profiles[0])?.id ?? null} email={user.email ?? ""}
      start={sp.new ? "new" : profiles.some((p) => p.id === sp.edit) ? sp.edit! : null}
      countries={allCountries().map((c) => ({ value: c.code, label: c.name }))} />
  );
}
