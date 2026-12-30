import type { Metadata } from "next";
import AiKeys, { type KeyRow } from "@/components/AiKeys";
import { session } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "AI keys" };

export default async function AiPage() {
  const { db, user } = await session();
  const now = new Date();
  const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
  const [keys, usage] = await Promise.all([
    db.from("ai_keys").select("id,provider,model,hint,monthly_budget,enabled,problem").order("created_at"),
    db.from("ai_key_usage").select("provider,cost_usd,posts").eq("month", month),
  ]);
  const failed = keys.error ?? usage.error;
  if (failed) throw new Error(failed.message);
  const used = new Map((usage.data ?? []).map((u) => [u.provider as string, u]));
  return (
    <AiKeys userId={user.id}
      keys={(keys.data ?? []).map((k) => ({ ...k, monthly_budget: Number(k.monthly_budget), spent: Number(used.get(k.provider)?.cost_usd ?? 0), posts: used.get(k.provider)?.posts ?? 0 })) as KeyRow[]} />
  );
}
