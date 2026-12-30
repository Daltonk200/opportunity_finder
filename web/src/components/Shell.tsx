"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { chooseProfile, signOut } from "@/app/actions";
import { Icon, Logo, type IconName } from "./ui/Icon";
import { Drawer } from "./ui/Drawer";
import { usePresence, useThumb } from "./ui/motion";

export type ListKey = "yes" | "check" | "no" | "saved" | "applied" | "dismissed";
export const LISTS: { key: ListKey; label: string; icon: IconName }[] = [
  { key: "yes", label: "You qualify", icon: "checkCircle" },
  { key: "check", label: "Check yourself", icon: "ask" },
  { key: "no", label: "Not for you", icon: "noCircle" },
  { key: "saved", label: "Saved", icon: "bookmark" },
  { key: "applied", label: "Applied", icon: "sent" },
  { key: "dismissed", label: "Hidden", icon: "eyeOff" },
];
const PAGES: { key: string; label: string; icon: IconName; href: string }[] = [
  { key: "sites", label: "Sites", icon: "globe", href: "/sites" },
  { key: "ai", label: "AI keys", icon: "key", href: "/ai" },
  { key: "profiles", label: "Profiles", icon: "users", href: "/profiles" },
  { key: "feedback", label: "Feedback", icon: "chat", href: "/feedback" },
];
type P = { id: string; name: string };

export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  return <span aria-hidden style={{ width: size, height: size, fontSize: size * 0.45 }} className="flex shrink-0 items-center justify-center rounded-full bg-accent-soft font-semibold text-accent-strong">{[...name.trim()][0]?.toUpperCase() ?? "?"}</span>;
}

/** Sidebar from 1024 px; on phones and tablets a slim top bar with an account sheet. */
export default function Shell({ profile, profiles, email, active, counts, onList, unread: known, children }: {
  profile: P | null; profiles: P[]; email: string; active: ListKey | "profiles" | "sites" | "ai" | "feedback"; counts?: Record<ListKey, number>;
  onList?: (key: ListKey) => void; unread?: number; children: ReactNode;
}) {
  const { list, thumb } = useThumb<HTMLElement>(active);
  const [menu, setMenu] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [fetched, setFetched] = useState(0); // tickets with an answer (or, for the team, new ones)
  const unread = known ?? fetched;
  const path = usePathname();
  useEffect(() => {
    if (path !== "/feedback") sessionStorage.setItem("last-page", path + location.search); // a bug report says where it happened
    if (known !== undefined) return;
    let on = true;
    fetch("/api/feedback", { cache: "no-store" }).then((r) => r.json()).then((r) => { if (on) setFetched(Number(r.unread) || 0); }).catch(() => {});
    return () => { on = false; };
  }, [path, known]);
  const pick = async (id: string) => { setMenu(false); setSheet(false); if (id !== profile?.id) await chooseProfile(id); };

  const item = (key: string, label: string, icon: IconName, href: string, count?: number, onClick?: () => void) => (
    <Link key={key} href={href} data-key={key} aria-current={active === key ? "page" : undefined}
      onClick={(e) => { if (onClick && !e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); onClick(); } }}
      className={`relative flex min-h-9 items-center gap-2.5 rounded-md px-2.5 ${active === key ? "font-semibold" : "hoverable"}`}>
      <Icon name={icon} size={18} className={active === key ? "text-accent" : "text-ink-2"} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined && <span className="text-[0.875rem] font-normal text-ink-2 tabular-nums">{count}</span>}
      {key === "feedback" && <Unread n={unread} />}
    </Link>
  );
  const lists = LISTS.map((l) => item(l.key, l.label, l.icon, `/?list=${l.key}`, counts?.[l.key], onList && (() => onList(l.key))));
  const choices = (
    <>
      {profiles.map((p) => (
        <button key={p.id} type="button" onClick={() => pick(p.id)} className="hoverable flex min-h-11 w-full items-center gap-2.5 rounded-md px-2.5 text-left lg:min-h-10">
          <Avatar name={p.name} size={26} /><span className="min-w-0 flex-1 truncate">{p.name}</span>
          {p.id === profile?.id && <Icon name="check" size={18} className="text-accent" />}
        </button>
      ))}
      <Link href="/profiles?new=1" onClick={() => { setMenu(false); setSheet(false); }} className="hoverable flex min-h-11 items-center gap-2.5 rounded-md px-2.5 lg:min-h-10">
        <span className="flex w-[26px] justify-center text-ink-2"><Icon name="plus" size={18} /></span>Add a profile
      </Link>
    </>
  );

  return (
    <div className="lg:grid lg:min-h-dvh lg:grid-cols-[16.5rem_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-side p-3 lg:flex">
        <Link href="/" className="flex items-center gap-2.5 rounded-md px-2 py-2 font-semibold"><Logo size={26} />Opportunity Filter</Link>
        {profile && (
          <Menu open={menu} setOpen={setMenu} label={<><Avatar name={profile.name} size={26} /><span className="min-w-0 flex-1 truncate text-left">{profile.name}</span></>}>{choices}</Menu>
        )}
        <nav ref={list} aria-label="Lists" className="relative mt-4 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto no-bar">
          <span ref={thumb} aria-hidden className="absolute top-0 left-0 rounded-md bg-active opacity-0" />
          {lists.slice(0, 3)}
          <p className="mt-4 mb-1 px-2.5 text-[0.875rem] font-medium text-ink-2">Your lists</p>
          {lists.slice(3)}
          <div className="mt-auto space-y-0.5 pt-4">{PAGES.map((p) => item(p.key, p.label, p.icon, p.href))}</div>
        </nav>
        <form action={signOut} className="mt-1 border-t border-line pt-2">
          <button className="hoverable flex min-h-10 w-full items-center gap-2.5 rounded-md px-2.5 text-left"><Icon name="out" size={18} className="text-ink-2" />Sign out</button>
          <p className="truncate px-2.5 pt-1 text-[0.875rem] text-ink-2" title={email}>{email}</p>
        </form>
      </aside>

      <div className="min-w-0">
        <header className="flex items-center gap-2.5 px-4 pt-[max(0.625rem,env(safe-area-inset-top))] pb-1 lg:hidden">
          <Link href="/" className="mr-auto flex min-h-11 items-center gap-2.5 font-semibold"><Logo />Opportunity Filter</Link>
          <button type="button" onClick={() => setSheet(true)} aria-label={`Menu and profiles${profile ? `, now ${profile.name}` : ""}${unread ? `, ${unread} new in Feedback` : ""}`} className="relative -mr-1.5 flex min-h-11 items-center gap-1 rounded-md px-1.5 text-ink-2 transition-transform duration-150 active:scale-95">
            {profile ? <Avatar name={profile.name} /> : <Icon name="users" />}<Icon name="down" size={16} />
            {unread > 0 && <span className="absolute top-1.5 left-0 size-3 rounded-full border-2 border-bg bg-accent" />}
          </button>
        </header>
        <Drawer open={sheet} onClose={() => setSheet(false)} title="Menu">
          <div className="-mx-2.5">
            {choices}
            <div className="my-2 border-t border-line" />
            {PAGES.map((p) => <Link key={p.key} href={p.href} aria-current={active === p.key ? "page" : undefined} onClick={() => setSheet(false)} className={`flex min-h-11 items-center gap-2.5 rounded-md px-2.5 ${active === p.key ? "font-semibold" : ""}`}><span className={`flex w-[26px] justify-center ${active === p.key ? "text-accent" : "text-ink-2"}`}><Icon name={p.icon} size={18} /></span><span className="flex-1">{p.label}</span>{p.key === "feedback" && <Unread n={unread} />}</Link>)}
            <form action={signOut}><button className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-2.5 text-left"><span className="flex w-[26px] justify-center text-ink-2"><Icon name="out" size={18} /></span>
              <span className="min-w-0"><span className="block">Sign out</span><span className="block truncate text-[0.875rem] text-ink-2">{email}</span></span></button></form>
          </div>
        </Drawer>
        {children}
      </div>
    </div>
  );
}

function Unread({ n }: { n: number }) {
  return n > 0 ? <span className="min-w-5 rounded-full bg-accent px-1.5 text-center text-[0.875rem] leading-5 font-semibold text-on-accent tabular-nums">{n}<span className="sr-only"> new</span></span> : null;
}

function Menu({ open, setOpen, label, children }: { open: boolean; setOpen: (o: boolean) => void; label: ReactNode; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const { mounted, state } = usePresence(open, 190);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open, setOpen]);
  return (
    <div ref={box} className="relative mt-2">
      <button type="button" aria-expanded={open} aria-label="Switch profile" onClick={() => setOpen(!open)} className="hoverable flex min-h-11 w-full items-center gap-2.5 rounded-md border border-line bg-bg px-2">
        {label}<Icon name="down" size={16} className={`text-ink-2 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      {mounted && <div data-state={state} className="pop absolute inset-x-0 top-full z-20 mt-1.5 max-h-80 overflow-y-auto rounded-lg border border-line bg-pop p-1 shadow-pop">{children}</div>}
    </div>
  );
}
