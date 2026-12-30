import type { Metadata } from "next";
import Feedback from "@/components/Feedback";
import { TICKET_COLUMNS, type Reply, type Ticket } from "@/lib/feedback";
import { session } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Feedback" };

export default async function FeedbackPage() {
  const { db, user, profile } = await session();
  // The database only returns what this person may see (supabase/migrations/…_feedback.sql).
  const [tickets, replies, shots, votes, admin] = await Promise.all([
    db.from("tickets").select(TICKET_COLUMNS).order("updated_at", { ascending: false }).limit(500),
    db.from("ticket_replies").select("id,ticket_id,author_name,from_team,body,created_at").order("id", { ascending: false }).limit(1000),
    db.from("ticket_shots").select("id,ticket_id").order("position"),
    db.from("ticket_votes").select("ticket_id"), db.rpc("is_admin"),
  ]);
  const failed = [tickets, replies, shots, votes, admin].find((r) => r.error)?.error;
  if (failed) throw new Error(failed.message);
  const voted = new Set((votes.data ?? []).map((v) => v.ticket_id as number));
  return (
    <Feedback admin={admin.data === true} me={profile?.name ?? ""}
      tickets={(tickets.data as unknown as Ticket[]).map((t) => ({
        ...t, mine: t.owner === user.id, voted: voted.has(t.id),
        shots: (shots.data ?? []).filter((s) => s.ticket_id === t.id).map((s) => s.id as string),
        replies: ((replies.data ?? []) as Reply[]).filter((r) => r.ticket_id === t.id).reverse(),
      }))} />
  );
}
