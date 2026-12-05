/** Build an in-memory site from { "path": "text" | { size } }. */
export function site(files) {
  const map = new Map();
  for (const [path, value] of Object.entries(files)) {
    map.set(path, typeof value === "string" ? { size: Buffer.byteLength(value), text: value } : value);
  }
  return { files: map };
}

export const page = ({ title = "Home", description = "A page.", lang = "en", viewport = true, body = "<h1>Hello</h1>", head = "" } = {}) =>
  `<!doctype html><html${lang ? ` lang="${lang}"` : ""}><head>${title ? `<title>${title}</title>` : ""}${description ? `<meta name="description" content="${description}">` : ""}${
    viewport ? '<meta name="viewport" content="width=device-width, initial-scale=1">' : ""
  }${head}</head><body>${body}</body></html>`;

const OG = '<meta property="og:title" content="t"><meta property="og:description" content="d"><meta property="og:image" content="https://x.test/a.png"><link rel="icon" href="/favicon.svg">';

/** A site with nothing wrong, to add one problem to at a time. */
export const clean = (extra = {}) =>
  site({
    "index.html": page({ head: OG, body: '<h1>Home</h1><a href="/about">About</a><img src="logo.svg" alt="Logo" width="10" height="10">' }),
    "about.html": page({ title: "About", description: "About us." }),
    "404.html": page({ title: "Not found" }),
    "favicon.svg": "<svg/>",
    "logo.svg": "<svg/>",
    "sitemap.xml": "<urlset/>",
    ...extra,
  });
