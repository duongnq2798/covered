import { describe, expect, it } from "vitest";
import { parseSimCommand } from "../../src/sim/commands.js";

describe("parseSimCommand", () => {
  it("parses commands and speech", () => {
    expect(parseSimCommand("I'm sick")).toEqual({ kind: "say", text: "I'm sick" });
    expect(parseSimCommand("/silence")).toEqual({ kind: "silence" });
    expect(parseSimCommand("/dtmf 1")).toEqual({ kind: "dtmf", digit: "1" });
    expect(parseSimCommand("/state")).toEqual({ kind: "state" });
    expect(parseSimCommand("/quit")).toEqual({ kind: "quit" });
    expect(parseSimCommand("   ")).toEqual({ kind: "empty" });
    expect(parseSimCommand("/dtmf")).toEqual({ kind: "say", text: "/dtmf" });
  });
});
