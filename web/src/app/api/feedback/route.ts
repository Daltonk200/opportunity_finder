import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** How many tickets have something new for this person (the number in the menu). */
export async function GET() {
  const { data, error } = await (await supabaseServer()).rpc("unread_tickets");
  return NextResponse.json({ unread: error ? 0 : data });
}
