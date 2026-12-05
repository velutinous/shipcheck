#!/usr/bin/env node
// Entry point for the GitHub Action. Reads its inputs from the environment,
// writes a summary to the job page, and sets the exit code.
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { scan, scanWithExternal } from "../lib/scan.js";

const LEVELS = ["high", "medium", "low"];

/** File names and page text come from the site being checked, so keep them from being read as Markdown or HTML. */
export function escapeCell(text) {
  return String(text).replace(/[\r\n]+/g, " ").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/[\\`*_{}[\]()#+!|~-]/g, "\\$&");
}

export function summary(result) {
  const icon = { high: "🔴", medium: "🟠", low: "🔵", info: "⚪" };
  const rows = result.findings.map((f) => `| ${icon[f.severity]} ${f.severity} | ${escapeCell(f.title)} | ${escapeCell(f.where)} | ${escapeCell(f.fix)} |`);
  return [
    `## shipcheck: ${result.verdict}, grade ${result.grade} (${result.points}/100)`,
    "",
    `${result.pages} pages, ${result.files} files`,
    "",
    ...(rows.length ? ["| Severity | Finding | Where | Fix |", "|---|---|---|---|", ...rows] : ["Nothing to fix."]),
    "",
  ].join("\n");
}

export function shouldFail(result, failOn) {
  const limit = LEVELS.indexOf(failOn);
  return failOn !== "none" && result.findings.some((f) => LEVELS.includes(f.severity) && LEVELS.indexOf(f.severity) <= limit);
}

function fail(message) {
  console.error(`::error::${message}`);
  process.exit(2);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const folder = process.env.SHIPCHECK_FOLDER;
  const failOn = (process.env.SHIPCHECK_FAIL_ON || "high").toLowerCase();
  const ignore = (process.env.SHIPCHECK_IGNORE || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!folder) fail("The folder input is required.");
  if (!["none", ...LEVELS].includes(failOn)) fail(`Unknown fail-on level "${failOn}". Use high, medium, low or none.`);
  try {
    const options = { ignore, base: process.env.SHIPCHECK_BASE || "" };
    const result = process.env.SHIPCHECK_EXTERNAL === "true" ? await scanWithExternal(folder, options) : scan(folder, options);
    console.log(`${result.verdict}: grade ${result.grade} (${result.points}/100), ${result.findings.length} findings`);
    for (const f of result.findings) console.log(`  ${f.severity.toUpperCase().padEnd(6)} ${f.title}: ${f.where}`);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary(result));
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `grade=${result.grade}\npoints=${result.points}\n`);
    const failed = shouldFail(result, failOn);
    if (failed) console.error(`::error::shipcheck found problems at "${failOn}" severity or worse.`);
    process.exit(failed ? 1 : 0);
  } catch (error) {
    fail(error.message);
  }
}
