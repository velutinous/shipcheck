import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderHtml } from "../lib/report.js";
import { runChecks, htmlPages } from "../lib/checks.js";
import { site } from "./helpers.js";

const result = (findings = []) => ({ folder: "./dist", pages: 2, files: 9, points: 72, grade: "C", verdict: "Not ready", findings });
const finding = (severity, extra = {}) => ({ id: "broken-link", severity, title: "1 broken link", where: "index.html → a.html", fix: "Fix it.", ...extra });

test("report shows the verdict, grade, counts and every finding", () => {
  const html = renderHtml(result([finding("low", { id: "no-404", title: "No 404 page" }), finding("high")]), { date: new Date("2026-12-05T10:00:00Z") });
  assert.match(html, /<h1>Not ready<\/h1>/);
  assert.match(html, /aria-label="Grade C"/);
  assert.match(html, /72\/100 · 2 pages, 9 files in \.\/dist/);
  assert.match(html, /<li class="high"><b>1<\/b> High<\/li>/);
  assert.match(html, /Checked on 2026-12-05/);
  assert.ok(html.indexOf("1 broken link") < html.indexOf("No 404 page"), "most serious first");
});

test("report escapes text that came from the site", () => {
  const html = renderHtml(result([finding("high", { where: '<script>alert(1)</script> "x" & y.html', title: "<b>t</b>" })]));
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt; &quot;x&quot; &amp; y.html"));
  assert.ok(!html.includes("<b>t</b>"));
  const hostile = renderHtml({ ...result(), folder: "</title><img src=x>", verdict: "<i>v</i>" });
  assert.ok(!hostile.includes("<img src=x>") && !hostile.includes("<i>v</i>"));
});

test("a clean result says so", () => {
  assert.match(renderHtml({ ...result(), grade: "A", verdict: "Ready to ship" }), /Nothing to fix/);
});

test("the report passes shipcheck's own page checks", () => {
  const s = site({ "report.html": renderHtml(result([finding("high")])) });
  assert.equal(htmlPages(s).length, 1);
  const ids = runChecks(s).map((f) => f.id);
  for (const id of ["no-title", "no-viewport", "no-lang", "no-h1", "multiple-h1", "broken-link", "img-no-alt"]) assert.ok(!ids.includes(id), id);
});

test("--html writes the report file", () => {
  const dir = mkdtempSync(join(tmpdir(), "shipcheck-"));
  writeFileSync(join(dir, "index.html"), '<!doctype html><html lang="en"><head><title>T</title></head><body><h1>T</h1></body></html>');
  const out = join(mkdtempSync(join(tmpdir(), "shipcheck-out-")), "report.html");
  const stdout = execFileSync(process.execPath, ["bin/shipcheck.js", dir, "--html", out, "--fail-on", "none"], { encoding: "utf8" });
  assert.match(stdout, /Report saved to/);
  assert.match(readFileSync(out, "utf8"), /<!doctype html>/);
  const bad = spawnSync(process.execPath, ["bin/shipcheck.js", dir, "--html"], { encoding: "utf8" });
  assert.equal(bad.status, 2);
});
