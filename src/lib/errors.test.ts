import { describe, expect, it } from "vitest";
import { friendlyError } from "./errors";

describe("friendlyError", () => {
  it("explains known errors and keeps the detail", () => {
    const t = friendlyError('no proposal "x" in the inbox');
    expect(t).toMatch(/already handled/);
    expect(t).toMatch(/Details: no proposal/);
    expect(friendlyError(new Error("error sending request for url"))).toMatch(/Ollama/);
    expect(friendlyError("HTTP 401: invalid x-api-key")).toMatch(/API key/);
    expect(friendlyError("Gemini API error: API key not valid. Please pass a valid API key.")).toMatch(/API key/);
  });
  it("falls back to the raw text", () => {
    expect(friendlyError("weird")).toBe("Something went wrong: weird");
    expect(friendlyError("")).toBe("Something went wrong.");
  });
});
