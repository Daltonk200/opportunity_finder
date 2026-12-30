"use server";

import { revalidatePath } from "next/cache";
import { POST_COLUMNS, type AdminPost } from "@/lib/admin";
import { canStart, startReader } from "@/lib/ai";
import { supabaseServer } from "@/lib/supabase/server";

// These only pass a request on. Each database function checks by itself that an admin with a fresh code is asking.
const ERRORS: [string, string][] = [
  ["not_allowed", "This was refused. If you gave your code more than 12 hours ago, reload the page and enter a new one."],
  ["post_gone", "This post does not exist any more."], ["nothing_changed", "Nothing was changed."], ["bad_value", "One of the values is not possible. Check the dates and numbers."],
  ["date/time field value", "This date does not exist."], ["site_twice", "Another entry already collects from this site."], ["is_admin", "Admins can't be blocked here. Take away the admin right first, from your computer."],
  ["just_started", "An update started less than 2 minutes ago."], ["no_timer", "The timer only exists online. Here, run the collector yourself."],
];
async function admin(name: string, args: Record<string, unknown> = {}): Promise<string | null> {
  const { error } = await (await supabaseServer()).rpc(name, args);
  if (error) return ERRORS.find(([code]) => error.message.includes(code))?.[1] ?? `This did not work: ${error.message}`;
  revalidatePath("/desk"); // also empties the pages this browser remembers
  return null;
}

export async function fixPost(id: number, fix: Record<string, unknown>) { return admin("admin_fix_post", { p_id: id, p_fix: fix }); }
export async function unfixPost(id: number) { return admin("admin_unfix_post", { p_id: id }); }
export async function hidePost(id: number, on: boolean) { return admin("admin_hide_post", { p_id: id, p_on: on }); }
export async function dismissSite(ids: number[]) { return admin("admin_dismiss_site", { p_ids: ids }); }
export async function useSite(id: number, on: boolean) { return admin("admin_use_site", { p_id: id, p_on: on }); }
export async function blockPerson(id: string, on: boolean) { return admin("admin_block_person", { p_id: id, p_on: on }); }
export async function updateNow() { return admin("admin_update_now"); }

/** Checks a refused site again, right away when that is possible. */
export async function checkSite(id: number, url: string, trust: boolean): Promise<{ error?: string; now?: boolean }> {
  const link = String(url).trim();
  if (link.length < 4 || link.length > 500) return { error: "Enter the address of the site." };
  const error = await admin("admin_check_site", { p_id: id, p_url: link, p_trust: trust });
  if (error) return { error };
  return { now: canStart() ? (await startReader("check-sites")) === null : (await admin("admin_update_now")) === null };
}

/** Posts by words of the title or by link; without either, the ones an admin corrected or hid. */
export async function findPosts(text: string): Promise<{ posts: AdminPost[]; error?: string }> {
  const db = await supabaseServer();
  const { data: state } = await db.rpc("admin_state");
  if (!state?.open) return { posts: [], error: ERRORS[0][1] };
  const words = String(text).trim().slice(0, 300);
  let q = db.from("opportunities").select(POST_COLUMNS).is("duplicate_of", null).order("posted_at", { ascending: false }).limit(25);
  if (/^#\d+$/.test(words)) q = q.eq("id", Number(words.slice(1)));
  else if (/^https?:\/\//.test(words)) q = q.eq("url", words);
  else if (words) for (const w of words.split(/\s+/).slice(0, 8)) q = q.ilike("title", `%${w.replace(/[\\%_]/g, "\\$&")}%`);
  else q = q.or("fixed.not.is.null,hidden.is.true");
  const { data, error } = await q;
  return error ? { posts: [], error: error.message } : { posts: data as unknown as AdminPost[] };
}

// ---- The second lock: a code from an app on the admin's phone (TOTP).
/** First visit: makes the secret the phone app scans. Only for admins, and only while no phone is set up. */
export async function beginLock(): Promise<{ id?: string; qr?: string; secret?: string; error?: string }> {
  const db = await supabaseServer();
  const [{ data: state }, { data: factors, error: failed }] = await Promise.all([db.rpc("admin_state"), db.auth.mfa.listFactors()]);
  if (!state) return { error: ERRORS[0][1] };
  if (failed) return { error: failed.message };
  if (factors.totp.length) return { error: "A phone is already set up. Reload the page and enter its code." };
  for (const f of factors.all) if (f.status !== "verified") await db.auth.mfa.unenroll({ factorId: f.id }); // begun before, never finished
  const { data, error } = await db.auth.mfa.enroll({ factorType: "totp", friendlyName: "Admin", issuer: "Opportunity Filter" });
  return error ? { error: error.message } : { id: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}

export async function giveCode(code: string, factor?: string): Promise<string | null> {
  const digits = String(code).replace(/\D/g, "");
  if (digits.length !== 6) return "The code has 6 digits.";
  const db = await supabaseServer();
  const id = factor ?? (await db.auth.mfa.listFactors()).data?.totp[0]?.id;
  if (!id) return "No phone is set up yet. Reload the page.";
  const { error } = await db.auth.mfa.challengeAndVerify({ factorId: id, code: digits });
  if (error) return error.status === 429 ? "Too many tries. Wait a few minutes." : /invalid|expired/i.test(error.message) ? "This code is not right. Wait for the next one and try again; also check that the clock of your phone is set automatically." : error.message;
  revalidatePath("/", "layout");
  return null;
}
