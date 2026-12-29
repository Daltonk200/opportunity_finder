// The shape of the page while it loads, so nothing jumps when it arrives.
export default function Loading() {
  return (
    <div role="status" aria-label="Loading" className="lg:grid lg:min-h-dvh lg:grid-cols-[16.5rem_minmax(0,1fr)]">
      <div className="hidden space-y-3 border-r border-line bg-side p-4 lg:block">{[70, 100, 80, 85, 60, 65].map((w, i) => <div key={i} className="skel h-7" style={{ width: `${w}%` }} />)}</div>
      <div className="mx-auto w-full max-w-3xl px-4 pt-16 sm:px-6 lg:pt-8">
        <div className="skel h-40" /><div className="skel mt-5 h-10" />
        {[0, 1, 2, 3, 4].map((i) => <div key={i} className="mt-6 flex gap-3"><div className="skel size-12 shrink-0" /><div className="flex-1 space-y-2"><div className="skel h-5 w-11/12" /><div className="skel h-5 w-2/5" /></div></div>)}
      </div>
    </div>
  );
}
