import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { session } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false } };

/** Unknown addresses take the same way as the admin page does for everybody else, so nobody can tell them apart. */
export default async function Missing() {
  const { db } = await session();
  await db.rpc("admin_state");
  notFound();
}
