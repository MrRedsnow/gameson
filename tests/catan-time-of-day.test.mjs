import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_CATAN_TIME_OF_DAY, isCatanTimeOfDay, resolveIslandTime, withServerOffset } from "../lib/catan-time-of-day.ts";

test("Automatic island time uses the same Berlin boundaries in summer and winter", () => {
  assert.equal(DEFAULT_CATAN_TIME_OF_DAY, "auto");
  for (const [month, offset] of [["01", "+01:00"], ["07", "+02:00"]]) {
    for (const [hour, before, after] of [
      ["05", "night", "morning"], ["10", "morning", "noon"],
      ["17", "noon", "evening"], ["21", "evening", "night"],
    ]) {
      const boundary = Date.parse(`2026-${month}-10T${hour}:00:00${offset}`);
      assert.equal(resolveIslandTime("auto", boundary - 1), before);
      assert.equal(resolveIslandTime("auto", boundary), after);
      assert.equal(resolveIslandTime(before, boundary), before);
      assert.ok(isCatanTimeOfDay(after));
    }
  }
  assert.equal(isCatanTimeOfDay("sunset"), false);
  assert.equal(isCatanTimeOfDay(null), false);
});

test("Server snapshots correct a skewed device clock and keep advancing in the lobby", t => {
  const localNow = Date.parse("2026-07-14T01:00:00Z");
  t.mock.method(Date, "now", () => localNow);
  const sample = { serverNow: Date.parse("2026-07-14T14:59:30Z") };
  const state = withServerOffset(sample);
  assert.equal(resolveIslandTime("auto", localNow + state.serverOffsetMs), "noon");
  assert.equal(resolveIslandTime("auto", localNow + 31_000 + state.serverOffsetMs), "evening");
  assert.equal(withServerOffset({}).serverOffsetMs, undefined);
  assert.equal(sample.serverOffsetMs, undefined);
});
