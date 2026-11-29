import { describe, expect, it } from "vitest";
import { defaultEmbedModel, scorePct, sortEmbeddingModels, statusText } from "./semantic";

describe("semantic helpers", () => {
  it("formats scores as clamped percentages", () => {
    expect(scorePct(0.8349)).toBe("83%");
    expect(scorePct(-0.2)).toBe("0%");
    expect(scorePct(1.4)).toBe("100%");
  });

  it("has a default model per provider", () => {
    expect(defaultEmbedModel("ollama")).toBe("nomic-embed-text");
    expect(defaultEmbedModel("gemini")).toBe("gemini-embedding-001");
    expect(defaultEmbedModel("openai")).toBe("text-embedding-3-small");
  });

  it("lists likely embedding models first", () => {
    expect(sortEmbeddingModels(["llama3.1:8b", "nomic-embed-text:latest", "qwen3:4b", "bge-m3"])).toEqual(["bge-m3", "nomic-embed-text:latest", "llama3.1:8b", "qwen3:4b"]);
  });

  it("describes index status", () => {
    expect(statusText({ total_notes: 5, indexed_notes: 0, chunks: 0, current: true })).toBe("Not built yet (5 notes).");
    expect(statusText({ total_notes: 5, indexed_notes: 5, chunks: 9, current: true })).toBe("5 of 5 notes indexed (9 passages).");
    expect(statusText({ total_notes: 5, indexed_notes: 3, chunks: 4, current: false })).toContain("2 note(s) not indexed");
    expect(statusText({ total_notes: 5, indexed_notes: 3, chunks: 4, current: false })).toContain("rebuild needed");
  });
});
