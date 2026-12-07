import { db } from "./firebase";
import type { Database } from "firebase-admin/database";

export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
export const SESSION_CLEANUP_BATCH_SIZE = 500;

export async function cleanupExpiredSessions(database: Database = db, now = Date.now()): Promise<number> {
  if (!database) throw new Error("Database unavailable");
  const sessions = database.ref("webSessions");
  const snapshot = await sessions.orderByChild("expiresAt").startAt(0).endAt(now).limitToFirst(SESSION_CLEANUP_BATCH_SIZE).once("value");
  const keys: string[] = [];
  snapshot.forEach(child => { if (child.key) keys.push(child.key); });
  const results = await Promise.all(keys.map(key => sessions.child(key).transaction(current => {
    if (!current || typeof current.expiresAt !== "number" || !Number.isFinite(current.expiresAt) || current.expiresAt > now) return;
    return null;
  }, undefined, false)));
  return results.filter(result => result.committed).length;
}

export async function getActiveSession(payload: { userId?: unknown; jti?: unknown; exp?: unknown } | false, database: Database = db): Promise<{ accessToken: string } | null> {
  if (!payload || typeof payload.userId !== "string" || typeof payload.jti !== "string" || !/^[a-f0-9]{64}$/.test(payload.jti) || typeof payload.exp !== "number" || !database) return null;
  const session = (await database.ref(`webSessions/${payload.jti}`).once("value")).val();
  if (!session || session.userId !== payload.userId || typeof session.accessToken !== "string" || typeof session.expiresAt !== "number" || session.expiresAt <= Date.now()) return null;
  return { accessToken: session.accessToken };
}
