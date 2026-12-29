import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import AiKeys, { type KeyRow } from "@/components/AiKeys";
import { supabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "AI keys" };

export default async function AiPage() {
  const db = await supabaseServer();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login");
  const now = new Date();
  const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
  const [keys, usage, profiles, jar] = await Promise.all([
    db.from("ai_keys").select("id,provider,model,hint,monthly_budget,enabled,problem").order("created_at"),
    db.from("ai_key_usage").select("provider,cost_usd,posts").eq("month", month), db.from("profiles").select("id,name").order("created_at"), cookies(),
  ]);
  const failed = keys.error ?? usage.error ?? profiles.error;
  if (failed) throw new Error(failed.message);
  const used = new Map((usage.data ?? []).map((u) => [u.provider as string, u]));
  const people = (profiles.data ?? []) as { id: string; name: string }[];
  return (
    <AiKeys userId={user.id} email={user.email ?? ""} profiles={people} profile={people.find((p) => p.id === jar.get("profile")?.value) ?? people[0] ?? null}
      keys={(keys.data ?? []).map((k) => ({ ...k, monthly_budget: Number(k.monthly_budget), spent: Number(used.get(k.provider)?.cost_usd ?? 0), posts: used.get(k.provider)?.posts ?? 0 })) as KeyRow[]} />
  );
}
