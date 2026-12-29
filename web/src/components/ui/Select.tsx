"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import { usePresence } from "./motion";

export type Option = { value: string; label: string };
const SEARCH_FROM = 9;

/** Replaces the browser's <select>: a popover under the field on desktop, a bottom sheet on
 *  phones, with a filter box for long lists. Forms receive the value through a hidden input. */
export function Select({ name, options, value: controlled, defaultValue = "", onChange, title, placeholder = "Choose", labelledBy, quiet = false, className = "" }: {
  name?: string; options: Option[]; value?: string; defaultValue?: string; onChange?: (v: string) => void;
  title: string; placeholder?: string; labelledBy?: string; quiet?: boolean; className?: string;
}) {
  const [own, setOwn] = useState(defaultValue);
  const value = controlled ?? own;
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const chosen = options.find((o) => o.value === value);
  const close = (focus = true) => { setOpen(false); if (focus) trigger.current?.focus({ preventScroll: true }); };
  const show = () => { setPhone(window.innerWidth < 640); setOpen(true); };
  return (
    <div className={className}>
      <button ref={trigger} id={id} type="button" aria-haspopup="listbox" aria-expanded={open} aria-labelledby={labelledBy ? `${labelledBy} ${id}` : undefined}
        aria-label={labelledBy ? undefined : `${title}: ${chosen?.label ?? placeholder}`} data-open={open ? "" : undefined}
        onClick={() => (open ? close() : show())} onKeyDown={(e) => { if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); show(); } }}
        className={quiet ? "btn btn-ghost" : "field flex items-center gap-2 text-left"}>
        <span className={`min-w-0 flex-1 truncate ${chosen ? "" : "text-hint"}`}>{chosen?.label ?? placeholder}</span>
        <Icon name="down" size={16} className={`text-ink-2 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      {name && <input type="hidden" name={name} value={value} />}
      <List {...{ open, phone, trigger, options, value, title }} onClose={close}
        onPick={(v) => { if (controlled === undefined) setOwn(v); onChange?.(v); close(); }} />
    </div>
  );
}

function List({ open, phone, trigger, options, value, title, onPick, onClose }: {
  open: boolean; phone: boolean; trigger: React.RefObject<HTMLButtonElement | null>; options: Option[]; value: string;
  title: string; onPick: (v: string) => void; onClose: (focus?: boolean) => void;
}) {
  const { mounted, state } = usePresence(open, phone ? 280 : 190);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const [pos, setPos] = useState<React.CSSProperties>({});
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const searchable = options.length >= SEARCH_FROM;
  const shown = options.filter((o) => o.label.toLowerCase().includes(q.trim().toLowerCase()));

  useEffect(() => { if (open) { setQ(""); setAt(Math.max(0, options.findIndex((o) => o.value === value))); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    if (!mounted || phone || !trigger.current) return;
    const r = trigger.current.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 12, above = r.top - 12;
    const up = below < 260 && above > below;
    const width = Math.max(r.width, 224);
    setPos({
      left: Math.max(12, Math.min(r.left, window.innerWidth - width - 12)), width, maxHeight: Math.min(340, up ? above : below),
      ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }),
      "--origin": up ? "bottom" : "top", "--from": up ? "6px" : "-6px",
    } as unknown as React.CSSProperties);
  }, [mounted, phone, trigger]);

  // Focus the list; on phones the filter box waits for a tap, so the keyboard does not cover it.
  useEffect(() => {
    if (!mounted) return;
    (box.current?.querySelector<HTMLElement>(searchable && !phone ? "input" : "[role=listbox]"))?.focus({ preventScroll: true });
    box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "center" });
  }, [mounted]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open || phone) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node) && !trigger.current?.contains(e.target as Node)) onClose(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("scroll", away, true);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("scroll", away, true); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!mounted) return null;
  const move = (d: number) => {
    const n = Math.max(0, Math.min(shown.length - 1, at + d));
    setAt(n);
    box.current?.querySelectorAll("[role=option]")[n]?.scrollIntoView({ block: "nearest" });
  };
  const body = (
    <>
      {searchable && (
        <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 text-ink-2">
          <Icon name="search" size={18} />
          <input value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} placeholder="Type to find" aria-label={`Find in ${title}`} className="min-h-11 w-full bg-transparent text-ink outline-none" />
        </div>
      )}
      <div role="listbox" tabIndex={-1} aria-label={title} aria-activedescendant={shown[at] ? `${id}-${at}` : undefined} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1 outline-none">
        {shown.map((o, i) => (
          <div key={o.value} id={`${id}-${i}`} role="option" aria-selected={o.value === value} onClick={() => onPick(o.value)} onPointerMove={() => setAt(i)}
            className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-sm px-3 sm:min-h-9 ${i === at ? "bg-hover" : ""}`}>
            <span className="min-w-0 flex-1">{o.label}</span>
            {o.value === value && <Icon name="check" size={18} className="text-accent" />}
          </div>
        ))}
        {!shown.length && <p className="px-3 py-4 text-ink-2">Nothing matches “{q}”.</p>}
      </div>
    </>
  );
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") move(1); else if (e.key === "ArrowUp") move(-1);
    else if (e.key === "Enter") { if (shown[at]) onPick(shown[at].value); }
    else if (e.key === "Escape") onClose(); else if (e.key === "Tab") { onClose(); return; } else return;
    e.preventDefault(); e.stopPropagation();
  };
  // Inside an open <dialog> the list has to live in it, or the dialog would cover it.
  const host = trigger.current?.closest("dialog") ?? document.body;
  return createPortal(phone ? (
    <div className="fixed inset-0 z-50" ref={box} onKeyDown={keys}>
      <div data-state={state} onClick={() => onClose()} className="scrim absolute inset-0" />
      <div data-state={state} className="drawer absolute inset-x-0 bottom-0 flex max-h-[75dvh] flex-col rounded-t-xl bg-pop pb-[env(safe-area-inset-bottom)] shadow-pop">
        <div className="flex items-center py-2 pr-2 pl-4"><p className="mr-auto text-[1.125rem] font-semibold">{title}</p>
          <button type="button" className="btn btn-icon" aria-label="Close" onClick={() => onClose()}><Icon name="x" /></button></div>
        {body}
      </div>
    </div>
  ) : (
    <div ref={box} data-state={state} style={pos} onKeyDown={keys} className="pop fixed z-50 flex flex-col overflow-hidden rounded-lg border border-line bg-pop shadow-pop">{body}</div>
  ), host);
}
