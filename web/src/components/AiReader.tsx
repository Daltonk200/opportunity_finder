"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { AiProblem, AiState } from "@/lib/ai-types";
import Link from "next/link";
import { Art, Icon } from "./ui/Icon";

// Problems a member can solve by adding a key.
const OWN_KEY = new Set(["no_key", "no_credit", "budget", "daily_limit", "bad_key", "members_out"]);

/** Says what the AI is doing with the unread posts, and exactly why when it cannot go on. */
export default function AiReader({ initial }: { initial: AiState }) {
  const router = useRouter();
  const [s, setS] = useState(initial);
  const [startedFrom, setStartedFrom] = useState<number | null>(null); // run id before the click
  const [problem, setProblem] = useState<AiProblem | null>(null);
  const refreshedAt = useRef(initial.run?.read_count ?? 0);
  const running = s.run?.status === "running";
  const starting = startedFrom !== null;
  const live = running || starting;

  useEffect(() => { if (!live) setS(initial); }, [initial]); // eslint-disable-line react-hooks/exhaustive-deps

  // Back on a remembered page: a reader started before may be running or done by now.
  useEffect(() => {
    if (initial.canStart) fetch("/api/ai", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((next) => { if (next) setS(next); }).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!live) return;
    let on = true, misses = 0;
    const began = Date.now();
    const tick = async () => {
      try {
        const r = await fetch("/api/ai", { cache: "no-store" });
        const next = await r.json();
        if (!on) return;
        if (!r.ok) throw new Error(next.error);
        misses = 0;
        setS(next);
        const fresh = next.run && next.run.id !== startedFrom;
        if (starting && fresh) setStartedFrom(null);
        else if (starting && Date.now() - began > 20_000) {
          setStartedFrom(null);
          setProblem({ code: "no_start", title: "The reader did not start", fix: "Open logs/ai.log in the project folder: the last lines say why.", detail: "", url: null });
        }
        // Show newly read posts now and then, and once at the end.
        const read = next.run?.read_count ?? 0;
        if (fresh && (next.run.status !== "running" || read - refreshedAt.current >= 10)) { refreshedAt.current = read; router.refresh(); }
      } catch (e) {
        if (on && ++misses >= 3) {
          setStartedFrom(null);
          setProblem({ code: "status", title: "Lost contact with the app", fix: "Reload the page. The reader may still be working.", detail: (e as Error).message, url: null });
        }
      }
    };
    const id = setInterval(tick, starting ? 1000 : 3000);
    return () => { on = false; clearInterval(id); };
  }, [live, starting, startedFrom, router]);

  const start = async () => {
    setProblem(null);
    refreshedAt.current = 0;
    setStartedFrom(s.run?.id ?? 0);
    try {
      const r = await fetch("/api/ai", { method: "POST" });
      if (!r.ok) throw new Error((await r.json()).error);
    } catch (e) {
      setStartedFrom(null);
      setProblem({ code: "no_start", title: "The reader did not start", fix: (e as Error).message, detail: "", url: null });
    }
  };

  if (live) return <Working s={s} starting={starting} />;
  if (!s.waiting && !problem) return null;

  const run = s.run;
  const failed = run && (run.status === "stopped" || run.status === "crashed");
  const problems = problem ? [problem] : failed ? run.errors : [];
  const limitOnly = problems.length > 0 && problems.some((p) => p.code === "budget" || p.code === "daily_limit" || p.code === "minute_limit");
  const button = s.canStart && (
    <button className="btn btn-main max-sm:w-full" onClick={start}>{problems.length ? "Try again" : run?.read_count ? "Read the rest" : "Read them now"}</button>
  );

  if (problems.length) {
    return (
      <section aria-label="AI reader" className={`rounded-lg px-4 py-4 sm:px-5 ${limitOnly ? "bg-amber-bg" : "bg-red-bg"}`}>
        <ul className="space-y-4">
          {problems.map((p, i) => (
            <li key={i} className="flex gap-3">
              <Icon name={limitOnly ? "clock" : "alert"} className={`mt-0.5 ${limitOnly ? "text-amber" : "text-red"}`} />
              <div className="min-w-0 max-w-[65ch]">
                <p className="font-semibold">{p.title}</p>
                <p>{p.fix}</p>
                {p.url && <a href={p.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex min-h-9 items-center gap-1.5 font-medium underline underline-offset-4">
                  {p.code === "bad_key" || p.code === "no_key" ? "Get a new key" : "Open account settings"}<Icon name="open" size={16} /></a>}
                {OWN_KEY.has(p.code) && <Link href="/ai" className="mt-1 mr-5 inline-flex min-h-9 items-center gap-1.5 font-medium underline underline-offset-4">Use your own key<Icon name="key" size={16} /></Link>}
                {p.detail && <details className="mt-1"><summary className="w-fit cursor-pointer text-ink-2">Technical detail</summary>
                  <code className="mt-1 block text-[0.875rem] [overflow-wrap:anywhere]">{p.detail}</code></details>}
              </div>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3 sm:pl-8">
          {button}
          <p className="text-ink-2">{run?.read_count ? `${run.read_count} read before it stopped, ` : ""}{s.waiting} still waiting</p>
        </div>
      </section>
    );
  }
  return (
    <section aria-label="AI reader" className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg bg-panel px-4 py-3 sm:px-5">
      <Icon name="book" className="text-ink-2" />
      <p className="min-w-0 flex-1 basis-56">
        <span className="font-semibold">{s.waiting} {s.waiting === 1 ? "post waits" : "posts wait"} for the AI.</span>{" "}
        {s.canStart ? "It reads who can apply, so they can leave Check yourself." : "It reads new posts by itself every 6 hours."}
      </p>
      {button}
    </section>
  );
}

function Working({ s, starting }: { s: AiState; starting: boolean }) {
  const run = starting ? null : s.run;
  const seen = run ? run.read_count + run.failed_count : 0;
  const part = run?.total ? seen / run.total : 0;
  const secs = run && seen >= 3 ? ((s.now - Date.parse(run.started_at)) / 1000 / seen) * (run.total - seen) : null;
  return (
    <section aria-label="AI reader" className="relative overflow-hidden rounded-lg bg-panel px-4 py-4 sm:px-5">
      <div className="min-w-0 pr-24 sm:pr-32">
        <p className="font-semibold" aria-live="polite">{run ? `Reading posts: ${seen} of ${run.total}` : "Starting the reader…"}</p>
        <p className="text-ink-2">
          {run?.note ?? (secs === null ? "You can keep using the app meanwhile." : secs < 90 ? "About a minute left." : `About ${Math.round(secs / 60)} minutes left. You can keep using the app.`)}
        </p>
      </div>
      <div role="progressbar" aria-label="Posts read" aria-valuemin={0} aria-valuemax={run?.total ?? 0} aria-valuenow={seen} className="mt-3 mr-24 h-1.5 overflow-hidden rounded-full bg-line-strong sm:mr-32">
        <div className="h-full origin-left rounded-full bg-accent transition-transform duration-700 ease-out-soft" style={{ transform: `scaleX(${part})` }} />
      </div>
      {!!run?.failed_count && <p className="mt-2 pr-24 text-ink-2 sm:pr-32">{run.failed_count} could not be read and will be tried again.</p>}
      <Art name="reader" className="bob absolute right-2 -bottom-2 w-24 sm:right-3 sm:w-32" />
    </section>
  );
}
