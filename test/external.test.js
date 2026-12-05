import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { externalLinks, probe, checkExternal } from "../lib/external.js";
import { scanWithExternal } from "../lib/scan.js";
import { site, page } from "./helpers.js";

let server;
let origin;

before(async () => {
  server = createServer((req, res) => {
    const send = (status, headers = {}) => res.writeHead(status, headers).end(req.method === "HEAD" ? undefined : "x");
    if (req.url === "/ok") return send(200);
    if (req.url === "/gone") return send(404);
    if (req.url === "/removed") return send(410);
    if (req.url === "/blocked") return send(403);
    if (req.url === "/busy") return send(503);
    if (req.url === "/moved") return send(301, { location: "/ok" });
    if (req.url === "/no-head") return send(req.method === "HEAD" ? 405 : 200);
    if (req.url === "/slow") return void setTimeout(() => send(200), 2000).unref();
    send(404);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.closeAllConnections?.();
  server.close();
});

test("collects http and https links once each, with the pages that use them", () => {
  const s = site({
    "index.html": page({ body: '<h1>H</h1><a href="https://a.test/x#top">a</a><a href="https://a.test/x">again</a><a href="/local">l</a><a href="mailto:a@b.test">m</a><img src="http://img.test/i.png" alt=""><a href="about.html">r</a>' }),
    "about.html": page({ title: "About", body: '<h1>A</h1><a href="https://a.test/x">a</a><a href="javascript:void(0)">j</a>' }),
  });
  const links = externalLinks(s);
  assert.deepEqual([...links.keys()].sort(), ["http://img.test/i.png", "https://a.test/x"]);
  assert.deepEqual(links.get("https://a.test/x"), ["index.html", "about.html"]);
});

test("probe tells live, dead and unknown apart", async () => {
  assert.equal((await probe(`${origin}/ok`)).state, "ok");
  assert.equal((await probe(`${origin}/moved`)).state, "ok");
  assert.equal((await probe(`${origin}/no-head`)).state, "ok", "falls back to GET when HEAD is refused");
  assert.deepEqual(await probe(`${origin}/gone`), { state: "dead", status: 404 });
  assert.equal((await probe(`${origin}/removed`)).state, "dead");
  assert.equal((await probe(`${origin}/blocked`)).state, "unknown", "a block is not a broken link");
  assert.equal((await probe(`${origin}/busy`)).state, "unknown");
  assert.equal((await probe(`${origin}/slow`, { timeout: 100 })).state, "unknown");
});

test("a domain that does not exist is dead", async () => {
  const noHost = async () => {
    throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } });
  };
  assert.deepEqual(await probe("https://nope.invalid/", { fetch: noHost }), { state: "dead", status: "ENOTFOUND" });
});

test("findings name the page, the link and the reason", async () => {
  const s = site({ "index.html": page({ body: `<h1>H</h1><a href="${origin}/ok">ok</a><a href="${origin}/gone">gone</a><a href="${origin}/blocked">blocked</a>` }) });
  const { checked, findings } = await checkExternal(s);
  assert.equal(checked, 3);
  const dead = findings.find((f) => f.id === "broken-external-link");
  assert.equal(dead.severity, "medium");
  assert.equal(dead.where, `index.html → ${origin}/gone (404)`);
  const unknown = findings.find((f) => f.id === "unverified-external-link");
  assert.equal(unknown.severity, "info");
  assert.match(unknown.where, /blocked \(403\)/);
});

test("no outside links means no requests and no findings", async () => {
  const fetch = () => assert.fail("should not be called");
  assert.deepEqual(await checkExternal(site({ "index.html": page() }), { fetch }), { checked: 0, findings: [] });
});

test("the full scan includes outside links in the score, and respects ignore", async () => {
  const dir = mkdtempSync(join(tmpdir(), "shipcheck-ext-"));
  writeFileSync(join(dir, "index.html"), page({ body: `<h1>H</h1><a href="${origin}/gone">gone</a>` }));
  // The fixture links to the loopback test server, which checkDevUrls rightly flags;
  // ignore it here so this test stays about external-link behavior.
  const result = await scanWithExternal(dir, { ignore: ["dev-url"] });
  assert.equal(result.externalLinks, 1);
  assert.ok(result.findings.some((f) => f.id === "broken-external-link"));
  assert.equal(result.verdict, "Ready after small fixes");
  const ignored = await scanWithExternal(dir, { ignore: ["dev-url", "broken-external-link"] });
  assert.ok(!ignored.findings.some((f) => f.id === "broken-external-link"));
  assert.ok(ignored.points > result.points);

  // Async on purpose: the test server lives in this process, so a blocking spawn could never be answered.
  const { spawn } = await import("node:child_process");
  const child = spawn(process.execPath, ["bin/shipcheck.js", dir, "--external", "--fail-on", "medium"], { env: { ...process.env, NO_COLOR: "1" } });
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  const code = await new Promise((resolve) => child.on("close", resolve));
  assert.equal(code, 1);
  assert.match(out, /1 outside link tested/);
  assert.match(out, /broken-external-link/);
});
