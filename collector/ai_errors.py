"""Turns every way an AI provider can fail into one clear message for people.

Shapes were taken from real answers and the providers' docs: Gemini reports a wrong key
as HTTP 400 (reason API_KEY_INVALID), OpenRouter can put an error inside a 200 answer.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

LABEL = {"gemini": "Gemini", "openrouter": "OpenRouter", "anthropic": "Claude", "openai": "OpenAI", "groq": "Groq",
         "mistral": "Mistral", "deepseek": "DeepSeek"}
KEY_VAR = {"gemini": "GEMINI_API_KEY", "openrouter": "OPENROUTER_API_KEY"}
MODEL_VAR = {"gemini": "GEMINI_MODEL", "openrouter": "OPENROUTER_MODELS"}
KEY_URL = {"gemini": "https://aistudio.google.com/apikey", "openrouter": "https://openrouter.ai/settings/keys",
           "anthropic": "https://platform.claude.com/settings/keys", "openai": "https://platform.openai.com/api-keys",
           "groq": "https://console.groq.com/keys", "mistral": "https://console.mistral.ai/api-keys",
           "deepseek": "https://platform.deepseek.com/api_keys"}

# What an error affects: the whole provider (every model shares the key), one model, one post,
# or nothing for good ("wait": try the same request again in a moment).
SCOPE = {
    "bad_key": "provider", "no_credit": "provider", "daily_limit": "provider", "no_network": "provider",
    "blocked": "model", "model_not_found": "model",
    "minute_limit": "wait", "provider_down": "wait",
    "bad_request": "post", "bad_answer": "post",
}


@dataclass
class AIError(Exception):
    code: str
    provider: str
    model: str
    detail: str = ""
    retry_after: float | None = None

    @property
    def scope(self) -> str:
        # Gemini counts its daily limit per model, OpenRouter for all free models together.
        if self.code == "daily_limit" and self.provider == "gemini":
            return "model"
        return SCOPE[self.code]

    def describe(self, member: bool = False) -> dict:
        """`member`: for the owner of a key added in the app, who has no .env file."""
        p, var = LABEL.get(self.provider, self.provider), KEY_VAR.get(self.provider, "the API key")
        title, fix = {
            "bad_key": (f"{p} does not accept your API key",
                        f"The key in {var} is wrong, incomplete or was deleted. Create a new one, paste it into the "
                        ".env file and try again."),
            "no_credit": (f"Your {p} account has no credit left",
                          "Add a few dollars, or raise the limit of this key. A month of reading costs well under a dollar."),
            "daily_limit": (f"Today's free {p} limit is used up",
                            "Nothing is broken. The remaining posts wait, and you can continue tomorrow. "
                            + ("A paid model has no daily limit and costs cents a month. " if self.provider == "openrouter" else "") +
                            "Adding a key from the other provider gives you a second free limit."),
            "minute_limit": (f"{p} is too busy for {self.model} right now",
                             "Too many requests in a short time. Wait a few minutes and try again."),
            "model_not_found": (f"The model {self.model} was not found",
                                f"The name is wrong or {p} retired it. Change {MODEL_VAR.get(self.provider)} in the "
                                ".env file, or empty it to use the default."),
            "blocked": (f"{p} refused access to {self.model}",
                        "The key works, but your account is not allowed to use this model. Check the privacy and "
                        "access settings of your account."),
            "provider_down": (f"{p} is not available right now",
                              "The problem is on their side. Try again in a few minutes."),
            "no_network": (f"Could not reach {p}", "Check the internet connection, then try again."),
            "bad_request": (f"{p} rejected the request", "See the technical detail below."),
            "bad_answer": (f"{self.model} gave answers that could not be read",
                           f"Try another model in {MODEL_VAR.get(self.provider)}."),
        }[self.code]
        if member:
            fix = {"bad_key": "It is wrong, incomplete or was deleted. Create a new one and replace it here.",
                   "no_credit": "Add credit at the provider, or raise the limit of this key there.",
                   "daily_limit": "Nothing is broken. It is used again tomorrow.",
                   "model_not_found": "The provider retired it, or your key cannot use it. Choose another model.",
                   "bad_answer": "Choose another model."}.get(self.code, fix)
        return {"code": self.code, "provider": self.provider, "model": self.model, "title": title, "fix": fix,
                "detail": redact(self.detail)[:300],
                "url": KEY_URL.get(self.provider) if self.code in ("bad_key", "no_credit", "blocked") else None}

    def __str__(self) -> str:
        d = self.describe()
        return f"{d['title']}. {d['fix']} [{self.code}] {d['detail']}".strip()


NO_KEY = {"code": "no_key", "provider": None, "model": None, "title": "No AI key is set",
          "fix": "Create an OpenRouter key, paste it after OPENROUTER_API_KEY= in the .env file and try again.",
          "detail": "", "url": KEY_URL["openrouter"]}


MEMBERS_OUT = {"code": "members_out", "provider": None, "model": None, "title": "No AI key can read right now",
               "fix": "The keys members added are over their budget or have a problem. Each owner sees the reason on the AI key page.",
               "detail": "", "url": None}
LOCKED = {"code": "locked", "provider": None, "model": None, "title": "This key can't be opened any more",
          "fix": "The lock of the app changed since you added it. Paste the key again.", "detail": "", "url": None}


def over_budget(spent: float, cap: float) -> dict:
    return {"code": "budget", "provider": None, "model": None, "title": f"This month's AI budget of ${cap:.2f} is used up",
            "fix": "Nothing is broken. Reading continues next month, or raise AI_MONTHLY_BUDGET in the .env file.",
            "detail": f"Spent this month: ${spent:.4f}", "url": None}


def redact(text: str) -> str:
    """Error texts are stored and shown: never let a key through."""
    return re.sub(r"(\bsk-|\bgsk_|AIza|AQ\.)[\w\-.*]+|(?i:bearer)\s+\S+", "<key>", text or "")


def _seconds(v) -> float | None:
    m = re.match(r"\s*(\d+(?:\.\d+)?)", str(v or ""))
    return float(m.group(1)) if m else None


def _error_body(body) -> tuple[str, dict]:
    err = body.get("error") if isinstance(body, dict) else None
    if isinstance(err, dict):
        meta = err.get("metadata") if isinstance(err.get("metadata"), dict) else {}
        msg = str(err.get("message") or "")
        raw = meta.get("raw")
        return (f"{msg}: {raw}" if raw else msg), err
    if not err and isinstance(body, dict):  # Mistral: {"detail": ...} or {"message": ...}
        err = body.get("message") or body.get("detail")
    return (str(err) if err else ""), {}


def from_response(provider: str, model: str, status: int, body, headers=None) -> AIError:
    msg, err = _error_body(body)
    low = msg.lower()
    details = [d for d in err.get("details") or [] if isinstance(d, dict)]
    retry = _seconds((headers or {}).get("Retry-After"))

    def e(code: str) -> AIError:
        return AIError(code, provider, model, f"HTTP {status}: {msg}" if msg else f"HTTP {status}", retry)

    if provider == "gemini":
        reasons = {d.get("reason") for d in details}
        if reasons & {"API_KEY_INVALID", "API_KEY_EXPIRED"} or "api key not valid" in low or "api key expired" in low:
            return e("bad_key")
        quotas = [str(v.get("quotaId", "")) for d in details for v in d.get("violations") or []]
        retry = next((s for d in details if (s := _seconds(d.get("retryDelay")))), retry)
        if status == 429:
            daily = any("perday" in q.lower() for q in quotas) or "limit: 0" in low
            return e("daily_limit" if daily else "minute_limit")
        if status == 403 and ("leaked" in low or "api key" in low):
            return e("bad_key")
    if status == 401 or "invalid x-api-key" in low:
        return e("bad_key")
    if any(x in low for x in ("insufficient_quota", "exceeded your current quota", "credit balance is too low", "insufficient balance")) \
            and provider != "gemini":
        return e("no_credit")
    if status == 402:
        return e("no_credit")
    if status == 403:
        return e("no_credit" if "limit" in low else "blocked")
    if status == 404:
        return e("blocked" if "data policy" in low or "privacy" in low else "model_not_found")
    if status == 429:
        return e("daily_limit" if "per-day" in low or "per day" in low or "daily" in low else "minute_limit")
    if status == 408 or status >= 500:
        return e("provider_down")
    if "model" in low and ("not a valid" in low or "not found" in low):
        return e("model_not_found")
    return e("bad_request")
