import { describe, expect, it } from "vitest";
import type { HubResource } from "./ipc";
import {
  hubKindLabel,
  hubStackCounts,
  matchesHubQuery,
  parseRecipeTarget,
  recipeStepMcpCall,
  sortHubResources,
} from "./hub";

const res = (over: Partial<HubResource>): HubResource => ({
  slug: "sample-tool",
  name: "Sample Tool",
  kind: "tool",
  stack: "General",
  stack_locked: false,
  role: "",
  description: "Helpful engineering tool",
  repo: "https://github.com/org/sample-tool",
  commit: "abc1234",
  install_cmd: "",
  run_cmd: "",
  tags: [],
  pinned: false,
  cached: true,
  subitems: [],
  safety_flags: [],
  updated: "2026-11-30",
  body: "",
  ...over,
});

describe("engineering hub helpers", () => {
  it("groups stack counts with subitem totals and General last", () => {
    const counts = hubStackCounts([
      res({ slug: "g", stack: "General" }),
      res({
        slug: "rb",
        stack: "Web UI Craft",
        subitems: [{ name: "dock", title: "Dock", description: "", rel_path: "src/Dock.tsx", tags: ["component"] }],
      }),
      res({
        slug: "dm",
        stack: "Web UI Craft",
        subitems: [
          { name: "linear", title: "Linear", description: "", rel_path: "linear/DESIGN.md", tags: ["spec"] },
          { name: "stripe", title: "Stripe", description: "", rel_path: "stripe/DESIGN.md", tags: ["spec"] },
        ],
      }),
    ]);
    expect(counts).toEqual([
      { stack: "Web UI Craft", count: 2, subitems: 3 },
      { stack: "General", count: 1, subitems: 0 },
    ]);
  });

  it("searches across resource fields, role, and nested sub-items, and sorts pinned first", () => {
    const a = res({ slug: "beta", name: "Beta", pinned: false });
    const b = res({
      slug: "alpha-bits",
      name: "React Bits",
      kind: "library",
      role: "Components",
      pinned: true,
      subitems: [{ name: "spotlightcard", title: "Spotlight Card", description: "Hover glow", rel_path: "Dock.tsx", tags: [] }],
    });
    expect(hubKindLabel("skill")).toBe("Skill repo");
    expect(hubKindLabel(b.kind)).toBe("Component / Motion lib");
    expect(matchesHubQuery(b, "spotlight")).toBe(true);
    expect(matchesHubQuery(b, "components")).toBe(true);
    expect(matchesHubQuery(a, "spotlight")).toBe(false);
    expect(sortHubResources([a, b]).map((x) => x.slug)).toEqual(["alpha-bits", "beta"]);
  });

  it("resolves cross-system recipe targets across Hub and Vault library", () => {
    expect(parseRecipeTarget("awesome-design-md")).toEqual({ kind: "hub", id: "awesome-design-md" });
    expect(parseRecipeTarget("skill:pwa-offline")).toEqual({ kind: "skill", id: "pwa-offline" });
    expect(parseRecipeTarget("command:a11y-audit")).toEqual({ kind: "command", id: "a11y-audit" });
    expect(recipeStepMcpCall({ resource: "agent:reviewer", role: "Audit", instruction: "", item: "" })).toBe(
      'get_agent("reviewer")',
    );
    expect(recipeStepMcpCall({ resource: "awesome-design-md", role: "Spec", instruction: "", item: "linear" })).toBe(
      'hub_get("awesome-design-md", "linear")',
    );
  });
});
