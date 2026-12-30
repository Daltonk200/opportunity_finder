"use client";

import { useActionState, useEffect, useState } from "react";
import { AuthNote, AuthPage, AuthTitle, PasswordField } from "@/components/Auth";
import { Icon } from "@/components/ui/Icon";
import { Tabs } from "@/components/ui/Tabs";
import { sendReset, signIn, type AuthState } from "../actions";

const TEXT = {
  signin: ["Welcome back", "Sign in to see what is open for you today.", "Sign in"],
  signup: ["Create your account", "Then tell us about yourself once, and only fitting posts are shown.", "Create account"],
  forgot: ["Forgot your password?", "Enter your email and we send you a link to choose a new one.", "Email me a link"],
} as const;
type Mode = keyof typeof TEXT;
const ORDER: Mode[] = ["forgot", "signin", "signup"]; // left to right, for the slide

export default function LoginPage() {
  const [mode, setMode] = useState<Mode>("signin");
  const [dir, setDir] = useState(0);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [stale, setStale] = useState(false); // a message belongs to the screen it was sent from
  const [state, action, pending] = useActionState<AuthState, FormData>(async (s, form) => { setStale(false); return form.get("mode") === "forgot" ? sendReset(s, form) : signIn(s, form); }, {});
  const [title, text, button] = TEXT[mode];
  const go = (to: Mode) => { if (to !== mode) { setDir(Math.sign(ORDER.indexOf(to) - ORDER.indexOf(mode))); setMode(to); setStale(true); } };

  // A reset link that landed here instead of on its own page.
  useEffect(() => { if (/type=recovery|error_code=otp/.test(location.hash)) location.replace(`/reset${location.hash}`); }, []);

  return (
    <AuthPage>
      {mode === "forgot"
        ? <button type="button" onClick={() => go("signin")} className="-ml-2 inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 font-medium text-ink-2"><Icon name="arrow" size={18} className="rotate-180" />Back to sign in</button>
        : <Tabs stretch label="Sign in or create an account" active={mode} items={[{ key: "signin", label: "Sign in" }, { key: "signup", label: "Create account" }]} onPick={(k) => go(k as Mode)} />}
      <div key={mode} className={`view-enter ${mode === "forgot" ? "mt-4" : "mt-7"}`} style={{ "--dx": `${dir * 16}px` } as React.CSSProperties}><AuthTitle title={title} text={text} /></div>
      <form action={action} className="mt-6 space-y-4">
        <input type="hidden" name="mode" value={mode} />
        <label className="block font-medium">Email
          <input name="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="field mt-1.5 font-normal" /></label>
        {mode !== "forgot" && <PasswordField value={password} onChange={setPassword} isNew={mode === "signup"}
          action={mode === "signin" && <button type="button" onClick={() => go("forgot")} className="-mb-2 -ml-2 inline-flex min-h-11 items-center rounded-md px-2 font-medium text-accent">Forgot password?</button>} />}
        <AuthNote error={!stale && !pending && state.error} message={!stale && !pending && state.message} />
        <button disabled={pending} className="btn btn-main min-h-12 w-full sm:min-h-12">{pending ? "One moment…" : button}</button>
      </form>
    </AuthPage>
  );
}
