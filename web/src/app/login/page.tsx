"use client";

import { useActionState, useState } from "react";
import { Art, Icon, Logo } from "@/components/ui/Icon";
import { Tabs } from "@/components/ui/Tabs";
import { signIn, type AuthState } from "../actions";

const TEXT = {
  signin: ["Welcome back", "Sign in to see what is open for you today.", "Sign in"],
  signup: ["Create your account", "Then tell us about yourself once, and only fitting posts are shown.", "Create account"],
} as const;
type Mode = keyof typeof TEXT;

export default function LoginPage() {
  const [mode, setMode] = useState<Mode>("signin");
  const [dir, setDir] = useState(0);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [see, setSee] = useState(false);
  const [stale, setStale] = useState(false); // a message belongs to the tab it was sent from
  const [state, action, pending] = useActionState<AuthState, FormData>(async (s, form) => { setStale(false); return signIn(s, form); }, {});
  const [title, text, button] = TEXT[mode];
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:bg-accent-soft">
      <section className="flex min-h-dvh flex-col bg-bg px-5 pb-6 sm:px-10 lg:rounded-r-[2.5rem]">
        <header className="flex items-center gap-2.5 py-5 font-semibold"><Logo />Opportunity Filter</header>
        <div className="relative h-44 overflow-hidden rounded-xl bg-accent-soft lg:hidden">
          <Art name="search" className="absolute bottom-0 left-1/2 w-56 -translate-x-1/2" />
        </div>
        <main className="mx-auto w-full max-w-[25rem] pt-6 lg:pt-[12vh]">
          <Tabs stretch label="Sign in or create an account" active={mode} items={[{ key: "signin", label: "Sign in" }, { key: "signup", label: "Create account" }]}
            onPick={(k) => { if (k !== mode) { setDir(k === "signup" ? 1 : -1); setMode(k as Mode); setStale(true); } }} />
          <div key={mode} className="view-enter mt-7" style={{ "--dx": `${dir * 16}px` } as React.CSSProperties}>
            <h1 className="text-[1.875rem] leading-tight font-bold tracking-[-0.02em]">{title}</h1>
            <p className="mt-2 text-pretty text-ink-2">{text}</p>
          </div>
          <form action={action} className="mt-6 space-y-4">
            <input type="hidden" name="mode" value={mode} />
            <label className="block font-medium">Email
              <input name="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="field mt-1.5 font-normal" /></label>
            <div>
              <label htmlFor="password" className="block font-medium">Password</label>
              <div className="relative mt-1.5">
                <input id="password" name="password" type={see ? "text" : "password"} required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === "signin" ? "current-password" : "new-password"} aria-describedby="password-hint" className="field pr-12" />
                <button type="button" onClick={() => setSee(!see)} aria-label={see ? "Hide password" : "Show password"} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-ink-2"><Icon name={see ? "eyeOff" : "eye"} /></button>
              </div>
              <div className="fold" data-closed={mode === "signin" ? "" : undefined}><p id="password-hint" className="text-ink-2"><span className="block pt-1.5">At least 6 characters.</span></p></div>
            </div>
            <div aria-live="polite" className="empty:hidden">
              {!stale && !pending && state.error && <p className="flex gap-2 rounded-md bg-red-bg px-3 py-2.5"><Icon name="alert" size={18} className="mt-[3px] text-red" />{state.error}</p>}
              {!stale && !pending && state.message && <p className="flex gap-2 rounded-md bg-green-bg px-3 py-2.5"><Icon name="checkCircle" size={18} className="mt-[3px] text-green" />{state.message}</p>}
            </div>
            <button disabled={pending} className="btn btn-main min-h-12 w-full sm:min-h-12">{pending ? "One moment…" : button}</button>
          </form>
        </main>
      </section>
      <aside className="hidden flex-col items-center justify-center px-10 lg:flex">
        <Art name="search" className="w-full max-w-[34rem]" />
        <p className="mt-6 max-w-md text-center text-[1.5rem] leading-snug font-bold tracking-[-0.01em] text-balance">Many opportunity sites, one list that fits you</p>
      </aside>
    </div>
  );
}
