"use client";

import { useRouter } from "next/navigation";
import { startTransition } from "react";
import Notice from "@/components/Notice";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  const again = () => startTransition(() => { router.refresh(); reset(); }); // load it again, not the remembered failure
  return (
    <Notice art="stuck" title="This page could not load" text="Usually the database is not running or the connection dropped. On your own computer, run “supabase start” in the project folder, then try again.">
      <button className="btn btn-main" onClick={again}>Try again</button>
      <details className="w-full"><summary className="w-fit cursor-pointer text-ink-2">Technical detail</summary><code className="mt-1 block text-[0.875rem] [overflow-wrap:anywhere]">{error.message || error.digest}</code></details>
    </Notice>
  );
}
