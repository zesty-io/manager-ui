#!/usr/bin/env node
"use strict";

/**
 * Bundle-size budget check for production builds.
 *
 * Reads the emitted JS/CSS in the build dir (source maps excluded), groups it by
 * logical chunk, gzips each group, and compares it against bundle-budget.json.
 * Also fails if a production build contains istanbul instrumentation
 * (`__coverage__`), which is what shipped unnoticed before #4523.
 *
 * Usage: `npm run check:bundle-size` after `build:prod` / `build:stage`
 * (both already run it). Zero dependencies on purpose.
 *
 * Env (all optional):
 *   BUNDLE_BUILD_DIR   build output to measure (default: build)
 *   BUNDLE_BUDGET      budget file (default: bundle-budget.json)
 *   BUNDLE_BASELINE    a bundle-stats.json from dev, adds a Δ column (advisory)
 *   BUNDLE_REPORT_DIR  where bundle-size.md + bundle-stats.json go (default: .bundle-size)
 *   GITHUB_STEP_SUMMARY  appended to when set (GitHub Actions)
 *
 * Exit 1 when a group is over budget, a budgeted group is missing, or
 * instrumentation is found. The report is always written first.
 */

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const root = path.resolve(__dirname, "../..");
const buildDir = path.resolve(root, process.env.BUNDLE_BUILD_DIR || "build");
const budgetPath = path.resolve(
  root,
  process.env.BUNDLE_BUDGET || "bundle-budget.json"
);
const baselinePath = process.env.BUNDLE_BASELINE
  ? path.resolve(root, process.env.BUNDLE_BASELINE)
  : null;
const reportDir = path.resolve(
  root,
  process.env.BUNDLE_REPORT_DIR || ".bundle-size"
);

// A delta above this (gzip, vs the dev baseline) is flagged but does not fail.
const WARN_DELTA = 0.05;

// Order here is the order of the report table.
const GROUPS = [
  ["main", "Shell + sub-apps (entry)"],
  ["vendors", "node_modules (shared)"],
  ["runtime", "webpack runtime"],
  ["activePreview", "Active Preview entry"],
  ["workers", "Monaco web workers"],
  ["other", "Other JS (lazy chunks, public/ scripts)"],
  ["css", "Stylesheets"],
  ["initialJs", "Initial JS (main + vendors + runtime)"],
  ["totalJs", "All JS"],
];

// `main.3fa9c1d2e4b5a6f70812.js` -> `main`; files without a hash keep their name.
function logicalName(file) {
  return file
    .replace(/\.[0-9a-f]{8,}(?=\.(js|css)$)/, "")
    .replace(/\.(js|css)$/, "");
}

function groupOf(file) {
  if (file.endsWith(".css")) return "css";
  const name = logicalName(file);
  if (["main", "vendors", "runtime", "activePreview"].includes(name))
    return name;
  if (/\.worker$/.test(name)) return "workers";
  return "other";
}

function fmt(bytes) {
  if (bytes === undefined || bytes === null) return "–";
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function fmtDelta(current, base) {
  if (base === undefined || base === null) return "–";
  const diff = current - base;
  if (diff === 0) return "0";
  const pct = base
    ? ` (${diff > 0 ? "+" : ""}${((diff / base) * 100).toFixed(1)}%)`
    : "";
  return `${diff > 0 ? "+" : "-"}${fmt(Math.abs(diff))}${pct}`;
}

function readJson(file, label) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    console.error(
      `bundle-size: could not read ${label} at ${file}: ${err.message}`
    );
    return null;
  }
}

function main() {
  if (!fs.existsSync(buildDir)) {
    console.error(
      `bundle-size: ${buildDir} does not exist. Run \`npm run build:prod\` first.`
    );
    process.exit(1);
  }

  const budgetFile = readJson(budgetPath, "budget");
  if (!budgetFile) process.exit(1);
  const budget = budgetFile.gzip || {};
  const baseline = baselinePath ? readJson(baselinePath, "baseline") : null;

  const stats = {};
  for (const [key] of GROUPS) stats[key] = { raw: 0, gzip: 0, files: [] };

  const instrumented = [];
  const files = fs
    .readdirSync(buildDir)
    .filter((f) => /\.(js|css)$/.test(f))
    .sort();

  for (const file of files) {
    const buf = fs.readFileSync(path.join(buildDir, file));
    const gz = zlib.gzipSync(buf, { level: 9 }).length;
    const group = groupOf(file);
    stats[group].raw += buf.length;
    stats[group].gzip += gz;
    stats[group].files.push(file);

    if (file.endsWith(".js")) {
      stats.totalJs.raw += buf.length;
      stats.totalJs.gzip += gz;
      if (["main", "vendors", "runtime"].includes(group)) {
        stats.initialJs.raw += buf.length;
        stats.initialJs.gzip += gz;
      }
      if (buf.includes("__coverage__")) instrumented.push(file);
    }
  }

  const failures = [];
  const warnings = [];
  const rows = GROUPS.map(([key, label]) => {
    const { raw, gzip, files: groupFiles } = stats[key];
    const limit = budget[key];
    const base = baseline?.[key]?.gzip;
    let status = "✅";

    if (limit !== undefined && gzip > limit) {
      status = "❌ over budget";
      failures.push(
        `${key}: ${fmt(gzip)} gzip is over its ${fmt(limit)} budget`
      );
    } else if (
      limit !== undefined &&
      groupFiles.length === 0 &&
      !key.endsWith("Js")
    ) {
      status = "❌ missing";
      failures.push(`${key}: no files found; the build output changed shape`);
    } else if (base && (gzip - base) / base > WARN_DELTA) {
      status = "⚠️ grew";
      warnings.push(`${key} grew ${fmtDelta(gzip, base)} vs dev`);
    }

    return `| ${label} | ${fmt(raw)} | **${fmt(gzip)}** | ${fmt(
      limit
    )} | ${fmtDelta(gzip, base)} | ${status} |`;
  });

  if (instrumented.length) {
    failures.push(
      `istanbul instrumentation (\`__coverage__\`) found in a production build: ${instrumented.join(
        ", "
      )}. Check \`isCoverage\` in src/shell/webpack.config.js.`
    );
  }

  const ok = failures.length === 0;
  const report = [
    "<!-- bundle-size -->",
    `## Bundle size ${ok ? "✅" : "❌"}`,
    "",
    "Production build (`build:prod`); gzip -9; source maps excluded. Budgets live in `bundle-budget.json`.",
    "",
    "| Group | Raw | Gzip | Budget (gzip) | Δ vs dev | Status |",
    "| --- | ---: | ---: | ---: | ---: | --- |",
    ...rows,
    "",
    ...(failures.length
      ? ["### Failures", ...failures.map((f) => `- ${f}`), ""]
      : []),
    ...(warnings.length
      ? [
          `### Growth over ${WARN_DELTA * 100}% (advisory)`,
          ...warnings.map((w) => `- ${w}`),
          "",
        ]
      : []),
    baseline ? "" : "_No dev baseline available; Δ column is empty._\n",
    "To raise a budget, edit `bundle-budget.json` in this PR and say why in the description.",
  ].join("\n");

  fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(path.join(reportDir, "bundle-size.md"), report + "\n");
  const out = {};
  for (const [key] of GROUPS)
    out[key] = { raw: stats[key].raw, gzip: stats[key].gzip };
  fs.writeFileSync(
    path.join(reportDir, "bundle-stats.json"),
    JSON.stringify(out, null, 2) + "\n"
  );
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + "\n");
  }

  console.log(report);
  if (!ok) {
    const prefix = process.env.GITHUB_ACTIONS ? "::error::" : "";
    for (const f of failures) console.error(`${prefix}bundle-size: ${f}`);
    process.exit(1);
  }
}

main();
