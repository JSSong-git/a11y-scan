import { chromium, type Page } from "playwright";
import { AxeBuilder } from "@axe-core/playwright";
import {
  buildScanReport,
  createErrorPage,
  normalizeAxeResults,
  type ImpactLevel,
  type PageResult,
  type ScanOptions,
  type ScanReport,
} from "./report.js";

export interface ScanPageOptions {
  wcagTags: string[];
  failOn: ImpactLevel[];
  exclude: string[];
  disableRules: string[];
  waitForSelector?: string;
}

export interface RunMultiScanOptions extends ScanPageOptions {
  urls: string[];
  storageState?: string;
  version: string;
}

async function scanPage(
  page: Page,
  url: string,
  options: ScanPageOptions,
): Promise<{ pageResult: PageResult; axeVersion?: string }> {
  const pageStartedAt = Date.now();

  try {
    await page.goto(url, { waitUntil: "networkidle", timeout: 30_000 });

    if (options.waitForSelector) {
      await page.waitForSelector(options.waitForSelector, { timeout: 30_000 });
    }

    let builder = new AxeBuilder({ page }).withTags(options.wcagTags);

    for (const selector of options.exclude) {
      builder = builder.exclude(selector);
    }

    if (options.disableRules.length > 0) {
      builder = builder.disableRules(options.disableRules);
    }

    const results = await builder.analyze();

    return {
      pageResult: normalizeAxeResults(
        url,
        Date.now() - pageStartedAt,
        results.violations,
        results.incomplete,
        options.failOn,
      ),
      axeVersion: results.testEngine.version,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      pageResult: createErrorPage(url, message, Date.now() - pageStartedAt),
    };
  }
}

export async function runMultiScan(
  options: RunMultiScanOptions,
): Promise<ScanReport> {
  const startedAt = Date.now();
  const scanOptions: ScanOptions = {
    wcagTags: options.wcagTags,
    failOn: options.failOn,
    version: options.version,
  };

  const pageOptions: ScanPageOptions = {
    wcagTags: options.wcagTags,
    failOn: options.failOn,
    exclude: options.exclude,
    disableRules: options.disableRules,
    waitForSelector: options.waitForSelector,
  };

  const browser = await chromium.launch({ headless: true });
  const pageResults: PageResult[] = [];
  let axeVersion: string | undefined;

  try {
    const context = await browser.newContext(
      options.storageState ? { storageState: options.storageState } : undefined,
    );

    for (const url of options.urls) {
      const page = await context.newPage();
      try {
        const outcome = await scanPage(page, url, pageOptions);
        pageResults.push(outcome.pageResult);
        axeVersion ??= outcome.axeVersion;
      } finally {
        await page.close();
      }
    }

    await context.close();
  } finally {
    await browser.close();
  }

  return buildScanReport(pageResults, { ...scanOptions, axeVersion }, startedAt);
}

export async function runScan(
  options: RunMultiScanOptions & { url: string },
): Promise<ScanReport> {
  return runMultiScan({
    ...options,
    urls: [options.url],
  });
}
