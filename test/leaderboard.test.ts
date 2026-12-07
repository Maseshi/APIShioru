import { describe, expect, it } from "bun:test";
import { topLeaderboardEntries, updateIfUnchanged } from "../src/services/leaderboard";

it("ranks by level before selecting the top ten", () => {
  const entries = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`user${i}`, { level: 0, exp: 100 + i }]));
  entries.champion = { level: 5, exp: 1 };
  const top = topLeaderboardEntries(entries);
  expect(top).toHaveLength(10);
  expect(top[0][0]).toBe("champion");
});

describe("leaderboard edits", () => {
  it("allows matching updates and deletion", () => {
    const current = { exp: 10, level: 2 };
    expect(updateIfUnchanged(current, current, { exp: 25, level: 3 })).toEqual({ exp: 25, level: 3 });
    expect(updateIfUnchanged(current, current, null)).toBeNull();
  });
  it("rejects stale or missing records", () => {
    expect(updateIfUnchanged({ exp: 11, level: 2 }, { exp: 10, level: 2 }, null)).toBeUndefined();
    expect(updateIfUnchanged(null, { exp: 10, level: 2 }, { exp: 20, level: 2 })).toBeUndefined();
  });
});
