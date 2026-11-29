import type { AiSettings } from "./ipc";

/** Cosine similarity as a friendly percentage. Negative scores (unrelated/opposite) show as 0%. */
export const scorePct = (score: number): string => `${Math.round(Math.max(0, Math.min(1, score)) * 100)}%`;

export const EMBED_PROVIDER_LABEL: Record<AiSettings["embed_provider"], string> = {
  ollama: "Ollama (local)",
  gemini: "Google Gemini",
  openai: "OpenAI-compatible",
};

/** Sensible starting model when the embedding provider changes. */
export const defaultEmbedModel = (p: AiSettings["embed_provider"]): string =>
  p === "ollama" ? "nomic-embed-text" : p === "gemini" ? "gemini-embedding-001" : "text-embedding-3-small";

/** Heuristic: models whose name suggests they produce embeddings (shown first in the picker). */
export const looksLikeEmbeddingModel = (id: string): boolean => /embed|bge|e5|minilm|gte|arctic/i.test(id);

export function sortEmbeddingModels(ids: string[]): string[] {
  return [...ids].sort((a, b) => Number(looksLikeEmbeddingModel(b)) - Number(looksLikeEmbeddingModel(a)) || a.localeCompare(b));
}

/** Human text for the index status line. */
export function statusText(s: { total_notes: number; indexed_notes: number; chunks: number; current: boolean }): string {
  if (s.indexed_notes === 0) return `Not built yet (${s.total_notes} notes).`;
  const stale = s.current ? "" : " Built with a different embedding model — rebuild needed.";
  const behind = s.indexed_notes < s.total_notes ? ` ${s.total_notes - s.indexed_notes} note(s) not indexed yet.` : "";
  return `${s.indexed_notes} of ${s.total_notes} notes indexed (${s.chunks} passages).${behind}${stale}`;
}
