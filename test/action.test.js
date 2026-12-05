import test from "node:test";
import assert from "node:assert/strict";
import { escapeCell, summary, shouldFail } from "../scripts/action.js";

const result = (findings) => ({ verdict: "Not ready", grade: "D", points: 40, pages: 1, files: 2, findings });
const finding = (severity, where = "index.html") => ({ id: "x", severity, title: "T", where, fix: "F" });

test("summary escapes text taken from the site", () => {
  const text = summary(result([finding("high", "a|b <img src=x>.html")]));
  assert.ok(!text.includes("<img"));
  assert.ok(text.includes("a\\|b"));
  assert.equal(escapeCell("a\nb"), "a b");
});

test("summary for a clean site", () => {
  assert.match(summary(result([])), /Nothing to fix/);
});

test("fail-on levels", () => {
  const r = result([finding("medium"), finding("info")]);
  assert.equal(shouldFail(r, "high"), false);
  assert.equal(shouldFail(r, "medium"), true);
  assert.equal(shouldFail(r, "low"), true);
  assert.equal(shouldFail(r, "none"), false);
  assert.equal(shouldFail(result([finding("info")]), "low"), false);
});
