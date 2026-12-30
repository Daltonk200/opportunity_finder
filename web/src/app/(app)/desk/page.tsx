import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Desk from "@/components/Desk";
import Gate from "@/components/Gate";
import type { AdminSite, AdminState, Health, LogRow, Person } from "@/lib/admin";
import { loadTickets } from "@/lib/tickets";
import { allCountries, GROUP_LABELS } from "@/lib/match";
import { session } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false } };

/** For admins. Everybody else gets the same page as for an address that does not exist. */
export default async function DeskPage() {
  const { db, user } = await session();
  const { data, error } = await db.rpc("admin_state");
  if (error) throw new Error(error.message);
  const state = data as AdminState;
  if (!state) notFound();
  if (!state.open) return <Gate ready={!!user.factors?.some((f) => f.factor_type === "totp" && f.status === "verified")} />;

  const [tickets, sites, people, health, log] = await Promise.all([
    loadTickets(db, user.id, true), db.rpc("admin_sites"), db.rpc("admin_people"), db.rpc("admin_health"),
    db.from("admin_log").select("id,at,action,target").order("id", { ascending: false }).limit(30),
  ]);
  const failed = sites.error ?? people.error ?? health.error ?? log.error;
  if (failed) throw new Error(failed.message);
  return <Desk tickets={tickets} sites={sites.data as AdminSite[]} people={people.data as Person[]} health={health.data as Health} log={log.data as LogRow[]} loadedAt={Date.now()}
    places={[...Object.entries(GROUP_LABELS).map(([value, label]) => ({ value, label })), ...allCountries().map((c) => ({ value: c.code, label: c.name }))]} />;
}
