import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { seedSandbox } from "../../db/seed.js";
import { openDb, type Db } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { defineTool, ToolRegistry, type ToolContext } from "../../src/tools/registry.js";

let db: Db;
let ctx: ToolContext;

beforeEach(() => {
  db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: new Date("2026-12-10T10:00:00Z") });
  const repo = new Repo(db);
  ctx = { sandboxId: "demo", callId: "call_x", role: "callout", personId: "cg_lan", now: () => new Date(), repo, requestEnd: () => {} };
});

const echo = defineTool({
  name: "echo", description: "Echo text.", roles: ["callout"],
  input: z.strictObject({ text: z.string().min(1) }),
  run: ({ text }) => ({ ok: true, data: { text } }),
});
const slow = defineTool({
  name: "slow", description: "Never finishes.", roles: ["callout"], timeoutMs: 20,
  input: z.strictObject({}), run: () => new Promise(() => {}),
});
const boom = defineTool({
  name: "boom", description: "Throws.", roles: ["callout"],
  input: z.strictObject({}), run: () => { throw new Error("kaput"); },
});
const candidateOnly = defineTool({
  name: "candidate_only", description: "x", roles: ["candidate"],
  input: z.strictObject({}), run: () => ({ ok: true, data: null }),
});

describe("ToolRegistry", () => {
  const registry = new ToolRegistry([echo, slow, boom, candidateOnly]);

  it("exposes JSON-schema definitions only for the role", () => {
    const defs = registry.definitionsFor("callout");
    expect(defs.map((d) => d.name)).toEqual(["echo", "slow", "boom"]);
    expect(defs[0]?.inputSchema).toMatchObject({ type: "object", properties: { text: { type: "string" } }, required: ["text"] });
    expect(defs[0]?.inputSchema).not.toHaveProperty("$schema");
  });

  it("executes valid input and audits it", async () => {
    expect(await registry.execute("echo", { text: "hi" }, ctx)).toEqual({ ok: true, data: { text: "hi" } });
    const n = (db.prepare("SELECT COUNT(*) n FROM tool_calls WHERE name='echo' AND ok=1").get() as { n: number }).n;
    expect(n).toBe(1);
  });

  it("rejects invalid input, unknown tools and wrong roles", async () => {
    expect(await registry.execute("echo", { text: "" }, ctx)).toMatchObject({ ok: false, error: "invalid_input", retryable: true });
    expect(await registry.execute("nope", {}, ctx)).toMatchObject({ ok: false, error: "unknown_tool" });
    expect(await registry.execute("candidate_only", {}, ctx)).toMatchObject({ ok: false, error: "unknown_tool" });
  });

  it("times out and converts exceptions", async () => {
    expect(await registry.execute("slow", {}, ctx)).toMatchObject({ ok: false, error: "timeout", retryable: true });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(await registry.execute("boom", {}, ctx)).toMatchObject({ ok: false, error: "internal_error" });
      expect(spy).toHaveBeenCalledWith("tool boom failed", expect.objectContaining({ message: "kaput" }));
    } finally {
      spy.mockRestore();
    }
  });

  it("logs a run that rejects after its timeout already answered, instead of swallowing it", async () => {
    const late = defineTool({
      name: "late", description: "Fails after the timeout.", roles: ["callout"], timeoutMs: 10,
      input: z.strictObject({}), run: () => new Promise((_, reject) => setTimeout(() => reject(new Error("too late")), 40)),
    });
    const logged: unknown[][] = [];
    const r = new ToolRegistry([late], { log: (...args) => { logged.push(args); } });
    expect(await r.execute("late", {}, ctx)).toMatchObject({ ok: false, error: "timeout" });
    expect(logged).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(logged).toEqual([["tool late failed after its timeout", expect.objectContaining({ message: "too late" })]]);
  });
});
