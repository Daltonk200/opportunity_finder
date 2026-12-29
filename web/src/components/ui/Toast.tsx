"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./Icon";
import { usePresence } from "./motion";

type Toast = { text: string; bad?: boolean; undo?: () => void };
const Ctx = createContext<(t: Toast) => void>(() => {});
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = useCallback((t: Toast) => {
    setToast(t); setOpen(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(false), t.bad ? 8000 : 5000);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  const { mounted, state } = usePresence(open, 180);
  return (
    <Ctx.Provider value={show}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 flex justify-center">
        {mounted && toast && (
          <div data-state={state} style={{ "--from": "12px", "--origin": "bottom" } as React.CSSProperties}
            className="pop pointer-events-auto flex max-w-md items-center gap-3 rounded-lg bg-ink py-1.5 pr-2 pl-4 text-bg shadow-pop">
            {toast.bad && <Icon name="alert" size={18} />}
            <span className="py-1.5">{toast.text}</span>
            {toast.undo && <button className="btn min-h-9 px-3 underline underline-offset-4" onClick={() => { toast.undo?.(); setOpen(false); }}>Undo</button>}
          </div>
        )}
      </div>
    </Ctx.Provider>
  );
}
