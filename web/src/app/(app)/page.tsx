import { redirect } from "next/navigation";
import { Suspense } from "react";
import Feed, { type Item } from "@/components/Feed";
import { Loading } from "@/components/Loading";
import type { Report } from "@/lib/feedback";
import { aiState } from "@/lib/ai";
import { match, todayInDouala, type Opportunity } from "@/lib/match";
import { session } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function Home() {
  if (!(await session()).profile) redirect("/profiles?new=1");
  return <Suspense fallback={<Loading />}><List /></Suspense>; // the menu shows first, then the posts
}

async function List() {
  const { db: supabase, user, profile: chosen } = await session();
  const profile = chosen!;

  // The view already drops expired posts, duplicates and guides. Page through in chunks of 1000.
  const posts = async () => {
    const opps: Opportunity[] = [];
    for (let from = 0; from < 20000; from += 1000) {
      const { data, error } = await supabase.from("active_opportunities").select("*")
        .order("posted_at", { ascending: false }).order("id").range(from, from + 999);
      if (error) throw new Error(error.message);
      opps.push(...(data as Opportunity[]));
      if (data.length < 1000) break;
    }
    return opps;
  };
  const [opps, inter, ai, sites, told] = await Promise.all([
    posts(), supabase.from("interactions").select("opportunity_id,status").eq("profile_id", profile.id), aiState(supabase), supabase.from("site_stats").select("key,name"),
    supabase.from("tickets").select("id,opportunity_id,reason,body").eq("kind", "match").eq("profile_id", profile.id).eq("owner", user.id).not("opportunity_id", "is", null),
  ]);
  if (inter.error) throw new Error(inter.error.message);
  if (sites.error) throw new Error(sites.error.message);
  if (told.error) throw new Error(told.error.message);
  const status = new Map(inter.data.map((i) => [i.opportunity_id as number, i.status as Item["status"]]));

  const today = todayInDouala();
  const items: Item[] = [];
  for (const o of opps) {
    const m = match(o, profile, today);
    if (!m.hidden) items.push({ o, m, status: status.get(o.id) ?? null });
  }
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Africa/Douala" }).format(now));

  return (
    <Feed
      key={profile.id}
      items={items}
      profile={{ id: profile.id, name: profile.name }}
      greeting={hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"}
      dateLine={now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Douala" })}
      ai={ai}
      reports={Object.fromEntries(told.data.map((t) => [t.opportunity_id as number, { id: t.id, reason: t.reason, note: t.body } as Report]))}
      sites={Object.fromEntries(sites.data.map((s) => [s.key as string, s.name as string]))}
    />
  );
}
