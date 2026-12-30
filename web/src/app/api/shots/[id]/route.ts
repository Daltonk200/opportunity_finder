import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

/** One screenshot. The database refuses it to people who may not see its ticket. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { data } = /^[0-9a-f-]{36}$/.test(id) ? await (await supabaseServer()).from("ticket_shots").select("data").eq("id", id).maybeSingle() : { data: null };
  if (!data) return NextResponse.json({ error: "This picture does not exist." }, { status: 404 });
  return new NextResponse(Buffer.from(String(data.data).slice(2), "hex"), { headers: {
    "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox", "Cache-Control": "private, max-age=86400, immutable",
  } });
}
