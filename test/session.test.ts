import { describe, expect, it } from "bun:test";
import { Elysia } from "elysia";
import { jwtPlugin } from "../src/services/jwt";
import { createApp } from "../src/index";
import { cleanupExpiredSessions, getActiveSession, SESSION_CLEANUP_BATCH_SIZE } from "../src/services/session";
import { cronRoutes } from "../src/routes/cron";
import type { Database } from "firebase-admin/database";

describe("session JWT", () => {
  it("sets a server-verified expiration", async () => {
    const app = new Elysia().use(jwtPlugin).get("/token", async ({ jwt }) => ({ token: await jwt.sign({ userId: "123", username: "test", avatar: null, globalName: null, jti: "a".repeat(64) }) })).get("/verify", async ({ jwt, query }) => jwt.verify(query.token));
    const tokenResponse = await app.handle(new Request("http://localhost/token"));
    const { token } = await tokenResponse.json();
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
    expect(payload.exp - payload.iat).toBe(7 * 24 * 60 * 60);
    expect(payload.accessToken).toBeUndefined();
    expect(payload.jti).toBe("a".repeat(64));
    const verified = await app.handle(new Request(`http://localhost/verify?token=${token}`));
    expect((await verified.json()).userId).toBe("123");
  });
  it("rejects legacy sessions without an expiration", async () => {
    const signer = new Elysia().use(jwtPlugin).get("/token", async ({ jwt }) => ({ token: await jwt.sign({ userId: "123", username: "test", avatar: null, globalName: null, exp: undefined }) }));
    const { token } = await (await signer.handle(new Request("http://localhost/token"))).json();
    const app = createApp();
    for (const path of ["/api/me", "/api/admin/me", "/api/guilds/123"]) {
      const response = await app.handle(new Request(`http://localhost${path}`, { headers: { cookie: `token=${token}` } }));
      expect(response.status).toBe(401);
    }
  });
  it("rejects cross-origin guild changes before accessing Discord or Firebase", async () => {
    const signer = new Elysia().use(jwtPlugin).get("/token", async ({ jwt }) => ({ token: await jwt.sign({ userId: "123", username: "test", avatar: null, globalName: null }) }));
    const { token } = await (await signer.handle(new Request("http://localhost/token"))).json();
    const app = createApp();
    const response = await app.handle(new Request("http://localhost/api/guilds/123/chat", { method: "PUT", headers: { cookie: `token=${token}`, origin: "https://untrusted.example", "content-type": "application/json" }, body: JSON.stringify({ conversations: [] }) }));
    expect(response.status).toBe(403);
  });
  it("accepts only a matching, unexpired server-side session", async () => {
    let stored: unknown = { userId: "123", accessToken: "server-secret", expiresAt: Date.now() + 60_000 };
    const database = { ref: () => ({ once: async () => ({ val: () => stored }) }) } as unknown as Database;
    const payload = { userId: "123", jti: "a".repeat(64), exp: Math.floor(Date.now() / 1000) + 60 };
    expect(await getActiveSession(payload, database)).toEqual({ accessToken: "server-secret" });
    stored = null;
    expect(await getActiveSession(payload, database)).toBeNull();
    stored = { userId: "456", accessToken: "server-secret", expiresAt: Date.now() + 60_000 };
    expect(await getActiveSession(payload, database)).toBeNull();
    stored = { userId: "123", accessToken: "server-secret", expiresAt: Date.now() - 1 };
    expect(await getActiveSession(payload, database)).toBeNull();
  });
});

describe("expired session cleanup", () => {
  it("only deletes sessions that are still expired when the transaction runs", async () => {
    const records: Record<string, { expiresAt: number }> = {
      expired: { expiresAt: 900 }, renewed: { expiresAt: 1500 }, active: { expiresAt: 2000 },
    };
    const selected = ["expired", "renewed"];
    let limit = 0;
    const ref = {
      orderByChild: (field: string) => { expect(field).toBe("expiresAt"); return ref; },
      startAt: (value: number) => { expect(value).toBe(0); return ref; },
      endAt: (value: number) => { expect(value).toBe(1000); return ref; },
      limitToFirst: (value: number) => { limit = value; return ref; },
      once: async () => ({ forEach: (fn: (child: { key: string }) => void) => selected.forEach(key => fn({ key })) }),
      child: (key: string) => ({ transaction: async (update: (value: unknown) => unknown) => {
        const next = update(records[key]);
        if (next === null) { delete records[key]; return { committed: true }; }
        return { committed: false };
      } }),
    };
    const database = { ref: (path: string) => { expect(path).toBe("webSessions"); return ref; } } as unknown as Database;
    expect(await cleanupExpiredSessions(database, 1000)).toBe(1);
    expect(limit).toBe(SESSION_CLEANUP_BATCH_SIZE);
    expect(records).toEqual({ renewed: { expiresAt: 1500 }, active: { expiresAt: 2000 } });
  });

  it("rejects unconfigured and unauthorized cron requests", async () => {
    const original = process.env.CRON_SECRET;
    const app = new Elysia().use(cronRoutes);
    const request = (authorization?: string) => app.handle(new Request("http://localhost/api/cron/cleanup-sessions", { headers: authorization ? { authorization } : {} }));
    try {
      delete process.env.CRON_SECRET;
      expect((await request()).status).toBe(503);
      process.env.CRON_SECRET = "x".repeat(32);
      expect((await request()).status).toBe(401);
      expect((await request(`Bearer ${"y".repeat(32)}`)).status).toBe(401);
    } finally {
      if (original === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = original;
    }
  });
});
