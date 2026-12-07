import { t } from "elysia";

export const SessionSchema = t.Object({
  userId: t.String({ minLength: 1 }),
  accessToken: t.String({ minLength: 1 }),
  expiresAt: t.Number({ minimum: 0 }),
}, { additionalProperties: false });

export type Session = typeof SessionSchema.static;
