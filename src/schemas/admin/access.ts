import { t } from "elysia";

export const AdminRoleSchema = t.Literal("admin");

export type AdminRole = typeof AdminRoleSchema.static;
