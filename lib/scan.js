import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { runChecks, score, htmlPages, arrange } from "./checks.js";
import { checkExternal } from "./external.js";

const TEXT = /\.(html?|css|m?js|json|xml|txt|svg|map|webmanifest|md|ya?ml|toml|env.*|vars|php|sql)$|(^|\/)\.env/i;
const MAX_TEXT = 5 * 1024 * 1024;
const SKIP_DIRS = new Set(["node_modules"]);

/** Read a build folder into the in-memory shape the checks use. */
export function loadSite(dir) {
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`"${dir}" is not a folder`);
  const files = new Map();
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(full);
        continue;
      }
      const path = relative(dir, full).split(sep).join("/");
      const size = statSync(full).size;
      const file = { size };
      if (TEXT.test(path) && size <= MAX_TEXT) file.text = readFileSync(full, "utf8");
      files.set(path, file);
    }
  };
  walk(dir);
  return { files };
}

export function scan(dir, options) {
  const site = loadSite(dir);
  const pages = htmlPages(site).length;
  if (!pages) throw new Error(`No HTML files found in "${dir}". Point shipcheck at your build output, such as ./dist or ./public.`);
  const findings = runChecks(site, options);
  return { folder: dir, pages, files: site.files.size, ...score(findings), findings };
}

/** Like scan, plus a live check of links to other websites. Needs network access. */
export async function scanWithExternal(dir, options = {}) {
  const result = scan(dir, options);
  const external = await checkExternal(loadSite(dir), options.external);
  const findings = arrange([...result.findings, ...external.findings], options.ignore);
  return { ...result, ...score(findings), findings, externalLinks: external.checked };
}
