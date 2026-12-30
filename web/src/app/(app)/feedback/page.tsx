import type { Metadata } from "next";
import Feedback from "@/components/Feedback";
import { session } from "@/lib/session";
import { loadTickets } from "@/lib/tickets";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Feedback" };

export default async function FeedbackPage() {
  const { db, user, profile } = await session();
  return <Feedback me={profile?.name ?? ""} tickets={await loadTickets(db, user.id, false)} />;
}
