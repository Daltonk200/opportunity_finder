"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { AuthNote, AuthPage, AuthTitle, PasswordField } from "@/components/Auth";
import { saveNewPassword, type ResetState } from "../actions";

/** Opened by the link in the forgot-password email, which carries a short-lived pass after the #. */
export default function ResetPage() {
  const [pass, setPass] = useState<{ access: string; refresh: string } | null>();
  const [password, setPassword] = useState("");
  const [state, action, pending] = useActionState<ResetState, FormData>(saveNewPassword, {});

  useEffect(() => {
    const read = () => {
      const h = new URLSearchParams(location.hash.slice(1));
      const access = h.get("access_token"), refresh = h.get("refresh_token");
      if (access && refresh) {
        setPass({ access, refresh });
        history.replaceState(null, "", "/reset"); // the pass must not stay in the address bar or the history
      } else setPass((old) => old ?? null);
    };
    read();
    addEventListener("hashchange", read);
    return () => removeEventListener("hashchange", read);
  }, []);

  if (pass === undefined) return <AuthPage><AuthTitle title="One moment…" text="Checking your link." /></AuthPage>;
  if (!pass || state.expired) return (
    <AuthPage>
      <AuthTitle title="This link no longer works" text="A link works once, for one hour, and only the newest one counts. Ask for a new one with “Forgot password?”." />
      <Link href="/login" className="btn btn-main mt-6 min-h-12 w-full sm:min-h-12">Back to sign in</Link>
    </AuthPage>
  );
  return (
    <AuthPage>
      <AuthTitle title="Choose a new password" text="You will be signed in here, and signed out on your other devices." />
      <form action={action} className="mt-6 space-y-4">
        <input type="hidden" name="access" value={pass.access} />
        <input type="hidden" name="refresh" value={pass.refresh} />
        <PasswordField label="New password" value={password} onChange={setPassword} isNew />
        {state.code && <label className="block font-medium">Code from your phone app<input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required autoFocus className="field mt-1.5 font-normal tabular-nums" /></label>}
        <AuthNote error={!pending && state.error} />
        <button disabled={pending} className="btn btn-main min-h-12 w-full sm:min-h-12">{pending ? "One moment…" : "Save and sign in"}</button>
      </form>
    </AuthPage>
  );
}
