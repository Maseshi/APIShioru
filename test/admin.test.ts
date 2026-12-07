import { describe, expect, it } from "bun:test";
import { createApp } from "../src/index";

const app = createApp();
describe("Admin authorization", () => {
  for (const path of ["me", "overview", "statistics", "chat", "guilds", "users", "issues", "access", "audit-logs", "guilds/123/leaderboard"]) {
    it(`rejects anonymous GET ${path}`, async () => {
      const response = await app.handle(new Request(`http://localhost/api/admin/${path}`));
      expect(response.status).toBe(401);
    });
  }
  for (const section of ["language", "djs", "antibot", "captcha", "notification"]) {
    it(`rejects anonymous access to server ${section} settings`, async () => {
      for (const method of ["GET", "PUT"]) {
        const path = `http://localhost/api/admin/guilds/123/settings/${section}${method === "PUT" && section === "notification" ? "/guildMemberAdd" : ""}`;
        const response = await app.handle(new Request(path, { method, ...(method === "PUT" ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enable: true }) } : {}) }));
        expect(response.status).toBe(401);
      }
    });
  }
  it("rejects anonymous changes to a server AI setting", async () => {
    const res = await app.handle(new Request("http://localhost/api/admin/guilds/123/chat", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversations: [], alternatives: [], system: "", aiEnabled: false }) }));
    expect(res.status).toBe(401);
  });
  it("rejects invalid sessions", async () => {
    const response = await app.handle(new Request("http://localhost/api/admin/me", { headers: { cookie: "token=invalid" } }));
    expect(response.status).toBe(401);
  });
  it("rejects anonymous access changes", async () => {
    const response = await app.handle(new Request("http://localhost/api/admin/access/123", { method: "PUT" }));
    expect(response.status).toBe(401);
  });
  for (const method of ["PUT", "DELETE"]) {
    it(`rejects anonymous ${method} of leaderboard entries`, async () => {
      const response = await app.handle(new Request("http://localhost/api/admin/guilds/123/leaderboard/456", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(method === "PUT" ? { expected: { exp: 1, level: 1 }, value: { exp: 2, level: 1 } } : { expected: { exp: 1, level: 1 } }),
      }));
      expect(response.status).toBe(401);
    });
  }
  for (const path of ["guilds/123", "users/123"]) {
    it(`rejects anonymous deletion of ${path}`, async () => {
      const response = await app.handle(new Request(`http://localhost/api/admin/${path}`, { method: "DELETE" }));
      expect(response.status).toBe(401);
    });
  }
});
