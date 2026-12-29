import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import Sites from "@/components/Sites";
import { canStart } from "@/lib/ai";
import { SITE_COLUMNS, type Site } from "@/lib/sites";
import { supabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sites" };

export default async function SitesPage() {
  const db = await supabaseServer();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login");
  const [sites, stats, profiles, jar] = await Promise.all([
    db.from("sites").select(SITE_COLUMNS).neq("status", "removed").order("is_default", { ascending: false }).order("id"),
    db.from("site_stats").select("id,posts,newest"), db.from("profiles").select("id,name").order("created_at"), cookies(),
  ]);
  const failed = sites.error ?? stats.error ?? profiles.error;
  if (failed) throw new Error(failed.message);
  const numbers = new Map((stats.data ?? []).map((s) => [s.id as number, s]));
  const people = (profiles.data ?? []) as { id: string; name: string }[];
  return (
    <Sites online={!canStart()} email={user.email ?? ""} profiles={people} profile={people.find((p) => p.id === jar.get("profile")?.value) ?? people[0] ?? null}
      sites={(sites.data as unknown as Site[]).map((s) => ({ ...s, posts: numbers.get(s.id)?.posts ?? 0, newest: numbers.get(s.id)?.newest ?? null, mine: s.added_by === user.id }))} />
  );
}
