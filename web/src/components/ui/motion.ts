"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** Keeps a popup mounted while it animates out; data-state drives .pop / .drawer / .scrim. */
export function usePresence(open: boolean, exitMs = 200) {
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (open) {
      setMounted(true);
      let second = 0;
      const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => setVisible(true)); });
      return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
    }
    setVisible(false);
    const id = setTimeout(() => setMounted(false), exitMs);
    return () => clearTimeout(id);
  }, [open, exitMs]);
  return { mounted, state: visible ? ("open" as const) : ("closed" as const) };
}

const EASE = "cubic-bezier(0.23, 1, 0.32, 1)";

/** The sliding marker of a tab row or menu: it moves to the child with data-key={selected}. */
export function useThumb<T extends HTMLElement>(selected: string) {
  const list = useRef<T>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const last = useRef<string | null>(null);
  useLayoutEffect(() => {
    const place = (animate: boolean) => {
      const el = thumb.current;
      const tab = list.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(selected)}"]`);
      if (!el) return;
      el.style.opacity = tab ? "1" : "0";
      if (!tab) return;
      el.style.transition = animate ? `transform 300ms ${EASE}, width 300ms ${EASE}, height 300ms ${EASE}` : "none";
      el.style.width = `${tab.offsetWidth}px`;
      el.style.height = `${tab.offsetHeight}px`;
      el.style.transform = `translate(${tab.offsetLeft}px, ${tab.offsetTop}px)`;
    };
    place(last.current !== null && last.current !== selected);
    last.current = selected;
    let first = true; // the observer's first call would cut the slide short
    const ro = new ResizeObserver(() => { if (!first) place(false); first = false; });
    if (list.current) ro.observe(list.current);
    return () => ro.disconnect();
  }, [selected]);
  return { list, thumb };
}
