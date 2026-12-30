import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { TICKET_COLUMNS, type Reply, type Ticket, type TicketRow } from "./feedback";

/** Tickets with their answers, screenshots and votes. `all` is for the team; the database gives nobody else more than their own and the ideas. */
export async function loadTickets(db: SupabaseClient, me: string, all: boolean): Promise<TicketRow[]> {
  let q = db.from("tickets").select(TICKET_COLUMNS).order("updated_at", { ascending: false }).limit(500);
  if (!all) q = q.or(`kind.eq.idea,owner.eq.${me}`);
  const [tickets, replies, shots, votes] = await Promise.all([
    q, db.from("ticket_replies").select("id,ticket_id,author_name,from_team,body,created_at").order("id", { ascending: false }).limit(1000),
    db.from("ticket_shots").select("id,ticket_id").order("position"), db.from("ticket_votes").select("ticket_id"),
  ]);
  const failed = [tickets, replies, shots, votes].find((r) => r.error)?.error;
  if (failed) throw new Error(failed.message);
  const voted = new Set((votes.data ?? []).map((v) => v.ticket_id as number));
  return (tickets.data as unknown as Ticket[]).map((t) => ({
    ...t, mine: t.owner === me, voted: voted.has(t.id),
    shots: (shots.data ?? []).filter((s) => s.ticket_id === t.id).map((s) => s.id as string),
    replies: ((replies.data ?? []) as Reply[]).filter((r) => r.ticket_id === t.id).reverse(),
  }));
}
