import type { Database } from "firebase-admin/database";
import type { AdminAuditLog } from "../schemas/admin/auditLog";

export async function deleteSavedData(database: Database, kind: "guilds" | "users", id: string, actor: string) {
  const target = `${kind}/${id}`;
  const updates: Record<string, null | AdminAuditLog> = { [target]: null };
  if (kind === "users") {
    const leaderboards = (await database.ref("leaderboards").once("value")).val() ?? {};
    for (const [guildId, entries] of Object.entries(leaderboards)) {
      if (entries && typeof entries === "object" && Object.prototype.hasOwnProperty.call(entries, id)) updates[`leaderboards/${guildId}/${id}`] = null;
    }
  } else {
    updates[`leaderboards/${id}`] = null;
    const users = (await database.ref("users").once("value")).val() ?? {};
    for (const [userId, value] of Object.entries(users)) {
      const user = value as { guildLeveling?: Record<string, unknown> } | null;
      if (user?.guildLeveling && Object.prototype.hasOwnProperty.call(user.guildLeveling, id)) updates[`users/${userId}/guildLeveling/${id}`] = null;
    }
  }
  const auditKey = database.ref("admin/auditLogs").push().key!;
  updates[`admin/auditLogs/${auditKey}`] = { actor, path: target, action: "delete", at: new Date().toISOString() };
  await database.ref().update(updates);
}
