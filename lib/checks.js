/**
 * shipcheck checks. Each takes a "site": an in-memory map of every file in the
 * build folder, so the checks are pure and can be tested without touching disk.
 *
 * site = { files: Map<"path/from/root.html", { size, text? }> }
 *   text is present for text files (HTML, CSS, JS, JSON, XML, TXT...) and absent for binaries.
 */
import { tags, textOf, visibleText, stripComments, meta } from "./html.js";

const finding = (id, severity, title, where, fix) => ({ id, severity, title, where, fix });
const KB = 1024;
const list = (items, max = 3) => (items.length > max ? `${items.slice(0, max).join(", ")} and ${items.length - max} more` : items.join(", "));

export const htmlPages = (site) => [...site.files.entries()].filter(([p]) => /\.html?$/i.test(p)).map(([path, f]) => ({ path, html: stripComments(f.text || "") }));

// ------------------------------------------------------------ broken links ---

const SKIP_LINK = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#|$)/i; // external, mailto:, tel:, data:, protocol-relative, in-page

export const OUTSIDE = "(outside this site)";

/** "/docs/", "docs" and "/docs" all mean the site is served from /docs/. */
export const normalizeBase = (base) => String(base ?? "").split("/").filter(Boolean).join("/");

/**
 * Resolve a link found on `fromPath` to a file in the site, or null if nothing matches.
 * `base` is the address the site is served from when that is not the domain root,
 * such as "my-repo" for https://name.github.io/my-repo/. Root-relative links are read
 * against it, and ones that point elsewhere on the domain cannot be checked.
 */
export function resolveLink(site, fromPath, link, base = "") {
  let target = String(link).trim().split("#")[0].split("?")[0];
  if (!target) return fromPath;
  try {
    target = decodeURIComponent(target);
  } catch {}
  base = normalizeBase(base);
  if (base && target.startsWith("/")) {
    if (target === `/${base}`) target = "/";
    else if (target.startsWith(`/${base}/`)) target = target.slice(base.length + 1);
    else return OUTSIDE;
  }
  const parts = target.startsWith("/") ? [] : fromPath.split("/").slice(0, -1);
  for (const part of target.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  const path = parts.join("/");
  const candidates = target.endsWith("/") || path === "" ? [join(path, "index.html")] : [path, `${path}.html`, join(path, "index.html")];
  return candidates.find((c) => site.files.has(c)) ?? null;
}
const join = (a, b) => (a ? `${a}/${b}` : b);

export function checkLinks(site, base = "") {
  const broken = new Map(); // "page → link"
  for (const { path, html } of htmlPages(site)) {
    const refs = [
      ...tags(html, "a").map((t) => t.href),
      ...tags(html, "link").map((t) => t.href),
      ...["script", "img", "iframe", "source", "video", "audio"].flatMap((n) => tags(html, n).map((t) => t.src)),
    ].filter((r) => r != null && !SKIP_LINK.test(r.trim()));
    for (const ref of refs) if (resolveLink(site, path, ref, base) === null) broken.set(`${path} → ${ref}`, true);
  }
  const all = [...broken.keys()];
  return all.length ? [finding("broken-link", "high", `${all.length} broken link${all.length === 1 ? "" : "s"} or missing file${all.length === 1 ? "" : "s"}`, list(all), "Fix the address or add the missing file.")] : [];
}

// --------------------------------------------------------------- dev URLs ---

/** Pull the host out of every URL-like token in a text file. */
const URL_HOST = /(?:[a-z][a-z0-9+.-]*:)?\/\/(\[[^\]]+\]|[^/\s"'`)<>\\]+)/gi;

/** A host that only exists on a developer's own machine or private network. */
function isDevHost(host) {
  let h = host.toLowerCase();
  h = h.replace(/^[^@]*@/, ""); // strip user:pass@
  if (h.startsWith("[")) h = h.slice(1, h.indexOf("]") === -1 ? undefined : h.indexOf("]")); // [::1]:port → ::1
  else h = h.replace(/:\d+$/, ""); // host:port → host
  if (h === "localhost" || h.endsWith(".localhost")) return true;
  if (h.endsWith(".local")) return true;
  if (h === "0.0.0.0" || h === "::1") return true;
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true; // 127.0.0.0/8 loopback
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true; // 10.0.0.0/8
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true; // 192.168.0.0/16
  if (/^169\.254\.\d{1,3}\.\d{1,3}$/.test(h)) return true; // link-local
  const m = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(h); // 172.16.0.0/12
  if (m && +m[1] >= 16 && +m[1] <= 31) return true;
  return false;
}

export function checkDevUrls(site) {
  const hits = [];
  for (const [path, file] of site.files) {
    if (!file.text) continue;
    const hosts = new Set();
    for (const [, host] of file.text.matchAll(URL_HOST)) if (isDevHost(host)) hosts.add(host.replace(/^[^@]*@/, ""));
    if (hosts.size) hits.push(`${path} (${[...hosts].slice(0, 2).join(", ")}${hosts.size > 2 ? `, +${hosts.size - 2}` : ""})`);
  }
  return hits.length
    ? [finding("dev-url", "high", "Development addresses are still in the files", list(hits), "Point these at the live address. A localhost or private-network URL works on your machine but not for anyone visiting the site.")]
    : [];
}

// -------------------------------------------------------------------- SEO ---

export function checkSeo(site) {
  const out = [];
  const pages = htmlPages(site).filter((p) => !/(^|\/)404\.html$/.test(p.path));
  const missing = (test) => pages.filter(test).map((p) => p.path);

  const noTitle = missing((p) => !textOf(p.html, "title"));
  if (noTitle.length) out.push(finding("no-title", "high", "Pages without a title", list(noTitle), "Add a unique <title> to every page."));

  const byTitle = new Map();
  for (const p of pages) {
    const t = textOf(p.html, "title");
    if (t) byTitle.set(t, [...(byTitle.get(t) || []), p.path]);
  }
  const dupes = [...byTitle.entries()].filter(([, paths]) => paths.length > 1);
  if (dupes.length) out.push(finding("duplicate-title", "medium", "Pages share the same title", list(dupes.map(([t, paths]) => `"${t}" on ${paths.length} pages`)), "Give each page its own title so search results can tell them apart."));

  const noDesc = missing((p) => !meta(p.html, "description"));
  if (noDesc.length) out.push(finding("no-description", "medium", "Pages without a meta description", list(noDesc), 'Add <meta name="description" content="..."> to every page.'));

  const noViewport = missing((p) => !meta(p.html, "viewport"));
  if (noViewport.length) out.push(finding("no-viewport", "high", "Pages that will not fit phone screens", list(noViewport), 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.'));

  const noindex = missing((p) => /noindex/i.test(meta(p.html, "robots") || ""));
  if (noindex.length) out.push(finding("noindex", "high", "Pages are hidden from search engines", list(noindex), "Remove the noindex robots tag, unless these pages are meant to stay private."));

  const robots = site.files.get("robots.txt")?.text;
  if (robots && /^\s*disallow:\s*\/\s*$/im.test(robots) && !/^\s*allow:/im.test(robots)) {
    out.push(finding("robots-block", "high", "robots.txt blocks the whole site", "robots.txt", 'Remove "Disallow: /". It is a common leftover from staging.'));
  }

  const home = pages.find((p) => p.path === "index.html");
  if (home) {
    const og = ["og:title", "og:description", "og:image"].filter((k) => !meta(home.html, k));
    if (og.length) out.push(finding("no-social-preview", "low", "The home page has no social preview", `index.html is missing ${og.join(", ")}`, "Add Open Graph tags so shared links show a title, description and image."));
  }
  if (!site.files.has("sitemap.xml") && pages.length > 1) out.push(finding("no-sitemap", "info", "No sitemap.xml", "site root", "Add a sitemap so search engines find every page."));
  return out;
}

// ---------------------------------------------------------- accessibility ---

export function checkAccessibility(site) {
  const out = [];
  const pages = htmlPages(site);
  const where = (test) => pages.filter(test).map((p) => p.path);

  const noLang = where((p) => !tags(p.html, "html")[0]?.lang);
  if (noLang.length) out.push(finding("no-lang", "medium", "Pages do not declare their language", list(noLang), 'Add a lang attribute, such as <html lang="en">, so screen readers pronounce the page correctly.'));

  const noAlt = [];
  for (const p of pages) {
    const n = tags(p.html, "img").filter((t) => !("alt" in t)).length;
    if (n) noAlt.push(`${p.path} (${n})`);
  }
  if (noAlt.length) out.push(finding("img-no-alt", "medium", "Images without alt text", list(noAlt), 'Describe each image in its alt attribute. Use alt="" for purely decorative images.'));

  const h1 = (p) => tags(p.html, "h1").length;
  const noH1 = where((p) => h1(p) === 0 && !/(^|\/)404\.html$/.test(p.path));
  if (noH1.length) out.push(finding("no-h1", "low", "Pages without a main heading", list(noH1), "Add one <h1> that says what the page is about."));
  const manyH1 = where((p) => h1(p) > 1);
  if (manyH1.length) out.push(finding("multiple-h1", "low", "Pages with more than one main heading", list(manyH1), "Keep a single <h1> and use <h2> for sections."));

  const unlabeled = [];
  for (const p of pages) {
    const labelled = new Set(tags(p.html, "label").map((t) => t.for).filter(Boolean));
    // A field written inside its <label>...</label> is labelled, so look only at fields outside one.
    const outside = p.html.replace(/<label(?=[\s>])[\s\S]*?<\/label>/gi, " ");
    const bare = [...tags(outside, "input"), ...tags(outside, "select"), ...tags(outside, "textarea")].filter((t) => {
      if (/^(hidden|submit|button|reset|image)$/i.test(t.type || "")) return false;
      return !(t.id && labelled.has(t.id)) && !t["aria-label"] && !t["aria-labelledby"] && !t.title;
    });
    if (bare.length) unlabeled.push(`${p.path} (${bare.length})`);
  }
  if (unlabeled.length) out.push(finding("input-no-label", "medium", "Form fields without labels", list(unlabeled), "Give every field a <label>. A placeholder is not a label."));
  return out;
}

// ---------------------------------------------------------------- content ---

const PLACEHOLDERS = [/lorem ipsum/i, /\bTODO\b/, /\bFIXME\b/, /\byour (company|name|title) here\b/i, /\bcoming soon\.\.\./i];

export function checkContent(site) {
  const out = [];
  const pages = htmlPages(site);
  const placeholder = pages.filter((p) => PLACEHOLDERS.some((re) => re.test(visibleText(p.html)))).map((p) => p.path);
  if (placeholder.length) out.push(finding("placeholder-text", "high", "Placeholder text is still on the page", list(placeholder), "Replace lorem ipsum, TODO and other filler before launch."));

  const mixed = [];
  for (const p of pages) {
    const refs = [...["script", "img", "iframe", "source"].flatMap((n) => tags(p.html, n).map((t) => t.src)), ...tags(p.html, "link").filter((t) => /stylesheet|icon/i.test(t.rel || "")).map((t) => t.href)];
    if (refs.some((r) => /^http:\/\//i.test(r || ""))) mixed.push(p.path);
  }
  if (mixed.length) out.push(finding("insecure-asset", "medium", "Files are loaded over plain HTTP", list(mixed), "Load every script, stylesheet and image over https://."));

  const emptyLinks = pages.filter((p) => tags(p.html, "a").some((t) => t.href === "#" || t.href === "" || /^javascript:/i.test(t.href || ""))).map((p) => p.path);
  if (emptyLinks.length) out.push(finding("dead-link", "low", "Links that go nowhere", list(emptyLinks), 'Point href="#" links at a real destination, or use a <button>.'));

  const hasFavicon = ["favicon.ico", "favicon.svg", "favicon.png"].some((f) => site.files.has(f)) || pages.some((p) => tags(p.html, "link").some((t) => /icon/i.test(t.rel || "")));
  if (pages.length && !hasFavicon) out.push(finding("no-favicon", "low", "No favicon", "site root", "Add a favicon so the site has an icon in browser tabs and bookmarks."));
  if (pages.length && !site.files.has("404.html")) out.push(finding("no-404", "low", "No 404 page", "site root", "Add a 404.html so mistyped addresses get a helpful page."));
  return out;
}

// ---------------------------------------------------------------- secrets ---

const SECRET_PATTERNS = [
  ["AWS access key", /\b(AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["GitHub token", /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b/],
  ["GitHub fine-grained token", /\bgithub_pat_[A-Za-z0-9_]{60,}\b/],
  ["Anthropic API key", /\bsk-ant-[A-Za-z0-9_-]{24,}\b/],
  ["OpenAI API key", /\bsk-(proj-)?[A-Za-z0-9_-]{40,}\b/],
  ["Stripe secret key", /\b(sk|rk)_live_[A-Za-z0-9]{20,}\b/],
  ["Slack token", /\bxox[abprs]-[A-Za-z0-9-]{20,}\b/],
  ["private key", /-----BEGIN (RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/],
];
const PRIVATE_FILES = [/(^|\/)\.env(\.(?!example|sample|template|dist|defaults)[\w.-]+)?$/i, /(^|\/)\.git\//, /(^|\/)\.DS_Store$/, /(^|\/)\.dev\.vars$/, /\.(pem|key|p12|pfx)$/i, /(^|\/)(id_rsa|id_ed25519)$/, /\.(sql|sqlite|bak|backup)$/i, /(^|\/)wp-config\.php/i];

export function checkSecrets(site) {
  const out = [];
  const leaked = [];
  for (const [path, file] of site.files) {
    if (!file.text) continue;
    const hit = SECRET_PATTERNS.find(([, re]) => re.test(file.text));
    if (hit) leaked.push(`${path} (${hit[0]})`); // never echo the value itself
  }
  if (leaked.length) out.push(finding("leaked-secret", "high", "Secret keys are in files that will be public", list(leaked), "Remove the key from the code, load it on the server instead, and revoke the exposed key."));

  const exposed = [...site.files.keys()].filter((p) => PRIVATE_FILES.some((re) => re.test(p)));
  const folded = [...new Set(exposed.map((p) => (/(^|\/)\.git\//.test(p) ? p.replace(/\.git\/.*$/, ".git/") : p)))];
  if (folded.length) out.push(finding("private-file", "high", "Private files are in the published folder", list(folded), "Remove these files from the build output. Anyone can download them once the site is live."));

  const maps = [...site.files.keys()].filter((p) => /\.map$/i.test(p));
  if (maps.length) out.push(finding("source-maps", "info", "Source maps are published", `${maps.length} .map file${maps.length === 1 ? "" : "s"}`, "This exposes your original source code. Remove them if that matters to you."));
  return out;
}

// ------------------------------------------------------------------ weight ---

export function checkWeight(site, limits = {}) {
  const { image = 500 * KB, script = 500 * KB, style = 200 * KB } = limits;
  const out = [];
  const over = (re, limit) => [...site.files.entries()].filter(([p, f]) => re.test(p) && f.size > limit).sort((a, b) => b[1].size - a[1].size).map(([p, f]) => `${p} (${Math.round(f.size / KB)} KB)`);

  const images = over(/\.(png|jpe?g|gif|webp|avif|bmp)$/i, image);
  if (images.length) out.push(finding("heavy-image", "medium", "Very large images", list(images), "Resize and compress them, or convert to WebP or AVIF. Large images are the most common cause of a slow page."));
  const scripts = over(/\.m?js$/i, script);
  if (scripts.length) out.push(finding("heavy-script", "low", "Very large scripts", list(scripts), "Split the bundle, remove unused libraries, and make sure it is minified."));
  const styles = over(/\.css$/i, style);
  if (styles.length) out.push(finding("heavy-style", "low", "Very large stylesheets", list(styles), "Remove unused CSS and minify the file."));

  const noSize = [];
  for (const p of htmlPages(site)) {
    const n = tags(p.html, "img").filter((t) => !(t.width && t.height) && !/^data:/.test(t.src || "")).length;
    if (n) noSize.push(`${p.path} (${n})`);
  }
  if (noSize.length) out.push(finding("img-no-size", "low", "Images without width and height", list(noSize), "Set width and height on images so the page does not jump while loading."));

  const blocking = htmlPages(site).filter((p) => {
    const head = /<head[\s>][\s\S]*?<\/head>/i.exec(p.html)?.[0] || "";
    return tags(head, "script").some((t) => t.src && !("defer" in t) && !("async" in t) && t.type !== "module");
  }).map((p) => p.path);
  if (blocking.length) out.push(finding("blocking-script", "low", "Scripts delay the first paint", list(blocking), "Add defer to scripts in <head>, or move them to the end of <body>."));
  return out;
}

// ------------------------------------------------------------------ result ---

const ORDER = { high: 0, medium: 1, low: 2, info: 3 };
const COST = { high: 20, medium: 8, low: 3, info: 0 };

export function runChecks(site, options = {}) {
  const findings = [...checkLinks(site, options.base), ...checkDevUrls(site), ...checkSecrets(site), ...checkSeo(site), ...checkAccessibility(site), ...checkContent(site), ...checkWeight(site, options.limits)];
  return arrange(findings, options.ignore);
}

/** Findings that need the whole build folder, not a single page, and so are skipped by checkPage. */
const SITE_LEVEL = new Set(["broken-link", "no-favicon", "no-404", "no-sitemap", "source-maps", "private-file", "heavy-image", "heavy-script", "heavy-style", "duplicate-title"]);

/**
 * Run the page-level checks on one HTML page, for a browser demo or a quick look.
 * It cannot judge whole-build problems (broken links between pages, missing files,
 * file weight, exposed files) — use runChecks on a build folder for those.
 */
export function checkPage(html) {
  const text = String(html ?? "");
  const site = { files: new Map([["index.html", { text, size: text.length }]]) };
  const findings = [...checkDevUrls(site), ...checkSecrets(site), ...checkSeo(site), ...checkAccessibility(site), ...checkContent(site), ...checkWeight(site)];
  return arrange(findings.filter((f) => !SITE_LEVEL.has(f.id)));
}

/** Drop ignored ids and put the most serious findings first. */
export function arrange(findings, ignore = []) {
  const skip = new Set(ignore || []);
  return findings.filter((f) => !skip.has(f.id)).sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
}

export function score(findings) {
  const points = Math.max(0, 100 - findings.reduce((sum, f) => sum + COST[f.severity], 0));
  const grade = points >= 90 ? "A" : points >= 75 ? "B" : points >= 60 ? "C" : points >= 40 ? "D" : "F";
  const blockers = findings.filter((f) => f.severity === "high").length;
  const verdict = blockers ? "Not ready" : findings.some((f) => f.severity === "medium") ? "Ready after small fixes" : "Ready to ship";
  return { points, grade, verdict };
}
