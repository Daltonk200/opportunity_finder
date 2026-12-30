"use server";

import { revalidatePath } from "next/cache";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { canStart, startReader } from "@/lib/ai";
import { isProvider } from "@/lib/providers";
import { supabaseServer } from "@/lib/supabase/server";

/** Everything the browser remembers is loaded again. Also keeps one person's pages from the next one on a shared phone. */
const forget = () => revalidatePath("/", "layout");

export type AuthState = { error?: string; message?: string };

/** Turns a sign-in error into words that say what to do. */
function clear(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("invalid login")) return "Email or password is wrong. Check both, or create an account.";
  if (m.includes("banned")) return "This account is blocked. Ask the person who shared this app with you.";
  if (m.includes("already registered")) return "This email already has an account. Sign in instead.";
  if (m.includes("not confirmed")) return "Confirm your email first: open the link we sent you.";
  if (m.includes("rate limit")) return "Too many tries. Wait a few minutes and try again.";
  if (m.includes("fetch failed") || m.includes("econnrefused") || !message || message === "{}")
    return "The sign-in service is not running. On your own computer, run “supabase start” in the project folder.";
  return message;
}

export async function signIn(_: AuthState, form: FormData): Promise<AuthState> {
  const supabase = await supabaseServer();
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  const mode = String(form.get("mode") ?? "signin");
  if (!email || password.length < 6) return { error: "Enter your email and a password of at least 6 characters." };
  if (mode === "signup") {
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) return { error: clear(error.message) };
    if (!data.session) return { message: "Check your email to confirm your account, then sign in." };
  } else {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { error: clear(error.message) };
  }
  forget();
  redirect("/");
}

/** A client without cookies, so the link in the email also works on another phone or browser. */
const mailClient = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
  auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

/** Emails a link that opens /reset. The answer is the same whether or not the account exists. */
export async function sendReset(_: AuthState, form: FormData): Promise<AuthState> {
  const email = String(form.get("email") ?? "").trim();
  if (!email) return { error: "Enter the email of your account." };
  const { error } = await mailClient().auth.resetPasswordForEmail(email, { redirectTo: `${(await headers()).get("origin")}/reset` });
  if (error) {
    if (error.code === "over_email_send_rate_limit") return { error: "An email was sent a moment ago, or too many were sent. Look in your inbox and spam, or try again in an hour." };
    if (error.code === "email_address_not_authorized") return { error: "We can't send emails to this address yet. Ask the person who shared this app with you to reset your password." };
    if (/sending .*email/i.test(error.message)) return { error: "The email could not be sent. Try again later." };
    return { error: clear(error.message) };
  }
  return { message: `If ${email} has an account, a link is on its way. It works for one hour. Look in spam too.` };
}

export type ResetState = { error?: string; expired?: boolean; code?: boolean };

export async function saveNewPassword(_: ResetState, form: FormData): Promise<ResetState> {
  const password = String(form.get("password") ?? "");
  if (password.length < 6) return { error: "Use at least 6 characters." };
  const db = mailClient();
  const { data, error: linkError } = await db.auth.setSession({ access_token: String(form.get("access") ?? ""), refresh_token: String(form.get("refresh") ?? "") });
  if (linkError || !data.user?.email) return { expired: true };
  // An account with a phone code (admins) needs it here too, so a stolen mailbox alone cannot take it over.
  const lock = data.user.factors?.find((f) => f.factor_type === "totp" && f.status === "verified");
  if (lock) {
    const code = String(form.get("code") ?? "").replace(/\D/g, "");
    if (!code) return { code: true };
    const { error: wrong } = await db.auth.mfa.challengeAndVerify({ factorId: lock.id, code });
    if (wrong) return { code: true, error: wrong.status === 429 ? "Too many tries. Wait a few minutes." : "This code is not right. Try the next one." };
  }
  const { error } = await db.auth.updateUser({ password });
  if (error) {
    if (error.code === "same_password") return { code: !!lock, error: "This is already your password. You can sign in with it, or choose another one." };
    return { error: clear(error.message) };
  }
  await db.auth.signOut({ scope: "global" }); // whoever knew the old password is signed out everywhere
  const { error: signInError } = await (await supabaseServer()).auth.signInWithPassword({ email: data.user.email, password });
  forget();
  redirect(signInError ? "/login" : "/");
}

export async function signOut() {
  const supabase = await supabaseServer();
  await supabase.auth.signOut();
  forget();
  redirect("/login");
}

export async function chooseProfile(id: string) {
  (await cookies()).set("profile", id, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  forget();
}

const list = (form: FormData, key: string) => form.getAll(key).map(String).filter(Boolean);

export async function saveProfile(_: { error?: string }, form: FormData): Promise<{ error?: string }> {
  const supabase = await supabaseServer();
  const id = String(form.get("id") ?? "");
  const birth = Number(form.get("birth_year"));
  const row = {
    name: String(form.get("name") ?? "").trim() || "Me",
    nationalities: list(form, "nationalities").length ? list(form, "nationalities") : ["CM"],
    residence: String(form.get("residence") ?? "") || null,
    birth_year: birth >= 1940 && birth <= new Date().getFullYear() ? birth : null,
    gender: String(form.get("gender") ?? "") || null,
    highest_degree: String(form.get("highest_degree") ?? "high_school"),
    enrolled_in: String(form.get("enrolled_in") ?? "") || null,
    fields: list(form, "fields"),
    languages: list(form, "languages").length ? list(form, "languages") : ["en"],
    experience_years: Math.max(0, Math.min(50, Number(form.get("experience_years")) || 0)),
    has_organization: form.get("has_organization") === "on",
    has_startup: form.get("has_startup") === "on",
  };
  let savedId = id;
  const { data, error } = id
    ? await supabase.from("profiles").update(row).eq("id", id).select("id").maybeSingle()
    : await supabase.from("profiles").insert(row).select("id").single();
  if (error) return { error: `The profile was not saved: ${error.message}` };
  if (!data) return { error: "This profile no longer exists. Close this and add it again." };
  savedId = data.id;
  (await cookies()).set("profile", savedId, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  forget();
  redirect("/");
}

export async function deleteProfile(form: FormData) {
  const supabase = await supabaseServer();
  const { error } = await supabase.from("profiles").delete().eq("id", String(form.get("id")));
  if (error) throw new Error(error.message);
  (await cookies()).delete("profile");
  forget();
  redirect("/profiles");
}

/** Returns what went wrong, or null. */
export async function setStatus(profileId: string, opportunityId: number, status: "saved" | "applied" | "dismissed" | null): Promise<string | null> {
  const supabase = await supabaseServer();
  const { error } = status === null
    ? await supabase.from("interactions").delete().match({ profile_id: profileId, opportunity_id: opportunityId })
    : await supabase.from("interactions").upsert(
      { profile_id: profileId, opportunity_id: opportunityId, status, updated_at: new Date().toISOString() },
      { onConflict: "profile_id,opportunity_id" },
    );
  return error ? error.message : null;
}

const GONE = "Please sign in again.";

/** Saves the link and starts the check. The checker decides; this only refuses what is clearly not a link. */
export async function addSite(url: string, name: string): Promise<{ id?: number; later?: boolean; error?: string }> {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: GONE };
  const link = String(url).trim().slice(0, 500);
  if (link.length < 4) return { error: "Paste the address of the site first." };
  const key = `m${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const { data, error } = await supabase.from("sites").insert({ url: link, key, added_by_name: String(name).trim().slice(0, 40) || "A member" }).select("id").single();
  if (error) return { error: error.message.includes("too_many_sites") ? "You added 15 links today. Try again tomorrow." : `The link was not saved: ${error.message}` };
  revalidatePath("/sites");
  if (!canStart()) return { id: data.id, later: true };
  const problem = await startReader("check-sites");
  if (!problem) return { id: data.id };
  await supabase.rpc("remove_site", { site_id: data.id });
  return { error: problem };
}

/** Stops collecting from a site you added, or clears a refused link. */
export async function removeSite(id: number): Promise<string | null> {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("remove_site", { site_id: id });
  if (error) return error.message;
  if (!data) return "Only the person who added a site can remove it.";
  revalidatePath("/sites");
  return null;
}

type KeyInput = { provider: string; model: string; budget: number; sealed?: string; hint?: string };

/** The key arrives locked (lib/seal.ts); this server could not read it if it wanted to. */
export async function saveKey({ provider, model, budget, sealed, hint }: KeyInput): Promise<string | null> {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return GONE;
  if (!isProvider(provider) || !model) return "Choose a provider and a model.";
  if (!(budget >= 0.1 && budget <= 100)) return "The monthly budget must be between $0.10 and $100.";
  if (sealed && !/^[A-Za-z0-9+/]{300,1990}={0,2}$/.test(sealed)) return "The key was not locked, so it was not saved. Reload the page and try again.";
  const row = { model: model.slice(0, 120), monthly_budget: Math.round(budget * 100) / 100, ...(sealed && { sealed, hint: String(hint ?? "").slice(-4), enabled: true }) };
  const { data: old, error: readError } = await supabase.from("ai_keys").select("id").eq("provider", provider).maybeSingle();
  if (readError) return readError.message;
  if (!old && !sealed) return "Paste the key first.";
  const { error } = old ? await supabase.from("ai_keys").update(row).eq("id", old.id) : await supabase.from("ai_keys").insert({ provider, ...row });
  if (error) return `The key was not saved: ${error.message}`;
  revalidatePath("/ai");
  return null;
}

export async function switchKey(id: string, enabled: boolean): Promise<string | null> {
  const { error } = await (await supabaseServer()).from("ai_keys").update({ enabled }).eq("id", id);
  if (!error) revalidatePath("/ai");
  return error?.message ?? null;
}

export async function deleteKey(id: string): Promise<string | null> {
  const { error } = await (await supabaseServer()).from("ai_keys").delete().eq("id", id);
  if (!error) revalidatePath("/ai");
  return error?.message ?? null;
}

// ---- Feedback. The rules (who may do what, how often) are in the database functions these call.
const TICKET_ERRORS: [string, string][] = [
  ["too_many_tickets", "You sent 10 tickets today. Try again tomorrow, or add to one you already sent."],
  ["too_many_reports", "You reported 30 posts today. Thank you! Try again tomorrow."],
  ["post_gone", "This post was just removed, so there is nothing left to report."],
  ["too_many_replies", "That is a lot of messages for one day. Try again tomorrow."],
  ["too_many_shots", "Add at most 3 screenshots."],
  ["ticket_shots", "One of the screenshots could not be read. Remove it and add it again."],
  ["not_allowed", "This ticket is gone, or it is not yours to change."],
  ["not_signed_in", GONE], ["permission denied", GONE],
];
async function ticket(name: string, args: Record<string, unknown>): Promise<{ data?: unknown; error?: string }> {
  const { data, error } = await (await supabaseServer()).rpc(name, args);
  if (error) return { error: TICKET_ERRORS.find(([code]) => error.message.includes(code))?.[1] ?? `This was not saved: ${error.message}` };
  revalidatePath("/feedback");
  return { data };
}

type NewTicket = { kind: string; title: string; body: string; name: string; page: string; device: string; shots: string[] };
export async function createTicket(t: NewTicket): Promise<{ id?: number; error?: string }> {
  const title = String(t.title).trim();
  if (title.length < 3) return { error: "Give it a short title, so we know what it is about." };
  if (!Array.isArray(t.shots) || t.shots.some((s) => !/^[A-Za-z0-9+/]+={0,2}$/.test(s))) return { error: TICKET_ERRORS[3][1] };
  const { data, error } = await ticket("create_ticket", {
    p_kind: t.kind, p_title: title.slice(0, 120), p_body: String(t.body).slice(0, 4000), p_name: String(t.name).trim().slice(0, 40) || "A member",
    p_page: t.page, p_device: t.device, p_shots: t.shots,
  });
  return error ? { error } : { id: data as number };
}
/** "This is wrong" on a post. Telling it again changes the first report; deleteTicket takes it back. */
export async function reportPost(r: { profile: string; post: number; reason: string; note: string; verdict: string; why: string[] }): Promise<{ id?: number; error?: string }> {
  const { data, error } = await ticket("report_post", { p_profile: r.profile, p_opportunity: r.post, p_reason: r.reason, p_note: String(r.note).slice(0, 1000), p_verdict: r.verdict, p_why: r.why.slice(0, 8).map(String) });
  return error ? { error } : { id: data as number };
}
export async function replyTicket(id: number, body: string): Promise<string | null> {
  if (!body.trim()) return "Write something first.";
  return (await ticket("reply_ticket", { p_ticket: id, p_body: body.slice(0, 4000) })).error ?? null;
}
export async function voteTicket(id: number, on: boolean): Promise<string | null> { return (await ticket("vote_ticket", { p_ticket: id, p_on: on })).error ?? null; }
export async function setTicketStatus(id: number, status: string): Promise<string | null> { return (await ticket("set_ticket_status", { p_ticket: id, p_status: status })).error ?? null; }
export async function deleteTicket(id: number): Promise<string | null> { return (await ticket("delete_ticket", { p_ticket: id })).error ?? null; }
export async function seenTicket(id: number): Promise<void> { await ticket("seen_ticket", { p_ticket: id }); }
