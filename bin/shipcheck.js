#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { scan, scanWithExternal } from "../lib/scan.js";
import { renderHtml } from "../lib/report.js";

const args = process.argv.slice(2);
const value = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const valueFlags = new Set(["--fail-on", "--ignore", "--html", "--base"]);
const target = args.find((a, i) => !a.startsWith("-") && !valueFlags.has(args[i - 1]));

const HELP = `shipcheck: is this website ready to launch?

Usage
  shipcheck <folder> [options]

  <folder> is your build output: ./dist, ./public, ./_site, ./out ...

Options
  --json              Print the result as JSON.
  --html <file>       Also save a shareable HTML report to this file.
  --fail-on <level>   Exit with code 1 at this level or worse: high (default), medium, low, none.
  --base <path>       The path the site is served from, when it is not the domain root.
                      For https://name.github.io/my-repo/ use --base /my-repo/
  --external          Also test links to other websites. Uses the network.
  --ignore <ids>      Comma-separated check ids to skip, such as no-sitemap,source-maps.
  -h, --help          Show this help.
`;

if (!target || args.includes("-h") || args.includes("--help")) {
  console.log(HELP);
  process.exit(target ? 0 : 1);
}

const failOn = value("--fail-on") ?? "high";
const LEVELS = ["high", "medium", "low"];
if (!["none", ...LEVELS].includes(failOn)) {
  console.error(`Unknown --fail-on level "${failOn}". Use high, medium, low or none.`);
  process.exit(2);
}

const color = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code, text) => (color ? `\x1b[${code}m${text}\x1b[0m` : text);
const STYLE = { high: (t) => paint("1;31", t), medium: (t) => paint("33", t), low: (t) => paint("36", t), info: (t) => paint("2", t) };
const GRADE = { A: "1;32", B: "32", C: "33", D: "31", F: "1;31" };

let result;
try {
  const options = { base: value("--base"), ignore: (value("--ignore") || "").split(",").map((s) => s.trim()).filter(Boolean) };
  result = args.includes("--external") ? await scanWithExternal(target, options) : scan(target, options);
} catch (error) {
  console.error(`shipcheck: ${error.message}`);
  process.exit(2);
}

const htmlFile = value("--html");
if (args.includes("--html")) {
  if (!htmlFile || htmlFile.startsWith("-")) {
    console.error("--html needs a file name, such as --html report.html");
    process.exit(2);
  }
  try {
    writeFileSync(htmlFile, renderHtml(result));
  } catch (error) {
    console.error(`shipcheck: could not write ${htmlFile}: ${error.message}`);
    process.exit(2);
  }
}

if (args.includes("--json")) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`\n  ${paint("1", result.verdict)}  ${paint("2", `${result.pages} page${result.pages === 1 ? "" : "s"}, ${result.files} files in ${result.folder}${result.externalLinks == null ? "" : `, ${result.externalLinks} outside link${result.externalLinks === 1 ? "" : "s"} tested`}`)}`);
  console.log(`  Grade ${paint(GRADE[result.grade], result.grade)}  ${paint("2", `${result.points}/100`)}\n`);
  for (const f of result.findings) {
    console.log(`  ${STYLE[f.severity](f.severity.toUpperCase().padEnd(6))} ${f.title}  ${paint("2", `[${f.id}]`)}`);
    console.log(`         ${paint("2", f.where)}`);
    console.log(`         Fix: ${f.fix}\n`);
  }
  const count = (level) => result.findings.filter((f) => f.severity === level).length;
  console.log(result.findings.length ? `  ${count("high")} high, ${count("medium")} medium, ${count("low")} low, ${count("info")} info\n` : "  Nothing to fix.\n");
  if (htmlFile) console.log(`  Report saved to ${htmlFile}\n`);
}

const limit = LEVELS.indexOf(failOn);
const failed = failOn !== "none" && result.findings.some((f) => LEVELS.includes(f.severity) && LEVELS.indexOf(f.severity) <= limit);
process.exit(failed ? 1 : 0);
