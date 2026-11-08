import { describe, expect, it } from "vitest";
import { TEMPLATES, coerce, defaultsFor, missingRequired, parseSchema, problems, stringifySchema } from "./schema";

describe("schema", () => {
  it("round-trips every built-in template", () => {
    for (const t of TEMPLATES) expect(parseSchema(stringifySchema(t.schema))).toMatchObject(t.schema);
  });

  it("returns null for invalid input", () => {
    expect(parseSchema("just text")).toBeNull();
    expect(parseSchema("fields: nope")).toBeNull();
    expect(parseSchema(": : [")).toBeNull();
  });

  it("falls back to text for unknown field types", () => {
    const s = parseSchema("name: X\nfields:\n  - key: a\n    type: weird\n");
    expect(s?.fields[0].type).toBe("text");
  });

  it("reports missing required fields", () => {
    const s = parseSchema("name: X\nfields:\n  - {key: a, type: text, required: true}\n  - {key: t, type: tags, required: true}\n")!;
    expect(missingRequired(s, { a: "x", t: [] })).toEqual(["t"]);
    expect(missingRequired(s, { a: "x", t: ["k"] })).toEqual([]);
  });

  it("builds defaults and coerces values", () => {
    const s = TEMPLATES.find((t) => t.key === "tasks")!.schema;
    expect(defaultsFor(s)).toMatchObject({ status: "todo", tags: [] });
    expect(coerce({ key: "n", type: "number" }, "4")).toBe(4);
    expect(coerce({ key: "t", type: "tags" }, "a, b,")).toEqual(["a", "b"]);
  });

  it("validates skill names and description length", () => {
    const s = TEMPLATES.find((t) => t.key === "skills")!.schema;
    expect(problems(s, { name: "good-name", description: "ok" })).toEqual({});
    expect(problems(s, { name: "Bad Name", description: "ok" }).name).toMatch(/Must match/);
    expect(problems(s, { name: "x", description: "y".repeat(1025) }).description).toMatch(/Max 1024/);
    expect(problems(s, { name: "", description: "" })).toEqual({ name: "Required", description: "Required" });
  });

  it("marks agent and skill templates as exportable and parses exportKind", () => {
    expect(TEMPLATES.find((t) => t.key === "agents")!.schema.exportKind).toBe("agents");
    expect(TEMPLATES.find((t) => t.key === "skills")!.schema.exportKind).toBe("skills");
    expect(TEMPLATES.find((t) => t.key === "tasks")!.schema.exportKind).toBeUndefined();
    expect(parseSchema("name: X\nexportKind: nonsense\nfields: []\n")?.exportKind).toBeUndefined();
  });

  it("gives every template a body skeleton", () => {
    for (const t of TEMPLATES) expect(t.schema.template).toBeTruthy();
  });
});
