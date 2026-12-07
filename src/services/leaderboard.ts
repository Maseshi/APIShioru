export interface Leveling { exp: number; level: number }

export function updateIfUnchanged(current: unknown, expected: Leveling, value: Leveling | null): Leveling | null | undefined {
  if (!current || typeof current !== "object") return undefined;
  const entry = current as Record<string, unknown>;
  if (entry.exp !== expected.exp || entry.level !== expected.level) return undefined;
  return value;
}
export function topLeaderboardEntries(value: unknown, limit = 10): [string, Record<string, unknown>][] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.entries(value)
    .filter((entry): entry is [string, Record<string, unknown>] => !!entry[1] && typeof entry[1] === "object" && !Array.isArray(entry[1]))
    .sort((a, b) => (Number(b[1].level) || 0) - (Number(a[1].level) || 0) || (Number(b[1].exp) || 0) - (Number(a[1].exp) || 0) || a[0].localeCompare(b[0]))
    .slice(0, limit);
}

