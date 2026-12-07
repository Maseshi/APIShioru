import { Elysia } from "elysia";
import { jwtPlugin } from "../services/jwt";
import { getActiveSession } from "../services/session";
import { getManageableGuilds } from "../middleware/guildAdmin";

export const apiRoutes = new Elysia({ prefix: "/api" })
  .use(jwtPlugin)
  .get("/me", async ({ jwt, cookie: { token }, set }) => {
    if (!token.value) {
      set.status = 401;
      return { error: "Unauthorized" };
    }

    const payload = await jwt.verify(token.value as string);
    const session = await getActiveSession(payload);
    if (!payload || !session) {
      set.status = 401;
      return { error: "Invalid token" };
    }

    try {
      const guilds = await getManageableGuilds(
        payload.userId as string,
        session.accessToken
      );

      return {
        user: {
          id: payload.userId,
          username: payload.username,
          avatar: payload.avatar,
          globalName: payload.globalName,
        },
        guilds,
      };
    } catch (error) {
      console.error("Failed to fetch user data:", error);
      set.status = 500;
      return { error: "Failed to fetch user data" };
    }
  });
