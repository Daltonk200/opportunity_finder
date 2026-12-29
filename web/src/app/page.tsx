import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import Feed, { type Item } from "@/components/Feed";
import type { ListKey } from "@/components/Shell";
import { aiState } from "@/lib/ai";
import { match, todayInDouala, type Opportunity, type Profile } from "@/lib/match";
import { supabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
const LISTS = ["yes", "check", "no", "saved", "applied", "dismissed"];

export default async function Home({ searchParams }: { searchParams: Promise<{ list?: string }> }) {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profiles, error: profileError } = await supabase.from("profiles").select("*").order("created_at");
  if (profileError) throw new Error(profileError.message);
  if (!profiles.length) redirect("/profiles?new=1");
  const wanted = (await cookies()).get("profile")?.value;
  const profile = (profiles.find((p) => p.id === wanted) ?? profiles[0]) as Profile;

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
  const [opps, inter, ai, sites, sp] = await Promise.all([
    posts(), supabase.from("interactions").select("opportunity_id,status").eq("profile_id", profile.id), aiState(supabase), supabase.from("site_stats").select("key,name"), searchParams,
  ]);
  if (inter.error) throw new Error(inter.error.message);
  if (sites.error) throw new Error(sites.error.message);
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
      profiles={profiles.map((p) => ({ id: p.id as string, name: p.name as string }))}
      email={user.email ?? ""}
      greeting={hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"}
      dateLine={now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Douala" })}
      ai={ai}
      sites={Object.fromEntries(sites.data.map((s) => [s.key as string, s.name as string]))}
      initialList={(LISTS.includes(sp.list ?? "") ? sp.list : "yes") as ListKey}
    />
  );
}
