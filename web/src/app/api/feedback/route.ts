import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** The numbers in the menu: tickets with an answer for this person and, only for admins, tickets that wait for the team. */
export async function GET() {
  const db = await supabaseServer();
  const [unread, admin] = await Promise.all([db.rpc("unread_tickets"), db.rpc("admin_state")]);
  return NextResponse.json({ unread: unread.error ? 0 : unread.data, ...(admin.data && { team: admin.data.waiting }) });
}
