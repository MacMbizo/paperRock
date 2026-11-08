import { describe, expect, it } from "vitest";
import { activeModel, presetFor, withModel } from "./providers";
import type { AiSettings } from "./ipc";

const base: AiSettings = {
  provider: "claude",
  claude_model: "c",
  ollama_url: "u",
  ollama_model: "o",
  openai_url: "https://api.groq.com/openai/v1/",
  openai_model: "g",
  embed_provider: "ollama",
  embed_model: "nomic-embed-text",
};

describe("providers", () => {
  it("reads and writes the model of the active provider only", () => {
    expect(activeModel(base)).toBe("c");
    expect(activeModel({ ...base, provider: "ollama" })).toBe("o");
    expect(withModel({ ...base, provider: "openai" }, "x")).toMatchObject({ openai_model: "x", claude_model: "c", ollama_model: "o" });
    expect(withModel({ ...base, provider: "ollama" }, "y").ollama_model).toBe("y");
  });

  it("recognises presets and custom URLs", () => {
    expect(presetFor(base.openai_url)).toBe("Groq");
    expect(presetFor("http://localhost:1234/v1")).toBe("Custom");
  });
});
