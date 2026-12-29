import type { ReactNode } from "react";
import { Art, Logo } from "./ui/Icon";

/** Full page message (404, error): text beside the picture; on phones the figure stands on the bottom edge. */
export default function Notice({ art, title, text, children }: { art: "lost" | "stuck"; title: string; text: string; children: ReactNode }) {
  return (
    <main className="page-in mx-auto flex min-h-dvh max-w-4xl flex-col gap-8 px-5 pt-6 md:grid md:grid-cols-2 md:items-center md:py-12">
      <div><div className="flex items-center gap-2.5 font-semibold"><Logo />Opportunity Filter</div>
        <h1 className="mt-10 text-[1.875rem] leading-tight font-bold tracking-[-0.02em] text-balance">{title}</h1>
        <p className="mt-3 max-w-[40ch] text-pretty text-ink-2">{text}</p><div className="mt-6 flex flex-wrap gap-2">{children}</div></div>
      <Art name={art} className="mx-auto mt-auto w-full max-w-sm md:mt-0" />
    </main>
  );
}
