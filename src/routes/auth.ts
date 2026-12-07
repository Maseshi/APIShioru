import { Elysia } from "elysia";
import { jwtPlugin } from "../services/jwt";
import { exchangeCode, fetchUser } from "../services/discord";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { db } from "../services/firebase";
import { SESSION_TTL_SECONDS } from "../services/session";
import type { WebSession } from "../schemas/webSession";

const DISCORD_AUTH_URL = "https://discord.com/api/oauth2/authorize";

export const authRoutes = new Elysia({ prefix: "/auth" })
  .use(jwtPlugin)
  .get("/login", ({ redirect, cookie: { oauth_state } }) => {
    const state = randomBytes(32).toString("hex");
    oauth_state.set({ value: state, httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 600, path: "/auth" });
    const params = new URLSearchParams({
      client_id: process.env.DISCORD_CLIENT_ID!,
      redirect_uri: process.env.DISCORD_REDIRECT_URI!,
      response_type: "code",
      scope: "identify guilds",
      state,
    });

    return redirect(`${DISCORD_AUTH_URL}?${params}`);
  })
  .get("/callback", async ({ query, jwt, cookie: { token, oauth_state }, redirect }) => {
    const code = query.code;

    if (!code) {
      return redirect(`${process.env.FRONTEND_URL}?error=no_code`);
    }

    const expected = String(oauth_state.value ?? "");
    const actual = typeof query.state === "string" ? query.state : "";
    oauth_state.set({ value: "", httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 0, path: "/auth" });
    if (!/^[a-f0-9]{64}$/.test(expected) || !/^[a-f0-9]{64}$/.test(actual) || !timingSafeEqual(Buffer.from(expected), Buffer.from(actual))) {
      return redirect(`${process.env.FRONTEND_URL}?error=invalid_state`);
    }

    try {
      const { access_token } = await exchangeCode(code);
      const user = await fetchUser(access_token);

      if (!db) throw new Error("Database unavailable");
      const sessionId = randomBytes(32).toString("hex");
      const expiresAt = Date.now() + SESSION_TTL_SECONDS * 1000;
      const session: WebSession = { userId: user.id, accessToken: access_token, expiresAt };
      await db.ref(`webSessions/${sessionId}`).set(session);
      const jwtToken = await jwt.sign({
        jti: sessionId,
        userId: user.id,
        username: user.username,
        avatar: user.avatar,
        globalName: user.global_name,
      });

      token.set({
        value: jwtToken,
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
        maxAge: SESSION_TTL_SECONDS,
        path: "/",
      });

      return redirect(`${process.env.FRONTEND_URL}/dashboard`);
    } catch (error) {
      console.error("OAuth2 callback error:", error);
      return redirect(`${process.env.FRONTEND_URL}?error=auth_failed`);
    }
  })
  .post("/logout", async ({ request, set, jwt, cookie: { token } }) => {
    if (token.value && request.headers.get("origin") !== (process.env.FRONTEND_URL ?? "http://localhost:5173")) {
      set.status = 403;
      return { error: "Invalid origin" };
    }
    if (token.value) {
      const payload = await jwt.verify(String(token.value));
      if (payload && typeof payload.jti === "string" && /^[a-f0-9]{64}$/.test(payload.jti)) {
        if (!db) { set.status = 503; return { error: "Session service unavailable" }; }
        await db.ref(`webSessions/${payload.jti}`).remove();
      }
    }
    token.remove();
    return { success: true };
  });
