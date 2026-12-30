import type { Metadata } from "next";
import Sites from "@/components/Sites";
import { canStart } from "@/lib/ai";
import { SITE_COLUMNS, type Site } from "@/lib/sites";
import { session } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sites" };

export default async function SitesPage() {
  const { db, user, profile } = await session();
  const [sites, stats] = await Promise.all([
    db.from("sites").select(SITE_COLUMNS).neq("status", "removed").order("is_default", { ascending: false }).order("id"),
    db.from("site_stats").select("id,posts,newest"),
  ]);
  const failed = sites.error ?? stats.error;
  if (failed) throw new Error(failed.message);
  const numbers = new Map((stats.data ?? []).map((s) => [s.id as number, s]));
  return (
    <Sites online={!canStart()} me={profile?.name ?? ""}
      sites={(sites.data as unknown as Site[]).map((s) => ({ ...s, posts: numbers.get(s.id)?.posts ?? 0, newest: numbers.get(s.id)?.newest ?? null, mine: s.added_by === user.id }))} />
  );
}
