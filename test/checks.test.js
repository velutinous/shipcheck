import { test } from "node:test";
import assert from "node:assert/strict";
import { runChecks, score, resolveLink, checkLinks, checkDevUrls, checkPage, OUTSIDE } from "../lib/checks.js";
import { site, page, clean } from "./helpers.js";

const ids = (s, options) => runChecks(s, options).map((f) => f.id);
const get = (s, id) => runChecks(s).find((f) => f.id === id);

test("a clean site has no findings and is ready to ship", () => {
  const findings = runChecks(clean());
  assert.deepEqual(findings, []);
  assert.deepEqual(score(findings), { points: 100, grade: "A", verdict: "Ready to ship" });
});

test("link resolution", () => {
  const s = site({ "index.html": "", "about.html": "", "blog/index.html": "", "blog/post.html": "", "img/a b.png": { size: 1 } });
  assert.equal(resolveLink(s, "index.html", "about.html"), "about.html");
  assert.equal(resolveLink(s, "index.html", "/about"), "about.html", "pretty URLs");
  assert.equal(resolveLink(s, "index.html", "/blog/"), "blog/index.html");
  assert.equal(resolveLink(s, "index.html", "blog"), "blog/index.html");
  assert.equal(resolveLink(s, "blog/post.html", "../about.html?x=1#top"), "about.html");
  assert.equal(resolveLink(s, "blog/post.html", "./index.html"), "blog/index.html");
  assert.equal(resolveLink(s, "blog/post.html", "/"), "index.html");
  assert.equal(resolveLink(s, "index.html", "img/a%20b.png"), "img/a b.png");
  assert.equal(resolveLink(s, "index.html", "#section"), "index.html");
  assert.equal(resolveLink(s, "index.html", "missing.html"), null);
  assert.equal(resolveLink(s, "index.html", "../../etc/passwd"), null, "cannot escape the site");
});

test("broken links and missing files", () => {
  const s = clean({ "contact.html": page({ title: "Contact", description: "c", body: '<h1>C</h1><a href="/nope">x</a><img src="gone.png" alt="" width="1" height="1"><script src="js/app.js"></script><a href="https://example.com/x">ok</a><a href="mailto:a@b.c">ok</a><a href="tel:123">ok</a>' }) });
  const f = get(s, "broken-link");
  assert.equal(f.severity, "high");
  assert.match(f.title, /^3 broken/);
  assert.match(f.where, /contact\.html → \/nope/);
});

test("commented-out markup is ignored", () => {
  assert.deepEqual(ids(clean({ "x.html": page({ title: "X", description: "x", body: '<h1>X</h1><!-- <a href="/dead">old</a> <img src="old.png"> -->' }) })), []);
});

test("SEO basics", () => {
  const s = site({
    "index.html": page({ title: "Same", description: "" }),
    "a.html": page({ title: "Same", viewport: false }),
    "b.html": page({ title: "", head: '<meta name="robots" content="noindex, nofollow">' }),
    "robots.txt": "User-agent: *\nDisallow: /\n",
  });
  const found = ids(s);
  for (const id of ["no-title", "duplicate-title", "no-description", "no-viewport", "noindex", "robots-block", "no-social-preview", "no-sitemap"]) assert.ok(found.includes(id), id);
});

test("a normal robots.txt is fine", () => {
  assert.deepEqual(ids(clean({ "robots.txt": "User-agent: *\nDisallow: /admin/\nSitemap: https://x.test/sitemap.xml\n" })), []);
});

test("accessibility basics", () => {
  const s = clean({
    "form.html": page({ title: "Form", description: "f", lang: "", body: '<h1>A</h1><h1>B</h1><img src="logo.svg" width="1" height="1"><input type="email" placeholder="Email"><input type="hidden" name="t"><button>Go</button>' }),
    "empty.html": page({ title: "Empty", description: "e", body: "<p>No heading</p>" }),
  });
  const found = ids(s);
  for (const id of ["no-lang", "img-no-alt", "multiple-h1", "no-h1", "input-no-label"]) assert.ok(found.includes(id), id);
});

test("labelled form fields pass", () => {
  const body = '<h1>F</h1><label for="e">Email</label><input id="e" type="email"><label>Name <input type="text"></label><input aria-label="Search" type="search"><select title="Country"></select><input type="submit">';
  assert.deepEqual(ids(clean({ "form.html": page({ title: "Form", description: "f", body }) })), []);
});

test("decorative images with empty alt pass", () => {
  assert.deepEqual(ids(clean({ "d.html": page({ title: "D", description: "d", body: '<h1>D</h1><img src="logo.svg" alt="" width="1" height="1">' }) })), []);
});

test("placeholder text, insecure assets and dead links", () => {
  const s = clean({ "draft.html": page({ title: "Draft", description: "d", body: '<h1>Draft</h1><p>Lorem ipsum dolor sit amet</p><a href="#">Click</a><script src="http://cdn.test/a.js"></script>' }) });
  const found = ids(s);
  for (const id of ["placeholder-text", "insecure-asset", "dead-link"]) assert.ok(found.includes(id), id);
});

test("TODO inside a script or a word is not placeholder text", () => {
  const body = "<h1>Our mastodon server</h1><p>See the photodocumentary.</p><script>// TODO: refactor\nconst x = 1;</script>";
  assert.deepEqual(ids(clean({ "ok.html": page({ title: "Ok", description: "o", body }) })), []);
});

test("missing favicon and 404 page", () => {
  const found = ids(site({ "index.html": page() }));
  assert.ok(found.includes("no-favicon") && found.includes("no-404"));
});

test("leaked secrets are found and never repeated", () => {
  const key = "sk_" + "live_" + "4eC39HqLyjWDarjtT1zdp7dc";
  const f = get(clean({ "assets/app.js": `fetch(u,{headers:{Authorization:"Bearer ${key}"}})` }), "leaked-secret");
  assert.equal(f.severity, "high");
  assert.match(f.where, /assets\/app\.js \(Stripe secret key\)/);
  assert.ok(!JSON.stringify(f).includes(key));
});

test("publishable keys and placeholders are not secrets", () => {
  assert.deepEqual(ids(clean({ "app.js": 'const pk = "pk_live_abcdefghijklmnopqrstuvwx"; const k = "sk_test_placeholder"; const a = "AKIA...";' })), []);
});

test("private files in the output folder", () => {
  const s = clean({ ".env": "A=1", ".git/HEAD": "ref: refs/heads/main", ".git/config": "[core]", "backup.sql": { size: 10 }, ".DS_Store": { size: 10 }, "app.js.map": "{}" });
  const f = get(s, "private-file");
  assert.equal(f.severity, "high");
  assert.match(f.where, /\.git\//);
  assert.equal((f.where.match(/\.git\//g) || []).length, 1, "the .git folder is reported once");
  assert.ok(ids(s).includes("source-maps"));
  assert.ok(!ids(clean({ ".env.example.txt": "A=", "key-features.html": page({ title: "K", description: "k" }) })).includes("private-file"));
});

test("heavy files and layout shift", () => {
  const s = clean({
    "hero.png": { size: 2 * 1024 * 1024 },
    "small.png": { size: 1000 },
    "bundle.js": { size: 900 * 1024, text: "" },
    "site.css": { size: 300 * 1024, text: "" },
    "p.html": page({ title: "P", description: "p", head: '<script src="bundle.js"></script>', body: '<h1>P</h1><img src="hero.png" alt="Hero">' }),
  });
  const found = runChecks(s);
  assert.match(found.find((f) => f.id === "heavy-image").where, /hero\.png \(2048 KB\)/);
  for (const id of ["heavy-script", "heavy-style", "img-no-size", "blocking-script"]) assert.ok(found.some((f) => f.id === id), id);
});

test("deferred and module scripts do not block", () => {
  const head = '<script src="logo.svg" defer></script><script type="module" src="logo.svg"></script><script async src="logo.svg"></script>';
  assert.deepEqual(ids(clean({ "p.html": page({ title: "P", description: "p", head }) })), []);
});

test("checks can be ignored, and findings are sorted with a fix each", () => {
  const s = site({ "index.html": page({ lang: "", body: "<p>lorem ipsum</p>" }) });
  assert.ok(!ids(s, { ignore: ["no-404", "no-favicon"] }).some((id) => id === "no-404" || id === "no-favicon"));
  const findings = runChecks(s);
  const rank = { high: 0, medium: 1, low: 2, info: 3 };
  for (let i = 1; i < findings.length; i++) assert.ok(rank[findings[i - 1].severity] <= rank[findings[i].severity]);
  for (const f of findings) assert.ok(f.id && f.title && f.where && f.fix);
});

test("verdicts", () => {
  const make = (...levels) => levels.map((severity) => ({ severity }));
  assert.equal(score(make("low", "info")).verdict, "Ready to ship");
  assert.equal(score(make("medium", "low")).verdict, "Ready after small fixes");
  assert.equal(score(make("high")).verdict, "Not ready");
  assert.equal(score(make("high", "high", "high", "high", "high")).grade, "F");
});

test("sites served from a subfolder", () => {
  const s = site({ "index.html": page(), "about/index.html": page({ title: "About" }), "logo.svg": "<svg/>" });
  assert.equal(resolveLink(s, "index.html", "/repo/about/", "/repo/"), "about/index.html");
  assert.equal(resolveLink(s, "about/index.html", "/repo", "repo"), "index.html");
  assert.equal(resolveLink(s, "index.html", "/repo/logo.svg?v=2", "repo"), "logo.svg");
  assert.equal(resolveLink(s, "index.html", "/repo/missing.html", "repo"), null);
  assert.equal(resolveLink(s, "index.html", "/other-app/", "repo"), OUTSIDE);
  assert.equal(resolveLink(s, "index.html", "/repository/", "repo"), OUTSIDE, "a longer name is not the base");
  assert.equal(resolveLink(s, "index.html", "about/", "repo"), "about/index.html", "relative links are unchanged");
  assert.equal(resolveLink(s, "index.html", "/repo/about/"), null, "without a base it is a missing folder");

  const linked = site({ "index.html": page({ body: '<h1>H</h1><a href="/repo/about/">About</a><a href="/repo/gone/">Gone</a><a href="/blog/">Blog</a>' }), "about/index.html": page({ title: "About" }) });
  const found = checkLinks(linked, "/repo/");
  assert.equal(found.length, 1);
  assert.match(found[0].where, /\/repo\/gone\//);
  assert.doesNotMatch(found[0].where, /blog|about/);
});

test("development URLs left in shipped files", () => {
  // Clean site with only public hosts is fine, including the reserved .test TLD and CDNs.
  assert.deepEqual(checkDevUrls(clean()), []);
  assert.deepEqual(
    checkDevUrls(site({ "app.js": 'fetch("https://api.example.com/v1")', "a.css": "a{background:url(//cdn.example.com/x.png)}" })),
    [],
  );

  // Local and private hosts can never work on a public site.
  const found = (text, name = "app.js") => {
    const f = checkDevUrls(site({ [name]: text }));
    return f.length ? f[0] : null;
  };
  assert.ok(found('const API = "http://localhost:3000/api";'), "localhost");
  assert.ok(found("fetch('https://127.0.0.1/data')"), "loopback IP");
  assert.ok(found('img.src = "//0.0.0.0:8080/a.png"'), "0.0.0.0 protocol-relative");
  assert.ok(found("ws://api.local/socket"), "*.local");
  assert.ok(found('"http://192.168.1.50/admin"'), "private IPv4 192.168");
  assert.ok(found('"http://10.0.0.5/x"'), "private IPv4 10.x");
  assert.ok(found('"http://172.16.4.4/x"'), "private IPv4 172.16-31");
  assert.ok(found("url(http://[::1]:5173/style.css)"), "IPv6 loopback");

  // Public look-alikes must NOT be flagged.
  assert.equal(found('"https://172.15.0.1/x"'), null, "172.15 is public");
  assert.equal(found('"https://172.32.0.1/x"'), null, "172.32 is public");
  assert.equal(found('"https://dev.to/article"'), null, "dev.to is a real site, not a dev host");
  assert.equal(found('"https://notlocalhost.com/x"'), null, "substring is not a match");
  assert.equal(found("// just a code comment about servers"), null, "prose in a comment is not a URL");

  // Reports each offending host once per file, high severity.
  const f = checkDevUrls(site({
    "config.js": 'const A="http://localhost:3000";const B="http://localhost:3000/x";const C="ws://10.1.2.3/live";',
    "index.html": page({ body: '<h1>H</h1><a href="http://127.0.0.1:8080/">Admin</a>' }),
  }));
  assert.equal(f.length, 1);
  assert.equal(f[0].id, "dev-url");
  assert.equal(f[0].severity, "high");
  assert.match(f[0].where, /config\.js/);
  assert.match(f[0].where, /index\.html/);
  assert.match(f[0].where, /localhost/);
  // one page listed once even with a repeated host
  assert.equal((f[0].where.match(/localhost/g) || []).length, 1);
});

test("checkPage runs the page-level checks on a single pasted page", () => {
  const ids = (html) => checkPage(html).map((f) => f.id);

  // A messy page trips several page-level checks, worst first.
  const messy = '<html><head><script src="http://localhost:3000/dev.js"></script></head><body><img src="a.png"><p>Lorem ipsum goes here.</p></body></html>';
  const found = ids(messy);
  assert.ok(found.includes("dev-url"), "localhost script");
  assert.ok(found.includes("no-title"), "no title");
  assert.ok(found.includes("no-viewport"), "no viewport");
  assert.ok(found.includes("no-lang"), "no lang");
  assert.ok(found.includes("img-no-alt"), "image without alt");
  assert.ok(found.includes("placeholder-text"), "lorem ipsum");
  assert.equal(checkPage(messy)[0].severity, "high", "most serious first");

  // Site-level checks that one page cannot judge must never fire here.
  const page1 = page({ body: '<h1>Hi</h1>', head: '<meta property="og:title" content="t"><meta property="og:description" content="d"><meta property="og:image" content="https://x.test/a.png">' });
  const clean = ids(page1);
  for (const id of ["no-favicon", "no-404", "no-sitemap", "heavy-image", "source-maps", "private-file", "broken-link"]) {
    assert.ok(!clean.includes(id), `${id} is site-level and should not fire on one page`);
  }
  assert.deepEqual(clean, [], "a sound page has no page-level findings");

  // A leaked key inside an inline script is still caught.
  assert.ok(ids('<html lang="en"><head><title>T</title><meta name="viewport" content="x"></head><body><h1>H</h1><script>const k="sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWX";</script></body></html>').includes("leaked-secret"));
});
