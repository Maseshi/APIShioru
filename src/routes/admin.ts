import { Elysia, t } from "elysia";
import { jwtPlugin } from "../services/jwt";
import { getActiveSession } from "../services/session";
import { db } from "../services/firebase";
import { hasNewScripts, normalizeChat, preserveGuildAiSetting } from "../services/chat";
import { paginateSnapshot, parsePage } from "../services/pagination";
import { topLeaderboardEntries, updateIfUnchanged } from "../services/leaderboard";
import type { AdminAuditLog } from "../schemas/admin/auditLog";
import type { AdminRole } from "../schemas/admin/access";
import { deleteSavedData } from "../services/privacy";

const id = (value: string) => /^\d{1,20}$/.test(value);
const issueId = (value: string) => /^[A-Za-z0-9_-]{1,128}$/.test(value);
const owners = () => (process.env.ADMIN_OWNER_IDS ?? "").split(",").map(x => x.trim()).filter(id);
const guildSettingsSections = ["language", "djs", "antibot", "captcha", "notification"];
const chatFields = {
  conversations: t.Array(t.Object({ prompts: t.Array(t.String()), replies: t.Array(t.String(), { minItems: 1 }), script: t.Optional(t.String()) }, { additionalProperties: false })),
  alternatives: t.Array(t.String()), system: t.String(),
};
const chatSchema = t.Object(chatFields, { additionalProperties: false });
const guildChatSchema = t.Object({ ...chatFields, aiEnabled: t.Optional(t.Boolean()) }, { additionalProperties: false });
const levelingSchema = t.Object({ exp: t.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }), level: t.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }) }, { additionalProperties: false });
const existingLevelingSchema = t.Object({ exp: t.Number({ minimum: 0 }), level: t.Number({ minimum: 0 }) }, { additionalProperties: false });
const leaderboardUpdateSchema = t.Object({ expected: existingLevelingSchema, value: levelingSchema }, { additionalProperties: false });
const leaderboardDeleteSchema = t.Object({ expected: existingLevelingSchema }, { additionalProperties: false });
const userSettingsSchema = t.Object({ ephemeral: t.Boolean() }, { additionalProperties: false });

export const adminRoutes = new Elysia({ prefix: "/api/admin" })
  .use(jwtPlugin)
  .derive(async ({ jwt, cookie: { token } }) => {
    const payload = token.value ? await jwt.verify(String(token.value)) : false;
    return { adminUserId: payload && await getActiveSession(payload) && typeof payload.userId === "string" ? payload.userId : null };
  })
  .onBeforeHandle(async ({ adminUserId, request, set }) => {
    if (!adminUserId) { set.status = 401; return { error: "Unauthorized" }; }
    if (!db) { set.status = 503; return { error: "Database unavailable" }; }
    const isOwner = owners().includes(adminUserId);
    const role = isOwner ? "owner" : (await db.ref(`admin/access/${adminUserId}`).once("value")).val();
    if (role !== "admin" && !isOwner) { set.status = 403; return { error: "Forbidden" }; }
    if (new URL(request.url).pathname.startsWith("/api/admin/access") && !isOwner) {
      set.status = 403; return { error: "Owner required" };
    }
    if (process.env.NODE_ENV === "production" && (!process.env.JWT_SECRET || process.env.JWT_SECRET === "change-this-secret")) {
      set.status = 503; return { error: "Admin authentication is not configured" };
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      const origin = request.headers.get("origin");
      if (!origin || origin !== (process.env.FRONTEND_URL ?? "http://localhost:5173")) {
        set.status = 403; return { error: "Invalid origin" };
      }
    }
  })
  .get("/me", async ({ adminUserId }) => ({ userId: adminUserId, role: owners().includes(adminUserId!) ? "owner" : "admin" }))
  .get("/overview", async () => {
    const [stats, guilds, users] = await Promise.all([db.ref("statistics").once("value"), db.ref("guilds").once("value"), db.ref("users").once("value")]);
    return { statistics: stats.val() ?? {}, storedGuilds: guilds.numChildren(), storedUsers: users.numChildren() };
  })
  .get("/statistics", async () => ({ data: (await db.ref("statistics").once("value")).val() ?? {} }))
  .get("/chat", async () => ({ data: normalizeChat((await db.ref("chat").once("value")).val()) }))
  .put("/chat", async ({ body, adminUserId, set }) => {
    const previous = normalizeChat((await db.ref("chat").once("value")).val());
    const chat = body as typeof chatSchema.static;
    if (hasNewScripts(previous.conversations, chat.conversations)) { set.status = 403; return { error: "Script editing is disabled" }; }
    await save("chat", chat, adminUserId!); return { success: true };
  }, { body: chatSchema })
  .get("/guilds", async ({ query, set }) => list("guilds", query.page, query.cursor, query.search, set))
  .get("/guilds/:guildId", async ({ params, set }) => readId("guilds", params.guildId, set))
  .delete("/guilds/:guildId", async ({ params, adminUserId, set }) => deleteRecord("guilds", params.guildId, adminUserId!, set))
  .get("/guilds/:guildId/chat", async ({ params, set }) => {
    if (!id(params.guildId)) { set.status = 400; return { error: "Invalid ID" }; }
    return { data: normalizeChat((await db.ref(`guilds/${params.guildId}/chat`).once("value")).val()) };
  })
  .put("/guilds/:guildId/chat", async ({ params, body, adminUserId, set }) => {
    if (!id(params.guildId)) { set.status = 400; return { error: "Invalid ID" }; }
    if (!(await db.ref(`guilds/${params.guildId}`).once("value")).exists()) { set.status = 404; return { error: "Not found" }; }
    const path = `guilds/${params.guildId}/chat`;
    const previous = normalizeChat((await db.ref(path).once("value")).val());
    const chat = body as typeof guildChatSchema.static;
    if (hasNewScripts(previous.conversations, chat.conversations)) { set.status = 403; return { error: "Script editing is disabled" }; }
    await save(path, preserveGuildAiSetting(previous, chat), adminUserId!); return { success: true };
  }, { body: guildChatSchema })
  .get("/guilds/:guildId/settings/:section", async ({ params, set }) => {
    if (!id(params.guildId) || !guildSettingsSections.includes(params.section)) { set.status = 400; return { error: "Invalid settings section" }; }
    if (!(await db.ref(`guilds/${params.guildId}`).once("value")).exists()) { set.status = 404; return { error: "Not found" }; }
    return { data: (await db.ref(`guilds/${params.guildId}/${params.section}`).once("value")).val() };
  })
  .put("/guilds/:guildId/settings/:section", async ({ params, body, adminUserId, set }) => updateGuildSettings(params.guildId, params.section, undefined, body, adminUserId!, set), { body: t.Any() })
  .put("/guilds/:guildId/settings/notification/:event", async ({ params, body, adminUserId, set }) => updateGuildSettings(params.guildId, "notification", params.event, body, adminUserId!, set), { body: t.Any() })
  .get("/guilds/:guildId/leaderboard", async ({ params, set }) => {
    if (!id(params.guildId)) { set.status = 400; return { error: "Invalid ID" }; }
    const snapshot = await db.ref(`leaderboards/${params.guildId}`).once("value");
    const entries = topLeaderboardEntries(snapshot.val());
    const users = await Promise.all(entries.map(async ([userId, leveling]) => {
      const profile = (await db.ref(`users/${userId}`).once("value")).val();
      return [userId, { ...(leveling as Record<string, unknown>), username: profile?.username ?? null, avatar: profile?.avatar ?? null }] as const;
    }));
    return { data: Object.fromEntries(users) };
  })
  .put("/guilds/:guildId/leaderboard/:userId", async ({ params, body, adminUserId, set }) => {
    const input = body as typeof leaderboardUpdateSchema.static;
    return changeLeaderboard(params.guildId, params.userId, input.expected, input.value, adminUserId!, set);
  }, { body: leaderboardUpdateSchema })
  .delete("/guilds/:guildId/leaderboard/:userId", async ({ params, body, adminUserId, set }) => {
    const input = body as typeof leaderboardDeleteSchema.static;
    return changeLeaderboard(params.guildId, params.userId, input.expected, null, adminUserId!, set);
  }, { body: leaderboardDeleteSchema })
  .get("/users", async ({ query, set }) => list("users", query.page, query.cursor, query.search, set))
  .get("/users/:userId", async ({ params, set }) => readId("users", params.userId, set))
  .delete("/users/:userId", async ({ params, adminUserId, set }) => deleteRecord("users", params.userId, adminUserId!, set))
  .patch("/users/:userId", async ({ params, body, adminUserId, set }) => {
    if (!id(params.userId)) { set.status = 400; return { error: "Invalid ID" }; }
    if (!(await db.ref(`users/${params.userId}`).once("value")).exists()) { set.status = 404; return { error: "Not found" }; }
    const input = body as typeof userSettingsSchema.static;
    await save(`users/${params.userId}/settings/ephemeral`, input.ephemeral, adminUserId!); return { success: true };
  }, { body: userSettingsSchema })
  .get("/issues", async () => ({ data: (await db.ref("issues").once("value")).val() ?? {} }))
  .get("/issues/:type/:issueId", async ({ params, set }) => {
    if (!["bugs", "features"].includes(params.type) || !issueId(params.issueId)) { set.status = 400; return { error: "Invalid ID" }; }
    return { data: (await db.ref(`issues/${params.type}/${params.issueId}`).once("value")).val() };
  })
  .patch("/issues/:type/:issueId", async ({ params, body, adminUserId, set }) => {
    if (!["bugs", "features"].includes(params.type) || !issueId(params.issueId)) { set.status = 400; return { error: "Invalid ID" }; }
    const path = `issues/${params.type}/${params.issueId}`;
    if (!(await db.ref(path).once("value")).exists()) { set.status = 404; return { error: "Not found" }; }
    await save(`${path}/status`, body, adminUserId!); return { success: true };
  }, { body: t.Object({ read: t.Boolean(), close: t.Boolean(), comment: t.Boolean() }, { additionalProperties: false }) })
  .get("/access", async () => ({ owners: owners(), admins: (await db.ref("admin/access").once("value")).val() ?? {} }))
  .put("/access/:userId", async ({ params, adminUserId, set }) => {
    if (!id(params.userId) || owners().includes(params.userId)) { set.status = 400; return { error: "Invalid user ID" }; }
    const role: AdminRole = "admin";
    await save(`admin/access/${params.userId}`, role, adminUserId!); return { success: true };
  })
  .delete("/access/:userId", async ({ params, adminUserId, set }) => {
    if (!id(params.userId) || owners().includes(params.userId)) { set.status = 400; return { error: "Invalid user ID" }; }
    await save(`admin/access/${params.userId}`, null, adminUserId!); return { success: true };
  })
  .get("/audit-logs", async () => ({ data: (await db.ref("admin/auditLogs").limitToLast(100).once("value")).val() ?? {} }));

async function readId(path: string, value: string, set: { status?: number | string }, suffix = "") {
  if (!id(value)) { set.status = 400; return { error: "Invalid ID" }; }
  return { data: (await db.ref(`${path}/${value}${suffix}`).once("value")).val() };
}
async function deleteRecord(path: "guilds" | "users", value: string, actor: string, set: { status?: number | string }) {
  if (!id(value)) { set.status = 400; return { error: "Invalid ID" }; }
  await deleteSavedData(db, path, value, actor);
  return { success: true };
}
async function list(path: string, pageValue: string | undefined, cursor: string | undefined, search: string | undefined, set: { status?: number | string }) {
  // Preserve cursor requests from older clients during rollout.
  if (cursor !== undefined) {
    if (!id(cursor)) { set.status = 400; return { error: "Invalid cursor" }; }
    const snapshot = await db.ref(path).orderByKey().startAfter(cursor).limitToFirst(51).once("value");
    const entries = Object.entries(snapshot.val() ?? {});
    const page = entries.slice(0, 50);
    return { data: Object.fromEntries(page), nextCursor: entries.length > 50 ? page[page.length - 1][0] : null };
  }
  const page = parsePage(pageValue);
  if (page === null) { set.status = 400; return { error: "Invalid page" }; }
  if (search && search.length > 100) { set.status = 400; return { error: "Search is too long" }; }
  const snapshot = await db.ref(path).orderByKey().once("value");
  return paginateSnapshot(snapshot, page, search);
}
async function changeLeaderboard(
  guildId: string, userId: string,
  expected: { exp: number; level: number }, value: { exp: number; level: number } | null,
  actor: string, set: { status?: number | string },
) {
  if (!id(guildId) || !id(userId)) { set.status = 400; return { error: "Invalid ID" }; }
  const path = `leaderboards/${guildId}/${userId}`;
  const ref = db.ref(path);
  if (!(await ref.once("value")).exists()) { set.status = 404; return { error: "Not found" }; }
  const audit = db.ref("admin/auditLogs").push();
  const entry: AdminAuditLog = { actor, path, action: value === null ? "delete" : "update", at: new Date().toISOString(), outcome: "pending" };
  await audit.set(entry);
  let result;
  try {
    result = await ref.transaction((current) => updateIfUnchanged(current, expected, value), undefined, false);
  } catch (error) {
    await audit.update({ outcome: "failed" }).catch(() => {});
    throw error;
  }
  if (!result.committed) {
    await audit.update({ outcome: "conflict" }).catch(() => {});
    set.status = 409;
    return { error: "Leaderboard entry changed; refresh and try again" };
  }
  try {
    await audit.update({ outcome: "success" });
    return { success: true, auditLogged: true };
  } catch (error) {
    console.error("Failed to write leaderboard audit log:", error);
    return { success: true, auditLogged: false };
  }
}
async function save(path: string, value: unknown, actor: string) {
  const key = db.ref("admin/auditLogs").push().key!;
  const entry: AdminAuditLog = { actor, path, action: value === null ? "delete" : "update", at: new Date().toISOString() };
  await db.ref().update({ [path]: value, [`admin/auditLogs/${key}`]: entry });
}

async function updateGuildSettings(guildId: string, section: string, event: string | undefined, input: unknown, actor: string, set: { status?: number | string }) {
  if (!id(guildId) || !guildSettingsSections.includes(section) || (section === "notification" ? !event || !/^[A-Za-z][A-Za-z0-9]{0,63}$/.test(event) : event !== undefined)) { set.status = 400; return { error: "Invalid settings path" }; }
  if (!input || typeof input !== "object" || Array.isArray(input)) { set.status = 400; return { error: "Invalid settings" }; }
  const body = input as Record<string, unknown>;
  const rules: Record<string, Record<string, (value: unknown) => boolean>> = {
    language: { type: v => typeof v === "string" && ["CUSTOM", "USER", "GUILD"].includes(v), locale: v => typeof v === "string" && v.length > 0 && v.length <= 35 },
    djs: { enable: v => typeof v === "boolean", only: v => typeof v === "boolean", roles: ids, users: ids },
    antibot: { enable: v => typeof v === "boolean", all: v => typeof v === "boolean", bots: ids },
    captcha: { enable: v => typeof v === "boolean", role: v => typeof v === "string" && (v === "" || id(v)), text: v => typeof v === "string" && v.length <= 2000 },
    notification: { enable: v => typeof v === "boolean", channelId: v => typeof v === "string" && (v === "" || id(v)), content: v => typeof v === "string" && v.length <= 2000, embed: v => v === null || validEmbed(v) },
  };
  if (!Object.entries(body).every(([key, value]) => rules[section][key]?.(value)) || !Object.keys(body).length) { set.status = 400; return { error: "Invalid settings values" }; }
  if (!(await db.ref(`guilds/${guildId}`).once("value")).exists()) { set.status = 404; return { error: "Not found" }; }
  const target = `guilds/${guildId}/${section}${event ? `/${event}` : ""}`;
  const existing = (await db.ref(target).once("value")).val();
  const defaults: Record<string, Record<string, unknown>> = {
    language: { type: "USER", locale: "en-US" },
    djs: { enable: false, only: false },
    antibot: { enable: false, all: false, enabledAt: new Date().toISOString(), enabledBy: actor },
    captcha: { enable: false },
    notification: { enable: false, channelId: "" },
  };
  const combined = { ...defaults[section], ...(existing && typeof existing === "object" ? existing : {}), ...body };
  if (section === "captcha" && (typeof combined.text !== "string" || !combined.text.trim() || typeof combined.role !== "string" || !id(combined.role))) { set.status = 400; return { error: "Captcha text and a valid role ID are required" }; }
  if (section === "notification" && body.embed && typeof body.embed === "object") {
    const embed = body.embed as Record<string, unknown>;
    const previous = existing && typeof existing === "object" && existing.embed && typeof existing.embed === "object" ? existing.embed : {};
    body.embed = { createdAt: new Date().toISOString(), createdBy: actor, ...previous, ...embed };
  }
  const auditKey = db.ref("admin/auditLogs").push().key!;
  const updates: Record<string, unknown> = Object.fromEntries(Object.entries(body).map(([key, value]) => [`${target}/${key}`, value]));
  if (!existing) for (const [key, value] of Object.entries(defaults[section])) if (!(key in body)) updates[`${target}/${key}`] = value;
  if (section === "djs") updates[`${target}/editedAt`] = new Date().toISOString();
  const entry: AdminAuditLog = { actor, path: target, action: "update", at: new Date().toISOString() };
  updates[`admin/auditLogs/${auditKey}`] = entry;
  await db.ref().update(updates);
  return { success: true };
}
function ids(value: unknown): boolean { return Array.isArray(value) && value.length <= 500 && value.every(item => typeof item === "string" && id(item)); }
function validEmbed(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  const str = (v: unknown) => typeof v === "string" && v.length <= 4000;
  const shape = (v: unknown, rules: Record<string, (v: unknown) => boolean>) => plain(v) && Object.entries(v).every(([k, x]) => !!rules[k] && rules[k](x));
  const author = (v: unknown) => shape(v, { name: str, url: str, iconURL: str });
  const field = (v: unknown) => shape(v, { name: str, value: str, inline: x => typeof x === "boolean" });
  const embed = value as Record<string, unknown>;
  const required = ["author", "color", "title", "url", "description", "thumbnail", "image", "fields", "footer"];
  if (!required.every(key => key in embed) || !Array.isArray(embed.fields) || embed.fields.length !== 2) return false;
  if (!plain(embed.author) || !["name", "url", "iconURL"].every(key => key in (embed.author as Record<string, unknown>))) return false;
  if (!plain(embed.footer) || !["text", "iconURL"].every(key => key in (embed.footer as Record<string, unknown>))) return false;
  if (!embed.fields.every(field => plain(field) && ["name", "value", "inline"].every(key => key in field))) return false;
  return shape(value, { createdAt: str, createdBy: str, editor: v => Array.isArray(v) && v.length <= 100 && v.every(x => shape(x, { userId: str, editedAt: str })), author, color: str, title: str, url: str, description: str, thumbnail: str, timestamp: v => v === null || str(v), image: str, fields: v => Array.isArray(v) && v.length <= 25 && v.every(field), footer: v => shape(v, { text: str, iconURL: str }) });
}
