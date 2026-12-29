import { NextResponse } from "next/server";
import { aiState, startReader } from "@/lib/ai";
import { supabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

async function handle(start: boolean) {
  const db = await supabaseServer();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  try {
    const state = await aiState(db);
    if (start && state.run?.status !== "running") {
      const error = await startReader();
      if (error) return NextResponse.json({ error }, { status: 500 });
    }
    return NextResponse.json(state);
  } catch (e) {
    return NextResponse.json({ error: `The AI status could not be loaded: ${(e as Error).message}` }, { status: 500 });
  }
}
export const GET = () => handle(false);
export const POST = () => handle(true);
