/** The shape of a page, only for a wait long enough to notice (.late): a quick page never flashes grey. */
export function Loading({ now = false }: { now?: boolean }) {
  return (
    <div role="status" aria-label="Loading" className={`${now ? "" : "late "}mx-auto w-full max-w-3xl px-4 pt-4 sm:px-6 lg:pt-8`}>
      <div className="skel h-40" /><div className="skel mt-5 h-10" />
      {[0, 1, 2, 3, 4].map((i) => <div key={i} className="mt-6 flex gap-3"><div className="skel size-12 shrink-0" /><div className="flex-1 space-y-2"><div className="skel h-5 w-11/12" /><div className="skel h-5 w-2/5" /></div></div>)}
    </div>
  );
}
