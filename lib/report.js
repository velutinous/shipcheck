// Builds a single self-contained HTML report. No scripts, no outside files,
// so it can be emailed, attached to a ticket or kept as a build artifact.

const escape = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const GRADE_COLOR = { A: "#2CB67D", B: "#2CB67D", C: "#E0A93B", D: "#E8703A", F: "#E5484D" };
const LEVELS = ["high", "medium", "low", "info"];
const LABEL = { high: "High", medium: "Medium", low: "Low", info: "Info" };

/** @param {{folder:string,pages:number,files:number,points:number,grade:string,verdict:string,findings:Array}} result */
export function renderHtml(result, { date = new Date() } = {}) {
  const count = (level) => result.findings.filter((f) => f.severity === level).length;
  const color = GRADE_COLOR[result.grade] || "#7F5AF0";
  const summary = LEVELS.map((l) => `<li class="${l}"><b>${count(l)}</b> ${LABEL[l]}</li>`).join("");
  const sorted = [...result.findings].sort((a, b) => LEVELS.indexOf(a.severity) - LEVELS.indexOf(b.severity));
  const items = sorted.map((f) => `
    <article class="finding ${escape(f.severity)}">
      <header><span class="badge">${escape(LABEL[f.severity] || f.severity)}</span><h2>${escape(f.title)}</h2><code>${escape(f.id)}</code></header>
      <p class="where">${escape(f.where)}</p>
      <p class="fix"><b>Fix:</b> ${escape(f.fix)}</p>
    </article>`).join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>shipcheck report: ${escape(result.verdict)}</title>
<style>
  :root { color-scheme: light dark; --bg:#fff; --fg:#16161a; --muted:#6b6b76; --card:#f6f6f9; --line:#e3e3ea; }
  @media (prefers-color-scheme: dark) { :root { --bg:#0f0f14; --fg:#f4f4f6; --muted:#9a9aa8; --card:#1a1a22; --line:#2a2a36; } }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--fg); font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif; }
  main { max-width:820px; margin:0 auto; padding:40px 20px 64px; }
  .top { display:flex; gap:24px; align-items:center; flex-wrap:wrap; }
  .grade { width:96px; height:96px; border-radius:50%; border:6px solid ${color}; color:${color}; display:grid; place-items:center; font-size:44px; font-weight:800; flex:none; }
  h1 { margin:0; font-size:32px; line-height:1.2; }
  .meta { margin:4px 0 0; color:var(--muted); overflow-wrap:anywhere; }
  .counts { list-style:none; display:flex; gap:10px; flex-wrap:wrap; padding:0; margin:28px 0; }
  .counts li { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:10px 16px; min-width:110px; }
  .counts b { display:block; font-size:24px; }
  .finding { background:var(--card); border:1px solid var(--line); border-left:5px solid var(--muted); border-radius:10px; padding:16px 18px; margin:0 0 14px; }
  .finding header { display:flex; gap:10px; align-items:center; flex-wrap:wrap; }
  .finding h2 { margin:0; font-size:18px; flex:1 1 240px; }
  .badge { font-size:12px; font-weight:700; text-transform:uppercase; letter-spacing:.04em; padding:2px 8px; border-radius:999px; border:1px solid currentColor; }
  code { font:13px ui-monospace,Menlo,Consolas,monospace; color:var(--muted); }
  .where { margin:10px 0 6px; color:var(--muted); font:14px ui-monospace,Menlo,Consolas,monospace; overflow-wrap:anywhere; }
  .fix { margin:0; }
  .high { border-left-color:#E5484D; } .high .badge, .counts .high b { color:#E5484D; }
  .medium { border-left-color:#E0A93B; } .medium .badge, .counts .medium b { color:#C98A12; }
  .low { border-left-color:#3B9EE0; } .low .badge, .counts .low b { color:#3B9EE0; }
  .clean { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:24px; text-align:center; }
  footer { margin-top:36px; color:var(--muted); font-size:14px; }
  a { color:#7F5AF0; }
</style>
</head>
<body>
<main>
  <div class="top">
    <div class="grade" role="img" aria-label="Grade ${escape(result.grade)}">${escape(result.grade)}</div>
    <div>
      <h1>${escape(result.verdict)}</h1>
      <p class="meta">${escape(result.points)}/100 · ${escape(result.pages)} page${result.pages === 1 ? "" : "s"}, ${escape(result.files)} files in ${escape(result.folder)}</p>
    </div>
  </div>
  <ul class="counts">${summary}</ul>
  ${items || '<p class="clean">Nothing to fix. This site is ready to ship.</p>'}
  <footer>Checked on ${escape(date.toISOString().slice(0, 10))} with <a href="https://github.com/velutinous/shipcheck">shipcheck</a>.</footer>
</main>
</body>
</html>
`;
}
