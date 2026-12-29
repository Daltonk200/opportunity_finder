"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { Icon } from "./Icon";
import { usePresence } from "./motion";

/** A closer look or a short task: panel from the right on desktop, bottom sheet on phones
 *  (drag the top bar down to close). A modal <dialog>, so focus and Escape are the browser's.
 *  `footer` stays pinned, so the main action never needs a scroll. */
export function Drawer({ open, onClose, title, hideTitle = false, footer, children }: {
  open: boolean; onClose: () => void; title: string; hideTitle?: boolean; footer?: ReactNode; children: ReactNode;
}) {
  const { mounted, state } = usePresence(open, 280);
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; at: number } | null>(null);
  const id = useId();

  useEffect(() => {
    const d = dialog.current;
    if (mounted && d && !d.open) d.showModal();
  }, [mounted]);

  if (!mounted) return null;
  const end = (y: number, time: number) => {
    const el = panel.current, from = drag.current;
    drag.current = null;
    if (!el || !from) return;
    delete el.dataset.drag;
    el.style.transform = "";
    const moved = y - from.y;
    if (moved > 120 || (moved > 24 && moved / (time - from.at) > 0.5)) onClose();
  };
  return (
    <dialog ref={dialog} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden bg-transparent backdrop:bg-transparent">
      <div data-state={state} onClick={onClose} className="scrim absolute inset-0" />
      <div ref={panel} data-state={state} data-side="auto"
        className="drawer absolute inset-x-0 bottom-0 flex max-h-[92dvh] flex-col rounded-t-xl bg-bg shadow-pop sm:inset-y-0 sm:left-auto sm:max-h-none sm:w-[30rem] sm:rounded-none sm:border-l sm:border-line">
        <div className="shrink-0 touch-none sm:touch-auto"
          onPointerDown={(e) => {
            if (window.innerWidth >= 640 || (e.target as Element).closest("button")) return;
            drag.current = { y: e.clientY, at: e.timeStamp };
            e.currentTarget.setPointerCapture(e.pointerId);
            if (panel.current) panel.current.dataset.drag = "";
          }}
          onPointerMove={(e) => { if (drag.current && panel.current) panel.current.style.transform = `translateY(${Math.max(0, e.clientY - drag.current.y)}px)`; }}
          onPointerUp={(e) => end(e.clientY, e.timeStamp)} onPointerCancel={(e) => end(drag.current?.y ?? 0, e.timeStamp)}>
          <span aria-hidden className="mx-auto mt-2 block h-1 w-10 rounded-full bg-line-strong sm:hidden" />
          <div className={`flex items-center gap-3 py-2 pr-2 pl-5 sm:pt-3 sm:pl-6 ${hideTitle ? "-mb-11 sm:-mb-10" : ""}`}>
            <h2 id={id} className={`mr-auto text-[1.125rem] font-semibold ${hideTitle ? "sr-only" : ""}`}>{title}</h2>
            <button type="button" className="btn btn-icon relative z-10 ml-auto bg-bg" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6 sm:px-6">{children}</div>
        {footer && <div className="shrink-0 border-t border-line px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">{footer}</div>}
      </div>
    </dialog>
  );
}
