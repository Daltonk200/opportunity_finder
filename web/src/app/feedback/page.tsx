import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import Feedback from "@/components/Feedback";
import { TICKET_COLUMNS, type Reply, type Ticket } from "@/lib/feedback";
import { supabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Feedback" };

export default async function FeedbackPage() {
  const db = await supabaseServer();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login");
  // The database only returns what this person may see (supabase/migrations/…_feedback.sql).
  const [tickets, replies, shots, votes, admin, profiles, jar] = await Promise.all([
    db.from("tickets").select(TICKET_COLUMNS).order("updated_at", { ascending: false }).limit(500),
    db.from("ticket_replies").select("id,ticket_id,author_name,from_team,body,created_at").order("id", { ascending: false }).limit(1000),
    db.from("ticket_shots").select("id,ticket_id").order("position"),
    db.from("ticket_votes").select("ticket_id"), db.rpc("is_admin"), db.from("profiles").select("id,name").order("created_at"), cookies(),
  ]);
  const failed = [tickets, replies, shots, votes, admin, profiles].find((r) => r.error)?.error;
  if (failed) throw new Error(failed.message);
  const voted = new Set((votes.data ?? []).map((v) => v.ticket_id as number));
  const people = (profiles.data ?? []) as { id: string; name: string }[];
  return (
    <Feedback admin={admin.data === true} email={user.email ?? ""} profiles={people} profile={people.find((p) => p.id === jar.get("profile")?.value) ?? people[0] ?? null}
      tickets={(tickets.data as unknown as Ticket[]).map((t) => ({
        ...t, mine: t.owner === user.id, voted: voted.has(t.id),
        shots: (shots.data ?? []).filter((s) => s.ticket_id === t.id).map((s) => s.id as string),
        replies: ((replies.data ?? []) as Reply[]).filter((r) => r.ticket_id === t.id).reverse(),
      }))} />
  );
}
