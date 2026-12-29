// The AI providers a member can bring a key for. The key is tested from the browser, directly at the
// provider: it does not pass through this website.
export type ProviderId = "openrouter" | "gemini" | "anthropic" | "openai" | "groq" | "mistral" | "deepseek";
export type Model = { id: string; month: number | null }; // rough dollars for a usual month
type Info = { label: string; keyUrl: string; starts?: RegExp; models: string; headers: (key: string) => Record<string, string>; best: RegExp[]; vendor?: string };

const bearer = (key: string) => ({ Authorization: `Bearer ${key}` });
export const PROVIDERS: Record<ProviderId, Info> = {
  openrouter: { label: "OpenRouter", keyUrl: "https://openrouter.ai/settings/keys", starts: /^sk-or-/, models: "https://openrouter.ai/api/v1/models", headers: bearer,
    best: [/^deepseek\/deepseek-v4\.1-flash-1214$/, /^google\/gemma-4-31b-it$/, /flash/] },
  gemini: { label: "Gemini (Google)", keyUrl: "https://aistudio.google.com/apikey", starts: /^(AIza|AQ\.)/, models: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", headers: (k) => ({ "x-goog-api-key": k }),
    best: [/^gemini-3\.5-flash-lite$/, /^gemini.*flash-lite$/, /flash/], vendor: "google" },
  anthropic: { label: "Claude (Anthropic)", keyUrl: "https://platform.claude.com/settings/keys", starts: /^sk-ant-/, models: "https://api.anthropic.com/v1/models?limit=100",
    headers: (k) => ({ "x-api-key": k, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" }), best: [/^claude-haiku-5/, /haiku/], vendor: "anthropic" },
  openai: { label: "OpenAI", keyUrl: "https://platform.openai.com/api-keys", models: "https://api.openai.com/v1/models", headers: bearer, best: [/^gpt-6-luna$/, /luna$/, /(mini|nano)$/], vendor: "openai" },
  groq: { label: "Groq", keyUrl: "https://console.groq.com/keys", starts: /^gsk_/, models: "https://api.groq.com/openai/v1/models", headers: bearer, best: [/gpt-oss-120b$/, /gpt-oss/, /llama/] },
  mistral: { label: "Mistral", keyUrl: "https://console.mistral.ai/api-keys", models: "https://api.mistral.ai/v1/models", headers: bearer, best: [/^mistral-small-latest$/, /small/], vendor: "mistralai" },
  deepseek: { label: "DeepSeek", keyUrl: "https://platform.deepseek.com/api_keys", models: "https://api.deepseek.com/models", headers: bearer, best: [/flash/, /chat/], vendor: "deepseek" },
};
export const isProvider = (v: string): v is ProviderId => Object.hasOwn(PROVIDERS, v);

/** Some keys say where they come from, so one is never sent to the wrong company. */
export const providerOf = (key: string) => (Object.keys(PROVIDERS) as ProviderId[]).find((p) => PROVIDERS[p].starts?.test(key)) ?? null;

const NOT_FOR_TEXT = /embed|tts|whisper|audio|image|moderation|realtime|dall-e|transcri|guard|ocr|codex|search|speech|sora|veo|imagen|lyria|robotics|live|computer-use|instruct-0914|babbage|davinci|voxtral|cyber|:batch|:tee/i;
const plain = (m: string) => m.toLowerCase().replace(/-(latest|\d{8}|\d{4}-\d\d-\d\d)$/, "").replaceAll(".", "-");
type Row = { id?: string; name?: string; pricing?: { prompt: string; completion: string }; supported_parameters?: string[]; supportedGenerationMethods?: string[] };

export class KeyError extends Error {}

async function ask(p: ProviderId, url: string, key: string): Promise<{ data?: Row[]; models?: Row[] }> {
  const { label, headers } = PROVIDERS[p];
  let r: Response;
  try {
    r = await fetch(url, { headers: headers(key), signal: AbortSignal.timeout(20_000), cache: "no-store", referrerPolicy: "no-referrer" });
  } catch {
    throw new KeyError(`We could not reach ${label}. Check your internet connection, or a blocker in your browser, and try again.`);
  }
  if (r.ok) return r.json();
  if (r.status === 429) throw new KeyError(`${label} is getting too many requests for this key. Wait a minute and try again.`);
  if (r.status >= 500) throw new KeyError(`${label} is not available right now. Try again in a few minutes.`);
  throw new KeyError(`${label} does not accept this key. Copy the whole key again, or create a new one.`);
}

/** Tests the key and returns the models it can use, the recommended one first. Throws KeyError with words for people. */
export async function checkKey(p: ProviderId, key: string): Promise<Model[]> {
  const info = PROVIDERS[p];
  if (p === "openrouter") await ask(p, "https://openrouter.ai/api/v1/key", key); // its model list is public and proves nothing
  const [own, prices] = await Promise.all([
    ask(p, info.models, key),
    // Public price list, asked without any key.
    fetch("https://openrouter.ai/api/v1/models", { referrerPolicy: "no-referrer" }).then((r) => r.json()).then((b: { data: Row[] }) => new Map(b.data.filter((m) => m.pricing && !m.id!.includes(":")).map((m) => [plain(m.id!), m.pricing!]))).catch(() => new Map<string, NonNullable<Row["pricing"]>>()),
  ]);
  const month = (id: string) => {
    const at = prices.get(plain(info.vendor ? `${info.vendor}/${id}` : id));
    if (id.endsWith(":free")) return 0;
    if (!at || Number(at.prompt) < 0) return null;
    return 600 * (3500 * Number(at.prompt) + 600 * Number(at.completion)) * (p === "groq" ? 2 : 1);
  };
  const ids = (own.data ?? own.models ?? [])
    .filter((m) => (!m.supportedGenerationMethods || m.supportedGenerationMethods.includes("generateContent")) && (!m.supported_parameters || m.supported_parameters.includes("structured_outputs")))
    .map((m) => (m.id ?? m.name ?? "").replace(/^models\//, "")).filter((id) => id && !NOT_FOR_TEXT.test(id));
  if (!ids.length) throw new KeyError(`The key works, but ${info.label} offers no model for it that can read text.`);
  const best = info.best.map((re) => ids.find((id) => re.test(id))).find(Boolean);
  return [...new Set(ids)].sort((a, b) => Number(b === best) - Number(a === best) || a.localeCompare(b)).map((id) => ({ id, month: month(id) }));
}
