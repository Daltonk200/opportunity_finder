"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./Icon";
import { useThumb } from "./motion";

export type TabItem = { key: string; label: string; count?: number };

/** A sideways row that shows when it hides more: fading edge plus a small arrow. */
export function TabScroller({ children, active }: { children: ReactNode; active: string }) {
  const row = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  const [edge, setEdge] = useState({ l: false, r: false });
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const measure = () => setEdge({ l: el.scrollLeft > 4, r: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => { el.removeEventListener("scroll", measure); ro.disconnect(); };
  }, []);
  useEffect(() => {
    const el = row.current, tab = el?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (el && tab) el.scrollTo({ left: tab.offsetLeft - (el.clientWidth - tab.offsetWidth) / 2, behavior: first.current ? "instant" : "smooth" });
    first.current = false;
  }, [active]);
  const arrow = (side: "l" | "r") => (
    <button type="button" tabIndex={-1} aria-hidden onClick={() => row.current?.scrollBy({ left: (side === "l" ? -1 : 1) * row.current.clientWidth * 0.6, behavior: "smooth" })}
      className={`absolute top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-full border border-line-strong bg-bg text-ink-2 transition-opacity duration-200 ${side === "l" ? "left-2" : "right-2"} ${edge[side] ? "" : "pointer-events-none opacity-0"}`}>
      <Icon name="right" size={16} className={side === "l" ? "rotate-180" : ""} />
    </button>
  );
  return (
    <div className="relative">
      <div ref={row} data-l={edge.l ? "" : undefined} data-r={edge.r ? "" : undefined} className="fade-row no-bar overflow-x-auto">{children}</div>
      {arrow("l")}{arrow("r")}
    </div>
  );
}

export function Tabs({ items, active, onPick, label, stretch = false }: { items: TabItem[]; active: string; onPick: (key: string) => void; label: string; stretch?: boolean }) {
  const { list, thumb } = useThumb<HTMLDivElement>(active);
  return (
    <div ref={list} role="tablist" aria-label={label} className={`relative flex ${stretch ? "w-full rounded-lg bg-panel p-1" : "w-max gap-1 px-4"}`}
      onKeyDown={(e) => {
        const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!d) return;
        const next = items[(items.findIndex((i) => i.key === active) + d + items.length) % items.length];
        onPick(next.key);
        list.current?.querySelector<HTMLElement>(`[data-key="${next.key}"]`)?.focus();
      }}>
      <span ref={thumb} aria-hidden className={`absolute top-0 left-0 rounded-md opacity-0 ${stretch ? "bg-bg shadow-sm" : "bg-active"}`} />
      {items.map((t) => (
        <button key={t.key} type="button" role="tab" data-key={t.key} aria-selected={t.key === active} tabIndex={t.key === active ? 0 : -1} onClick={() => onPick(t.key)}
          className={`relative flex min-h-10 items-center justify-center gap-2 rounded-md px-3 whitespace-nowrap transition-colors duration-200 ${stretch ? "flex-1" : ""} ${t.key === active ? "font-semibold text-ink" : "font-medium text-ink-2"}`}>
          {t.label}
          {t.count !== undefined && <span className="text-[0.875rem] font-normal text-ink-2 tabular-nums">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}
