import { timingSafeEqual } from "node:crypto";
import { Elysia } from "elysia";
import { cleanupExpiredSessions } from "../services/session";

export const cronRoutes = new Elysia({ prefix: "/api/cron" })
  .get("/cleanup-sessions", async ({ request, set }) => {
    const secret = process.env.CRON_SECRET;
    if (!secret || secret.length < 32) { set.status = 503; return { error: "Cleanup is not configured" }; }
    const expected = Buffer.from(`Bearer ${secret}`);
    const actual = Buffer.from(request.headers.get("authorization") ?? "");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      set.status = 401; return { error: "Unauthorized" };
    }
    try {
      return { deleted: await cleanupExpiredSessions() };
    } catch (error) {
      console.error("Session cleanup failed:", error);
      set.status = 503; return { error: "Session cleanup failed" };
    }
  });
