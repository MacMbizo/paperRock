import type { AiSettings } from "./ipc";

export const OPENAI_PRESETS: { label: string; url: string }[] = [
  { label: "OpenAI", url: "https://api.openai.com/v1" },
  { label: "OpenRouter", url: "https://openrouter.ai/api/v1" },
  { label: "Groq", url: "https://api.groq.com/openai/v1" },
  { label: "Mistral", url: "https://api.mistral.ai/v1" },
  { label: "Together", url: "https://api.together.xyz/v1" },
];

export const PROVIDER_LABEL: Record<AiSettings["provider"], string> = {
  claude: "Claude",
  gemini: "Google Gemini",
  openai: "OpenAI-compatible",
  ollama: "Ollama (local)",
};

/** The model currently selected for the active provider. */
export function activeModel(s: AiSettings): string {
  if (s.provider === "ollama") return s.ollama_model;
  if (s.provider === "gemini") return s.gemini_model;
  if (s.provider === "openai") return s.openai_model;
  return s.claude_model;
}

export function withModel(s: AiSettings, model: string): AiSettings {
  if (s.provider === "ollama") return { ...s, ollama_model: model };
  if (s.provider === "gemini") return { ...s, gemini_model: model };
  if (s.provider === "openai") return { ...s, openai_model: model };
  return { ...s, claude_model: model };
}

/** Preset label for a base URL, or "Custom". Trailing slashes are ignored. */
export function presetFor(url: string): string {
  const u = url.trim().replace(/\/+$/, "");
  return OPENAI_PRESETS.find((p) => p.url === u)?.label ?? "Custom";
}
