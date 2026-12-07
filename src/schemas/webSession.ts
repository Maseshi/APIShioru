import { t } from "elysia";

export const WebSessionSchema = t.Object({
  userId: t.String({ minLength: 1 }),
  accessToken: t.String({ minLength: 1 }),
  expiresAt: t.Number({ minimum: 0 }),
}, { additionalProperties: false });

export type WebSession = typeof WebSessionSchema.static;
