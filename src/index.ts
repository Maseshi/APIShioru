import { Elysia } from "elysia";
import { cors } from "@elysiajs/cors";
import { rateLimit } from "./middleware/rateLimit";
import { authRoutes } from "./routes/auth";
import { apiRoutes } from "./routes/api";
import { guildRoutes } from "./routes/guilds";
import { adminRoutes } from "./routes/admin";
import { cronRoutes } from "./routes/cron";

export const createApp = () =>
  new Elysia()
    .use(
      cors({
        origin: process.env.FRONTEND_URL ?? "http://localhost:5173",
        credentials: true,
      })
    )
    .use(rateLimit(60, 60_000))
    .get("/", () => ({ status: "ok", name: "Shioru API" }))
    .get("/health", () => ({ status: "ok" }))
    .use(authRoutes)
    .use(apiRoutes)
    .use(guildRoutes)
    .use(adminRoutes)
    .use(cronRoutes);

const app = createApp();

if (!process.env.VERCEL) {
  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT);
  console.log(
    `🦊 Shioru API worker [pid: ${process.pid}] is running at ${app.server?.hostname}:${app.server?.port}`
  );
}

export default app;
