// Realtime Database omits empty arrays and can return sparse arrays as objects.
function storedArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value.filter((item) => item != null);
  if (value && typeof value === "object") {
    const entries = Object.entries(value);
    if (entries.every(([key]) => /^\d+$/.test(key))) {
      return entries.sort(([a], [b]) => Number(a) - Number(b)).map(([, item]) => item);
    }
  }
  return [];
}

export function normalizeChat(value: unknown) {
  const chat = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return {
    conversations: storedArray(chat.conversations).map((entry) => {
      const conversation = entry && typeof entry === "object" ? entry as Record<string, unknown> : {};
      return { ...conversation, prompts: storedArray(conversation.prompts), replies: storedArray(conversation.replies) };
    }),
    alternatives: storedArray(chat.alternatives),
    system: typeof chat.system === "string" ? chat.system : "",
    ...(typeof chat.aiEnabled === "boolean" ? { aiEnabled: chat.aiEnabled } : {}),
  };
}
// Older admin clients do not send this field; retain the server's choice.
export function preserveGuildAiSetting<T extends object>(previous: { aiEnabled?: boolean }, next: T & { aiEnabled?: boolean }): T & { aiEnabled?: boolean } {
  return next.aiEnabled === undefined && previous.aiEnabled !== undefined
    ? { ...next, aiEnabled: previous.aiEnabled }
    : next;
}
// Existing scripts can be retained or removed, but cannot be introduced through the website.
export function hasNewScripts(previous: unknown, next: unknown): boolean {
  const collect = (value: unknown): string[] => {
    if (!Array.isArray(value)) return [];
    return value.flatMap((entry) => entry && typeof entry === "object" && typeof entry.script === "string" && entry.script ? [entry.script] : []);
  };
  const available = new Map<string, number>();
  for (const script of collect(previous)) available.set(script, (available.get(script) ?? 0) + 1);
  for (const script of collect(next)) {
    const count = available.get(script) ?? 0;
    if (!count) return true;
    available.set(script, count - 1);
  }
  return false;
}
