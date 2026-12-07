import { afterEach, describe, expect, it, mock } from "bun:test";
import { fetchUserGuilds } from "../src/services/discord";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("fetchUserGuilds", () => {
  it("includes owners, administrators and users who can manage the server", async () => {
    globalThis.fetch = mock(async () =>
      Response.json([
        { id: "1", name: "Owner", icon: null, owner: true, permissions: "0" },
        { id: "2", name: "Admin", icon: null, owner: false, permissions: "8" },
        { id: "3", name: "Manager", icon: null, owner: false, permissions: "32" },
        { id: "4", name: "Member", icon: null, owner: false, permissions: "0" },
        { id: "5", name: "Large", icon: null, owner: false, permissions: "1152921504606847008" },
      ])
    ) as typeof fetch;

    expect((await fetchUserGuilds("token")).map((guild) => guild.id)).toEqual([
      "1", "2", "3", "5",
    ]);
  });
});
