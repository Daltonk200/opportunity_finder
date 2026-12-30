import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { Profile } from "./match";
import { supabaseServer } from "./supabase/server";

/** Who is signed in, their profiles and the one in use. The menu and the page share one answer per request. */
export const session = cache(async () => {
  const db = await supabaseServer();
  // Both at once: without a valid sign-in the database returns no profiles anyway.
  const [{ data: { user } }, { data, error }, jar] = await Promise.all([db.auth.getUser(), db.from("profiles").select("*").order("created_at"), cookies()]);
  if (!user) redirect("/login");
  if (error) throw new Error(error.message);
  const profiles = data as Profile[];
  const wanted = jar.get("profile")?.value;
  return { db, user, profiles, profile: profiles.find((p) => p.id === wanted) ?? profiles[0] ?? null };
});
