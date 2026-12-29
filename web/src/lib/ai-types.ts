export type AiProblem = { code: string; title: string; fix: string; detail: string; url: string | null };
export type AiRun = {
  id: number; status: "running" | "done" | "limit" | "stopped" | "crashed";
  total: number; read_count: number; failed_count: number; model: string | null; note: string | null;
  errors: AiProblem[]; started_at: string; updated_at: string; finished_at: string | null;
};
export type AiState = { run: AiRun | null; waiting: number; canStart: boolean; now: number };
