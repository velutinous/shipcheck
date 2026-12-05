/** Small, forgiving HTML helpers. Enough for auditing, with no dependencies. */

export function stripComments(html) {
  return String(html).replace(/<!--[\s\S]*?-->/g, "");
}

/** All opening tags with this name, as attribute maps. Attribute names are lower-cased. */
export function tags(html, name) {
  const found = [];
  const re = new RegExp(`<${name}(?=[\\s>/])([^>]*)>`, "gi");
  let m;
  while ((m = re.exec(html))) {
    const attrs = {};
    const attrRe = /([a-zA-Z_:@][\w:.@-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
    let a;
    while ((a = attrRe.exec(m[1]))) attrs[a[1].toLowerCase()] = a[2] ?? a[3] ?? a[4] ?? "";
    found.push(attrs);
  }
  return found;
}

/** Text content of the first element with this name, tags removed and whitespace collapsed. */
export function textOf(html, name) {
  const m = new RegExp(`<${name}(?=[\\s>])[^>]*>([\\s\\S]*?)</${name}>`, "i").exec(html);
  return m ? m[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim() : null;
}

/** The page's visible text: scripts, styles and tags removed. */
export function visibleText(html) {
  return stripComments(html)
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
}

export function meta(html, key) {
  const hit = tags(html, "meta").find((t) => (t.name || t.property || "").toLowerCase() === key);
  return hit ? (hit.content ?? "") : null;
}
