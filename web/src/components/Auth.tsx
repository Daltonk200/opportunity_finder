"use client";

import { useState, type ReactNode } from "react";
import { Art, Icon, Logo } from "@/components/ui/Icon";

/** The two-sided page around signing in and choosing a new password. */
export function AuthPage({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:bg-accent-soft">
      <section className="flex min-h-dvh flex-col bg-bg px-5 pb-6 sm:px-10 lg:rounded-r-[2.5rem]">
        <header className="flex items-center gap-2.5 py-5 font-semibold"><Logo />Opportunity Filter</header>
        <div className="relative h-44 overflow-hidden rounded-xl bg-accent-soft lg:hidden">
          <Art name="search" className="absolute bottom-0 left-1/2 w-56 -translate-x-1/2" />
        </div>
        <main className="mx-auto w-full max-w-[25rem] pt-6 lg:pt-[12vh]">{children}</main>
      </section>
      <aside className="hidden flex-col items-center justify-center px-10 lg:flex">
        <Art name="search" className="w-full max-w-[34rem]" />
        <p className="mt-6 max-w-md text-center text-[1.5rem] leading-snug font-bold tracking-[-0.01em] text-balance">Many opportunity sites, one list that fits you</p>
      </aside>
    </div>
  );
}

export function AuthTitle({ title, text }: { title: string; text: string }) {
  return (
    <>
      <h1 className="text-[1.875rem] leading-tight font-bold tracking-[-0.02em]">{title}</h1>
      <p className="mt-2 text-pretty text-ink-2">{text}</p>
    </>
  );
}

export function PasswordField({ label = "Password", value, onChange, isNew, action }: { label?: string; value: string; onChange: (v: string) => void; isNew: boolean; action?: ReactNode }) {
  const [see, setSee] = useState(false);
  return (
    <div>
      <label htmlFor="password" className="block font-medium">{label}</label>
      <div className="relative mt-1.5">
        <input id="password" name="password" type={see ? "text" : "password"} required minLength={6} value={value} onChange={(e) => onChange(e.target.value)}
          autoComplete={isNew ? "new-password" : "current-password"} aria-describedby="password-hint" className="field pr-12" />
        <button type="button" onClick={() => setSee(!see)} aria-label={see ? "Hide password" : "Show password"} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-ink-2"><Icon name={see ? "eyeOff" : "eye"} /></button>
      </div>
      <div className="fold" data-closed={isNew ? undefined : ""}><p id="password-hint" className="text-ink-2"><span className="block pt-1.5">At least 6 characters.</span></p></div>
      {action}
    </div>
  );
}

export function AuthNote({ error, message }: { error?: string | false; message?: string | false }) {
  return (
    <div aria-live="polite" className="empty:hidden">
      {error && <p className="flex gap-2 rounded-md bg-red-bg px-3 py-2.5"><Icon name="alert" size={18} className="mt-[3px] text-red" />{error}</p>}
      {message && <p className="flex gap-2 rounded-md bg-green-bg px-3 py-2.5 [overflow-wrap:anywhere]"><Icon name="checkCircle" size={18} className="mt-[3px] text-green" />{message}</p>}
    </div>
  );
}
