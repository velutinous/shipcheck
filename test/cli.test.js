import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { scan, loadSite } from "../lib/scan.js";
import { page } from "./helpers.js";

function folder(files) {
  const dir = mkdtempSync(join(tmpdir(), "shipcheck-"));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}
const cli = join(import.meta.dirname, "..", "bin", "shipcheck.js");
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } });

const good = () => folder({ "index.html": page({ head: '<meta property="og:title" content="t"><meta property="og:description" content="d"><meta property="og:image" content="https://x.test/a.png">' }), "404.html": page({ title: "Not found" }), "favicon.ico": "x" });
const bad = () => folder({ "index.html": page({ body: '<h1>Hi</h1><a href="/missing">x</a>' }), "sub/page.html": page({ title: "Sub" }), "img/photo.jpg": Buffer.alloc(10), "node_modules/x/index.html": "<a href='nope'>", ".env": "SECRET=1" });

test("loads a folder, skipping node_modules and symlinks", () => {
  const dir = bad();
  try {
    symlinkSync("/etc", join(dir, "link"));
  } catch {}
  const site = loadSite(dir);
  assert.deepEqual([...site.files.keys()].sort(), [".env", "img/photo.jpg", "index.html", "sub/page.html"]);
  assert.equal(site.files.get("img/photo.jpg").text, undefined);
  assert.equal(site.files.get("img/photo.jpg").size, 10);
});

test("scan reports pages, grade and verdict", () => {
  const result = scan(bad());
  assert.equal(result.pages, 2);
  assert.equal(result.verdict, "Not ready");
  assert.ok(result.findings.some((f) => f.id === "broken-link") && result.findings.some((f) => f.id === "private-file"));
});

test("CLI passes a clean site", () => {
  const r = run(good());
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Ready to ship/);
  assert.match(r.stdout, /Nothing to fix/);
});

test("CLI fails a broken site and explains why", () => {
  const r = run(bad());
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Not ready/);
  assert.match(r.stdout, /HIGH\s+1 broken link/);
  assert.match(r.stdout, /Fix: /);
});

test("CLI options", () => {
  const dir = bad();
  assert.equal(run(dir, "--fail-on", "none").status, 0);
  const json = JSON.parse(run(dir, "--json", "--fail-on", "none").stdout);
  assert.equal(json.verdict, "Not ready");
  const ignored = JSON.parse(run(dir, "--json", "--fail-on", "none", "--ignore", "broken-link,private-file").stdout);
  assert.ok(!ignored.findings.some((f) => f.id === "broken-link" || f.id === "private-file"));
  assert.equal(run("--fail-on", "none", dir).status, 0, "options may come before the folder");
});

test("CLI handles bad input", () => {
  assert.equal(run().status, 1);
  assert.equal(run("/definitely/not/here").status, 2);
  assert.equal(run(folder({ "readme.txt": "no html" })).status, 2);
  assert.equal(run(good(), "--fail-on", "banana").status, 2);
});
