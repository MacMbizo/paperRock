import { afterEach, describe, expect, it } from "vitest";
import { askConfirm, askText, settle, subscribe, type DialogRequest } from "./dialogs";

let seen: DialogRequest[] = [];
let off: (() => void) | null = null;
const host = () => {
  off = subscribe((q) => (seen = q));
};

afterEach(() => {
  off?.();
  off = null;
  seen = [];
});

describe("dialogs", () => {
  it("declines instead of hanging when no host is mounted", async () => {
    expect(await askText({ title: "x" })).toBeNull();
    expect(await askConfirm({ title: "x" })).toBe(false);
  });

  it("resolves text, trimming and treating empty as cancel", async () => {
    host();
    const p = askText({ title: "Name" });
    expect(seen).toHaveLength(1);
    settle(seen[0], "  hello  ");
    expect(await p).toBe("hello");

    const q = askText({ title: "Name" });
    settle(seen[0], "   ");
    expect(await q).toBeNull();

    const c = askText({ title: "Name" });
    settle(seen[0], null);
    expect(await c).toBeNull();
    expect(seen).toHaveLength(0);
  });

  it("returns an empty string only when allowEmpty is set, and null still means cancel", async () => {
    host();
    const a = askText({ title: "Message", allowEmpty: true });
    settle(seen[0], "  ");
    expect(await a).toBe("");
    const b = askText({ title: "Message", allowEmpty: true });
    settle(seen[0], null);
    expect(await b).toBeNull();
  });

  it("resolves confirmations", async () => {
    host();
    const yes = askConfirm({ title: "Delete?", danger: true });
    settle(seen[0], true);
    expect(await yes).toBe(true);
    const no = askConfirm({ title: "Delete?" });
    settle(seen[0], false);
    expect(await no).toBe(false);
  });

  it("queues requests and shows them one at a time, in order", async () => {
    host();
    const a = askText({ title: "A" });
    const b = askConfirm({ title: "B" });
    expect(seen.map((r) => r.title)).toEqual(["A", "B"]);
    settle(seen[0], "first");
    expect(await a).toBe("first");
    expect(seen.map((r) => r.title)).toEqual(["B"]);
    settle(seen[0], true);
    expect(await b).toBe(true);
  });
});
