import { describe, expect, it } from "bun:test";
import { paginateSnapshot, parsePage } from "../src/services/pagination";

const snapshot = (count: number) => ({
  numChildren: () => count,
  forEach: (callback: (child: { key: string; val: () => number }) => boolean | void) => {
    for (let i = 0; i < count; i++) {
      if (callback({ key: `id-${i}`, val: () => i })) return true;
    }
    return false;
  },
});

describe("admin pagination", () => {
  it("returns consistent totals, page boundaries and ordered records", () => {
    const result = paginateSnapshot(snapshot(123), 2);
    expect([result.page, result.total, result.totalPages, result.pageSize]).toEqual([2, 123, 3, 50]);
    expect(Object.keys(result.data)).toHaveLength(50);
    expect(result.data["id-50"]).toBe(50);
    expect(result.data["id-99"]).toBe(99);
  });
  it("clamps pages after records are removed and handles empty lists", () => {
    expect(paginateSnapshot(snapshot(51), 4).page).toBe(2);
    expect(paginateSnapshot(snapshot(0), 5)).toEqual({ data: {}, page: 1, total: 0, totalPages: 1, pageSize: 50 });
  });
  it("clamps filtered pages to the final matching records", () => {
    const records = Array.from({ length: 123 }, (_, i) => ({ key: `id-${i}`, val: () => ({ name: "Match" }) }));
    const data = { numChildren: () => records.length, forEach: (callback: (child: typeof records[number]) => boolean | void) => { for (const record of records) if (callback(record)) return true; return false; } };
    const result = paginateSnapshot(data, 9, "match");
    expect([result.page, result.total, result.totalPages]).toEqual([3, 123, 3]);
    expect(Object.keys(result.data)).toHaveLength(23);
    expect(result.data["id-100"]).toEqual({ name: "Match" });
    expect(paginateSnapshot(data, 2, "match").data["id-50"]).toEqual({ name: "Match" });
  });
  it("rejects invalid page numbers", () => {
    for (const value of ["0", "-1", "1.5", "abc", "99999999999999999999999"]) expect(parsePage(value)).toBeNull();
    expect(parsePage(undefined)).toBe(1);
    expect(parsePage("2")).toBe(2);
  });
  it("filters names and IDs across the complete snapshot before paginating", () => {
    const records = Array.from({ length: 80 }, (_, index) => ({
      key: `id-${index}`,
      value: { username: index >= 50 ? `Alice ${index}` : `Bob ${index}` },
    }));
    const data = {
      numChildren: () => records.length,
      forEach: (callback: (child: { key: string; val: () => unknown }) => boolean | void) => {
        for (const item of records) if (callback({ key: item.key, val: () => item.value })) return true;
        return false;
      },
    };
    const filtered = paginateSnapshot(data, 1, " ALICE ");
    expect(filtered.total).toBe(30);
    expect(filtered.data["id-50"]).toEqual({ username: "Alice 50" });
    expect(paginateSnapshot(data, 1, "id-79").total).toBe(1);
    expect(paginateSnapshot(data, 1, "missing").total).toBe(0);
  });
});
