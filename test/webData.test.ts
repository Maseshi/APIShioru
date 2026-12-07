import { describe, expect, it } from "bun:test";
import { Elysia } from "elysia";
import { AdminAuditLogSchema } from "../src/schemas/adminAuditLog";
import { AdminRoleSchema } from "../src/schemas/adminAccess";
import { WebSessionSchema } from "../src/schemas/webSession";

describe("API-owned database schemas", () => {
  const app = new Elysia()
    .post("/session", () => "ok", { body: WebSessionSchema })
    .post("/role", () => "ok", { body: AdminRoleSchema })
    .post("/audit", () => "ok", { body: AdminAuditLogSchema });
  const send = (path: string, body: unknown) => app.handle(new Request(`http://localhost/${path}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }));

  it("describes valid sessions and rejects incomplete ones", async () => {
    expect((await send("session", { userId: "123", accessToken: "token", expiresAt: 1000 })).status).toBe(200);
    expect((await send("session", { userId: "123", expiresAt: 1000 })).status).toBe(422);
  });
  it("describes admin roles and audit records", async () => {
    expect((await send("role", "admin")).status).toBe(200);
    expect((await send("role", "owner")).status).toBe(422);
    const entry = { actor: "123", path: "guilds/456", action: "update", at: "2026-01-01", outcome: "success" };
    expect((await send("audit", entry)).status).toBe(200);
    expect((await send("audit", { ...entry, outcome: "unknown" })).status).toBe(422);
  });
});
