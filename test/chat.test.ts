import { describe, expect, it } from "bun:test";
import { hasNewScripts, normalizeChat, preserveGuildAiSetting } from "../src/services/chat";

describe("Realtime Database chat normalization", () => {
  it("restores empty fields omitted by Firebase", () => {
    expect(normalizeChat({ system: "hello" })).toEqual({ conversations: [], alternatives: [], system: "hello" });
    expect(normalizeChat(null)).toEqual({ conversations: [], alternatives: [], system: "" });
  });
  it("converts sparse Firebase arrays without losing order", () => {
    expect(normalizeChat({ conversations: { 3: { prompts: { 2: "world" }, replies: ["Hi"] }, 1: { prompts: ["hello"], replies: ["Hello"] } } })).toEqual({
      conversations: [{ prompts: ["hello"], replies: ["Hello"] }, { prompts: ["world"], replies: ["Hi"] }], alternatives: [], system: "",
    });
  });
});

describe("server AI preference", () => {
  it("retains saved values and preserves them when an older admin client omits the field", () => {
    expect(normalizeChat({ aiEnabled: false }).aiEnabled).toBe(false);
    expect(normalizeChat({}).aiEnabled).toBeUndefined();
    expect(preserveGuildAiSetting({ aiEnabled: false }, { conversations: [] })).toEqual({ conversations: [], aiEnabled: false });
    expect(preserveGuildAiSetting({ aiEnabled: false }, { aiEnabled: true }).aiEnabled).toBe(true);
  });
});

describe("chat script restrictions", () => {
  it("rejects new, changed, or duplicated scripts while allowing existing ones to be retained or removed", () => {
    const old = [{ script: "existing" }, { prompts: ["hello"] }];
    expect(hasNewScripts(old, [{ script: "new" }])).toBe(true);
    expect(hasNewScripts(old, [{ script: "existing" }, { script: "existing" }])).toBe(true);
    expect(hasNewScripts(old, [{ script: "existing" }])).toBe(false);
    expect(hasNewScripts(old, [])).toBe(false);
  });
});
