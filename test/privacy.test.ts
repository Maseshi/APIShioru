import { describe, expect, it } from "bun:test";
import type { Database } from "firebase-admin/database";
import { deleteSavedData } from "../src/services/privacy";

describe("admin data deletion", () => {
  it.each([
    ["users", { leaderboards: { a: { "123": {}, "456": {} }, b: { "456": {} } } }, ["users/123", "leaderboards/a/123"]],
    ["guilds", { users: { a: { guildLeveling: { "123": {}, "456": {} } }, b: { guildLeveling: { "456": {} } } } }, ["guilds/123", "leaderboards/123", "users/a/guildLeveling/123"]],
  ] as const)("deletes related %s data and records the action", async (kind, data, paths) => {
    let written: Record<string, unknown> = {};
    const database = { ref: (path?: string) => ({
      once: async () => ({ val: () => data[path as keyof typeof data] }),
      push: () => ({ key: "audit-id" }),
      update: async (updates: Record<string, unknown>) => { written = updates; },
    }) } as unknown as Database;
    await deleteSavedData(database, kind, "123", "999");
    for (const path of paths) expect(written[path]).toBeNull();
    expect(Object.keys(written)).toHaveLength(paths.length + 1);
    expect(written["admin/auditLogs/audit-id"]).toMatchObject({ actor: "999", path: `${kind}/123`, action: "delete" });
  });
});
