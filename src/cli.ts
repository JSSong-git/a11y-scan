#!/usr/bin/env node

import { mkdir, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { Command } from "commander";
import {
  diffAgainstBaseline,
  getExitCodeWithBaseline,
  loadBaselineReport,
  type BaselineDiff,
} from "./baseline.js";
import { discoverUrls, readUrlsFile } from "./crawl.js";
import {
  DEFAULT_FAIL_ON,
  DEFAULT_WCAG_TAGS,
  type ImpactLevel,
  type OutputFormat,
  type ScanReport,
} from "./report.js";
import { serializeReport } from "./output-json.js";
import { renderHtmlReport } from "./output-html.js";
import { renderSarifReport } from "./output-sarif.js";
import { printTerminalSummary } from "./output-terminal.js";
import { runMultiScan } from "./scan.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const packageJson = JSON.parse(
  readFileSync(join(__dirname, "../package.json"), "utf8"),
) as { version: string };

const DEFAULT_MAX_PAGES = 20;

function collectOption(value: string, previous: string[] = []): string[] {
  return previous.concat(value);
}

function parseImpactLevels(value: string): ImpactLevel[] {
  const levels = value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

  const allowed = new Set<ImpactLevel>([
    "minor",
    "moderate",
    "serious",
    "critical",
  ]);

  for (const level of levels) {
    if (!allowed.has(level as ImpactLevel)) {
      throw new Error(
        `Invalid impact level "${level}". Use: minor, moderate, serious, critical`,
      );
    }
  }

  return levels as ImpactLevel[];
}

function parsePositiveInt(value: string, flag: string): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    throw new Error(`Invalid ${flag}. Use a positive integer.`);
  }
  return parsed;
}

interface CliScanOptions {
  tags: string;
  failOn: string;
  exclude: string[];
  disableRules: string[];
  waitForSelector?: string;
  urls?: string;
  crawl?: boolean;
  maxPages: string;
  storageState?: string;
  output?: string;
  outputDir?: string;
  baseline?: string;
  updateBaseline?: boolean;
  format: string;
  quiet?: boolean;
  color: boolean;
}

async function resolveTargetUrls(
  url: string | undefined,
  options: CliScanOptions,
): Promise<string[]> {
  if (options.urls) {
    const fileUrls = await readUrlsFile(options.urls);
    if (fileUrls.length === 0) {
      throw new Error(`No URLs found in ${options.urls}`);
    }
    return fileUrls;
  }

  if (!url) {
    throw new Error("Provide a URL argument or use --urls <file>");
  }

  if (options.crawl) {
    const maxPages = parsePositiveInt(options.maxPages, "--max-pages");
    const browser = await chromium.launch({ headless: true });
    try {
      return await discoverUrls(browser, url, maxPages);
    } finally {
      await browser.close();
    }
  }

  return [url];
}

async function runAndOutput(
  urls: string[],
  options: CliScanOptions,
): Promise<void> {
  const format = options.format as OutputFormat;
  if (!["json", "text", "all", "sarif"].includes(format)) {
    throw new Error("Invalid --format. Use: json, text, all, or sarif");
  }

  const wcagTags = String(options.tags)
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
  const failOn = parseImpactLevels(String(options.failOn));

  const report: ScanReport = await runMultiScan({
    urls,
    wcagTags,
    failOn,
    exclude: options.exclude,
    disableRules: options.disableRules,
    waitForSelector: options.waitForSelector,
    storageState: options.storageState,
    version: packageJson.version,
  });

  let baselineDiff: BaselineDiff | undefined;

  if (options.updateBaseline && options.baseline) {
    await mkdir(dirname(options.baseline), { recursive: true });
    await writeFile(
      options.baseline,
      serializeReport(report),
      "utf8",
    );
    if (!options.quiet) {
      process.stderr.write(`Baseline updated: ${options.baseline}\n`);
    }
  }

  if (options.baseline && !options.updateBaseline) {
    const baselineReport = await loadBaselineReport(options.baseline);
    baselineDiff = diffAgainstBaseline(report, baselineReport, options.baseline);
    report.baseline = {
      path: baselineDiff.baselinePath,
      knownCount: baselineDiff.knownCount,
      newCount: baselineDiff.newFindings.length,
      resolvedCount: baselineDiff.resolvedFindings.length,
      newFindings: baselineDiff.newFindings,
    };
  }

  const exitCode = getExitCodeWithBaseline(report, baselineDiff);
  const json = serializeReport(report);
  const html = renderHtmlReport(report);
  const sarif = renderSarifReport(report);

  let jsonPath = options.output;
  let htmlPath: string | undefined;
  let sarifPath: string | undefined;

  if (options.outputDir) {
    await mkdir(options.outputDir, { recursive: true });
    jsonPath = join(options.outputDir, "report.json");
    htmlPath = join(options.outputDir, "report.html");
    sarifPath = join(options.outputDir, "report.sarif");
    await writeFile(jsonPath, json, "utf8");
    await writeFile(htmlPath, html, "utf8");
    await writeFile(sarifPath, sarif, "utf8");
  } else if (options.output) {
    await mkdir(dirname(options.output), { recursive: true });
    const outputContent = format === "sarif" ? sarif : json;
    await writeFile(options.output, outputContent, "utf8");
    if (format === "sarif") {
      sarifPath = options.output;
    } else {
      jsonPath = options.output;
    }
  }

  const showJson = format === "json" || format === "all";
  const showText = format === "text" || format === "all";
  const showSarif = format === "sarif";

  if (!options.quiet) {
    if (showJson && !jsonPath) {
      process.stdout.write(json);
    }

    if (showSarif && !sarifPath) {
      process.stdout.write(sarif);
    }

    if (showText) {
      printTerminalSummary(report, exitCode, {
        color: options.color,
        outputPath: jsonPath,
        htmlPath,
        sarifPath,
        baselineDiff,
      });
    }
  }

  process.exit(exitCode);
}

async function main(): Promise<void> {
  const program = new Command();

  program
    .name("a11y-scan")
    .description("WCAG accessibility scanner using axe-core and Playwright")
    .argument("[url]", "URL to scan")
    .option(
      "--tags <tags>",
      "WCAG rule tags (comma-separated)",
      DEFAULT_WCAG_TAGS.join(","),
    )
    .option(
      "--fail-on <levels>",
      "Impact levels that fail the scan (comma-separated)",
      DEFAULT_FAIL_ON.join(","),
    )
    .option(
      "--exclude <selector>",
      "Exclude elements from scan (repeatable)",
      collectOption,
      [],
    )
    .option(
      "--disable-rules <rule>",
      "Disable axe rules by id (repeatable)",
      collectOption,
      [],
    )
    .option(
      "--wait-for-selector <selector>",
      "Wait for element before scanning",
    )
    .option("--urls <file>", "File with one URL per line")
    .option("--crawl", "Crawl same-origin links starting from the URL")
    .option(
      "--max-pages <n>",
      "Maximum pages for --crawl",
      String(DEFAULT_MAX_PAGES),
    )
    .option(
      "--storage-state <file>",
      "Playwright storage state JSON for authenticated scans",
    )
    .option("-o, --output <file>", "Write JSON report to file")
    .option(
      "--output-dir <dir>",
      "Write report.json, report.html, and report.sarif to directory",
    )
    .option(
      "--baseline <file>",
      "Compare against baseline JSON; fail only on new blocking issues",
    )
    .option(
      "--update-baseline",
      "Write current scan results to --baseline file",
    )
    .option(
      "--format <format>",
      "Output format: json, text, all, or sarif",
      "all",
    )
    .option("--quiet", "Suppress all output except exit code")
    .option("--no-color", "Disable ANSI colors in terminal output")
    .action(async (url: string | undefined, options: CliScanOptions) => {
      if (options.updateBaseline && !options.baseline) {
        throw new Error("--update-baseline requires --baseline <file>");
      }

      const urls = await resolveTargetUrls(url, options);
      await runAndOutput(urls, options);
    });

  await program.parseAsync(process.argv);
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  if (!process.argv.includes("--quiet")) {
    process.stderr.write(`Error: ${message}\n`);
  }
  process.exit(2);
});
