import { NextResponse, type NextRequest } from "next/server";
import { SITE_COLUMNS, type Site } from "@/lib/sites";
import { supabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
const STALE_MS = 3 * 60_000;

/** How far the check of one link is. */
export async function GET(request: NextRequest) {
  const db = await supabaseServer();
  const id = Number(request.nextUrl.searchParams.get("id"));
  const { data, error } = await db.from("sites").select(SITE_COLUMNS).eq("id", id).maybeSingle();
  if (error || !data) return NextResponse.json({ error: error?.message ?? "This link is gone." }, { status: error ? 500 : 404 });
  let site = data as unknown as Site;
  if (site.status === "checking" && Date.now() - Date.parse(site.updated_at) > STALE_MS) {
    site = { ...site, status: "refused", problem: { code: "crashed", title: "The check stopped halfway", fix: "The computer may have slept or restarted. Add the link again." } };
  }
  const { count } = site.status === "active" && !site.step ? await countPosts(db, id) : { count: 0 };
  return NextResponse.json({ site, posts: count ?? 0 });
}

async function countPosts(db: Awaited<ReturnType<typeof supabaseServer>>, id: number) {
  const { data } = await db.from("site_stats").select("posts").eq("id", id).maybeSingle();
  return { count: (data?.posts as number) ?? 0 };
}
