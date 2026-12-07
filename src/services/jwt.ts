import { jwt } from "@elysiajs/jwt";
import { t } from "elysia";

const secret = process.env.JWT_SECRET;
if ((process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production") && (!secret || Buffer.byteLength(secret, "utf8") < 32 || secret === "change-this-secret")) {
  throw new Error("JWT_SECRET must be at least 32 bytes in production");
}

export const jwtPlugin = jwt({
  name: "jwt",
  secret: secret ?? "change-this-secret",
  exp: "7d",
  schema: t.Object({
    userId: t.String(),
    username: t.String(),
    avatar: t.Nullable(t.String()),
    globalName: t.Nullable(t.String()),
  }),
});
