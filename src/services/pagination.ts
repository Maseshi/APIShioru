import type { DataSnapshot } from "firebase-admin/database";

const PAGE_SIZE = 50;

export function parsePage(value: string | undefined): number | null {
  if (value === undefined) return 1;
  if (!/^[1-9]\d*$/.test(value)) return null;
  const page = Number(value);
  return Number.isSafeInteger(page) ? page : null;
}

// A single snapshot keeps the count and displayed records consistent.
export function paginateSnapshot(snapshot: Pick<DataSnapshot, "numChildren" | "forEach">, requestedPage: number, search = "") {
  const term = search.trim().toLocaleLowerCase();
  // Keep only the requested page and the final page while counting matches.
  // The final page is needed if deletions make the requested page invalid.
  if (term) {
    const requested: [string, unknown][] = [];
    let lastPage: [string, unknown][] = [];
    let total = 0;
    snapshot.forEach((child) => {
      if (!child.key) return;
      const value = child.val();
      const record = value && typeof value === "object" ? value as Record<string, unknown> : {};
      if (![child.key, record.name, record.username].some((field) => typeof field === "string" && field.toLocaleLowerCase().includes(term))) return;
      if (total % PAGE_SIZE === 0) lastPage = [];
      const entry: [string, unknown] = [child.key, value];
      lastPage.push(entry);
      if (Math.floor(total / PAGE_SIZE) + 1 === requestedPage) requested.push(entry);
      total++;
    });
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const page = Math.min(requestedPage, totalPages);
    return { data: Object.fromEntries(page === requestedPage ? requested : lastPage), page, total, totalPages, pageSize: PAGE_SIZE };
  }
  const total = snapshot.numChildren();
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(requestedPage, totalPages);
  const start = (page - 1) * PAGE_SIZE;
  const data: Record<string, unknown> = {};
  let index = 0;
  snapshot.forEach((child) => {
    if (index >= start && index < start + PAGE_SIZE && child.key !== null) data[child.key] = child.val();
    index++;
    return index >= start + PAGE_SIZE;
  });
  return { data, page, total, totalPages, pageSize: PAGE_SIZE };
}
