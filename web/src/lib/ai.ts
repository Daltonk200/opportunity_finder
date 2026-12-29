import "server-only";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, closeSync } from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AiRun, AiState } from "./ai-types";

// The reader is the Python collector. It can be started from the dashboard only where that
// project is on the same machine (your computer); online, GitHub Actions runs it instead.
const root = () => path.resolve(/* turbopackIgnore: true */ process.env.COLLECTOR_DIR || path.join(process.cwd(), ".."));
const python = () => path.join(root(), ".venv", "bin", "python");
export const canStart = () => existsSync(path.join(root(), "collector", "run.py")) && existsSync(python());

const STALE_MS = 4 * 60_000; // longest silence of a healthy run is one 120 s answer plus a 60 s wait

export async function aiState(db: SupabaseClient): Promise<AiState> {
  const [runs, waiting] = await Promise.all([
    db.from("ai_runs").select("*").order("id", { ascending: false }).limit(1),
    db.from("active_opportunities").select("id", { count: "exact", head: true }).in("ai_status", ["pending", "failed"]),
  ]);
  if (runs.error) throw new Error(runs.error.message);
  if (waiting.error) throw new Error(waiting.error.message);
  let run = (runs.data?.[0] ?? null) as AiRun | null;
  if (run?.status === "running" && Date.now() - Date.parse(run.updated_at) > STALE_MS) {
    run = { ...run, status: "crashed", errors: [{
      code: "crashed", title: "The reader stopped without finishing",
      fix: "The computer may have slept or restarted. Posts already read are saved; start it again to continue.", detail: "", url: null,
    }] };
  }
  return { run, waiting: waiting.count ?? 0, canStart: canStart(), now: Date.now() };
}

/** Starts the reader in the background. Fixed commands: nothing from the request reaches them. */
export async function startReader(job: "read" | "check-sites" = "read"): Promise<string | null> {
  if (!canStart()) return "The reader is not on this server. Online, it runs by itself every 6 hours.";
  const logs = path.join(root(), "logs");
  mkdirSync(logs, { recursive: true });
  const log = openSync(path.join(logs, "ai.log"), "a");
  try {
    const child = spawn(python(), ["-m", "collector.run", ...(job === "read" ? ["--ai-only", "--ai-limit", "1000"] : ["--check-sites"])], {
      cwd: root(), detached: true, stdio: ["ignore", log, log],
      // The collector reads its keys from .env, so a corrected key works without a restart.
      env: { PATH: process.env.PATH, HOME: process.env.HOME, LANG: process.env.LANG } as unknown as NodeJS.ProcessEnv,
    });
    return await new Promise((done) => {
      child.once("error", (e) => done(`The reader could not start: ${e.message}`));
      child.once("spawn", () => { child.unref(); done(null); });
    });
  } finally {
    closeSync(log);
  }
}
