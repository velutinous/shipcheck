/**
 * Opt-in check of links to other websites. This is the only part of shipcheck
 * that uses the network, so it lives apart from the offline checks.
 */
import { htmlPages } from "./checks.js";
import { tags } from "./html.js";

const finding = (id, severity, title, where, fix) => ({ id, severity, title, where, fix });
const list = (items, max = 3) => (items.length > max ? `${items.slice(0, max).join(", ")} and ${items.length - max} more` : items.join(", "));

/** Every http(s) address the pages link to, with the pages that use it. Map<url, string[]> */
export function externalLinks(site) {
  const found = new Map();
  for (const { path, html } of htmlPages(site)) {
    const refs = [
      ...tags(html, "a").map((t) => t.href),
      ...tags(html, "link").filter((t) => /stylesheet|icon/i.test(t.rel || "")).map((t) => t.href),
      ...["script", "img", "iframe", "source", "video", "audio"].flatMap((n) => tags(html, n).map((t) => t.src)),
    ];
    for (const ref of refs) {
      let url;
      try {
        url = new URL(String(ref ?? "").trim());
      } catch {
        continue; // relative links are the offline check's job
      }
      if (url.protocol !== "http:" && url.protocol !== "https:") continue;
      url.hash = "";
      const pages = found.get(url.href) ?? found.set(url.href, []).get(url.href);
      if (!pages.includes(path)) pages.push(path);
    }
  }
  return found;
}

const GONE = new Set([404, 410]);
const NO_SUCH_HOST = new Set(["ENOTFOUND", "EAI_NONAME", "ECONNREFUSED"]);

/**
 * "ok", "dead" (the page is gone or the domain does not exist) or "unknown"
 * (blocked, rate-limited, slow or erroring: often fine in a browser, so never called broken).
 */
export async function probe(url, { fetch = globalThis.fetch, timeout = 10000 } = {}) {
  const attempt = async (method) => {
    const response = await fetch(url, { method, redirect: "follow", signal: AbortSignal.timeout(timeout), headers: { "user-agent": "shipcheck (link check)", accept: "*/*" } });
    await response.body?.cancel?.().catch(() => {});
    return response.status;
  };
  try {
    let status = await attempt("HEAD");
    if (status >= 400) status = await attempt("GET"); // many servers answer HEAD wrongly
    if (status < 400) return { state: "ok", status };
    return { state: GONE.has(status) ? "dead" : "unknown", status };
  } catch (error) {
    const code = error?.cause?.code || error?.code || error?.name || "error";
    return { state: NO_SUCH_HOST.has(code) ? "dead" : "unknown", status: code };
  }
}

/** Probe every external link, a few at a time, and turn the results into findings. */
export async function checkExternal(site, { concurrency = 8, ...options } = {}) {
  const links = [...externalLinks(site).entries()];
  const results = new Array(links.length);
  let next = 0;
  const worker = async () => {
    while (next < links.length) {
      const i = next++;
      results[i] = await probe(links[i][0], options);
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, concurrency), links.length) }, worker));

  const describe = (i) => `${links[i][1][0]} → ${links[i][0]} (${results[i].status})`;
  const pick = (state) => links.map((_, i) => i).filter((i) => results[i].state === state).map(describe);
  const dead = pick("dead");
  const unknown = pick("unknown");
  const out = [];
  if (dead.length) out.push(finding("broken-external-link", "medium", `${dead.length} link${dead.length === 1 ? "" : "s"} to other websites ${dead.length === 1 ? "is" : "are"} dead`, list(dead), "Update or remove the link. The page is gone or the domain no longer exists."));
  if (unknown.length) out.push(finding("unverified-external-link", "info", `${unknown.length} link${unknown.length === 1 ? "" : "s"} to other websites could not be confirmed`, list(unknown), "Open these in a browser. Sites that block automated checks or were slow to answer end up here."));
  return { checked: links.length, findings: out };
}
