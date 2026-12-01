// backups.test.ts — 月度本地快照（Markdown / JSON）
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  hasSnapshotForMonth, loadSnapshots, monthKey, removeSnapshot, saveSnapshot, SNAPSHOT_LIMIT,
} from "../core/backups.ts";

function memStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => { map.set(k, String(v)); },
    removeItem: (k: string) => { map.delete(k); },
  };
}

test("月度快照：写入后可读回，内容一致", () => {
  const s = memStorage();
  const now = new Date(2026, 11, 1, 9, 0, 0).getTime();
  const r = saveSnapshot(s as any, { md: "# md", json: "{}" }, now);
  assert.equal(r.saved, true);
  const list = loadSnapshots(s as any);
  assert.equal(list.length, 1);
  assert.equal(list[0].md, "# md");
  assert.equal(list[0].json, "{}");
});

test("月度快照：同月判定与跨月判定", () => {
  const s = memStorage();
  const nov = new Date(2026, 10, 1).getTime();
  const dec = new Date(2026, 11, 2).getTime();
  saveSnapshot(s as any, { md: "a", json: "b" }, nov);
  assert.equal(hasSnapshotForMonth(loadSnapshots(s as any), nov), true);
  assert.equal(hasSnapshotForMonth(loadSnapshots(s as any), dec), false);
  assert.equal(monthKey(nov), "2026-11");
});

test("月度快照：数量上限与删除", () => {
  const s = memStorage();
  for (let i = 0; i < SNAPSHOT_LIMIT + 3; i++) {
    saveSnapshot(s as any, { md: "m" + i, json: "j" + i }, 1000 + i);
  }
  const list = loadSnapshots(s as any);
  assert.equal(list.length, SNAPSHOT_LIMIT);
  assert.equal(list[0].md, "m" + (SNAPSHOT_LIMIT + 2), "最新在前");
  const left = removeSnapshot(s as any, list[0].id);
  assert.equal(left.length, SNAPSHOT_LIMIT - 1);
});

test("月度快照：超大内容不写盘", () => {
  const s = memStorage();
  const big = "x".repeat(1_300_000);
  const r = saveSnapshot(s as any, { md: big, json: "{}" });
  assert.equal(r.saved, false);
  assert.equal(r.reason, "TOO_LARGE");
  assert.equal(loadSnapshots(s as any).length, 0);
});
