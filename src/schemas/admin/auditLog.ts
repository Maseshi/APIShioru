import { t } from "elysia";

export const AdminAuditLogSchema = t.Object({
  actor: t.String({ minLength: 1 }),
  path: t.String(),
  action: t.Union([t.Literal("update"), t.Literal("delete")]),
  at: t.String(),
  outcome: t.Optional(t.Union([t.Literal("pending"), t.Literal("success"), t.Literal("failed"), t.Literal("conflict")])),
}, { additionalProperties: false });

export type AdminAuditLog = typeof AdminAuditLogSchema.static;
