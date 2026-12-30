"use client";

import { useEffect, useState, type FormEvent } from "react";
import { beginLock, giveCode } from "@/app/admin-actions";
import { Icon } from "./ui/Icon";

/** The second lock of the admin page. `ready`: a phone is already set up. */
export default function Gate({ ready }: { ready: boolean }) {
  const [setup, setSetup] = useState<{ id?: string; qr?: string; secret?: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { document.title = "Admin · Opportunity Filter"; }, []);
  const begin = async () => {
    setBusy(true); setError(null);
    const res: Awaited<ReturnType<typeof beginLock>> = await beginLock().catch(() => ({ error: "The connection was lost. Try again." }));
    setBusy(false);
    if (res.error) setError(res.error); else setSetup(res);
  };
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    const problem = await giveCode(code, setup?.id).catch(() => "The connection was lost. Try again.");
    setBusy(false);
    if (problem) { setError(problem); setCode(""); }
  };
  return (
    <main className="page-in mx-auto max-w-md px-4 pt-6 pb-24 sm:px-6 lg:pt-16">
      <div><span className="flex size-12 items-center justify-center rounded-lg bg-accent-soft text-accent"><Icon name="lock" size={24} /></span>
        <h1 className="mt-4 text-[1.5rem] leading-tight font-bold tracking-[-0.015em] sm:text-[1.875rem]">{ready ? "Enter your code" : "Add a second lock"}</h1>
        <p className="mt-2 text-pretty text-ink-2">{ready ? "Open the authenticator app on your phone and type the 6 digits. It then stays open for 12 hours."
          : "Your password alone does not open the admin page. A free app on your phone shows a new code every 30 seconds, so nobody gets in without your phone."}</p></div>
      {!ready && !setup && <div className="mt-6">
        <p>First install one of these: Google Authenticator, Microsoft Authenticator or 2FAS.</p>
        <button type="button" disabled={busy} onClick={begin} className="btn btn-main mt-4 min-h-12 w-full sm:min-h-12">{busy ? "One moment…" : "I have the app"}</button></div>}
      {setup && <div className="view-enter mt-6">
        <p>In the app, choose to add an account and scan this:</p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={setup.qr} alt="QR code for your authenticator app" className="mt-3 size-64 rounded-lg p-4" style={{ background: "#fff" }} />
        <details className="mt-3"><summary className="w-fit cursor-pointer py-1 text-ink-2">On this phone, or can&apos;t scan it?</summary>
          <p className="mt-1">Choose “Enter a setup key” in the app and copy this. Never share it.</p><code className="mt-1.5 block rounded-md bg-panel px-3 py-2 [overflow-wrap:anywhere] select-all">{setup.secret}</code></details>
      </div>}
      {(ready || setup) && <form onSubmit={send} className="mt-6">
        <label className="block font-medium">6-digit code
          <input value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ""))} inputMode="numeric" autoComplete="one-time-code" maxLength={7} required autoFocus={ready} className="field mt-1.5 min-h-12 text-[1.25rem] font-normal tracking-[0.2em] tabular-nums" /></label>
        <button disabled={busy || code.replace(/\D/g, "").length !== 6} className="btn btn-main mt-4 min-h-12 w-full sm:min-h-12">{busy ? "Checking…" : "Open"}</button>
      </form>}
      {error && <p role="alert" className="mt-4 flex gap-2 rounded-md bg-red-bg px-3 py-2.5"><Icon name="alert" size={18} className="mt-[3px] text-red" />{error}</p>}
    </main>
  );
}
