import type { Result } from "axe-core";

export type ImpactLevel = "minor" | "moderate" | "serious" | "critical";
export type OutputFormat = "json" | "text" | "all" | "sarif";

export const DEFAULT_WCAG_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21aa",
  "wcag22aa",
] as const;

export const DEFAULT_FAIL_ON: ImpactLevel[] = ["serious", "critical"];

export interface ImpactCounts {
  critical: number;
  serious: number;
  moderate: number;
  minor: number;
}

export type AxeTarget = string | string[];

export interface NormalizedNode {
  target: AxeTarget | AxeTarget[];
  html: string;
  failureSummary?: string;
}

export interface NormalizedViolation {
  id: string;
  impact: ImpactLevel | null;
  description: string;
  help: string;
  helpUrl: string;
  wcagTags: string[];
  isBlocking: boolean;
  nodes: NormalizedNode[];
}

export interface PageResult {
  url: string;
  status: "ok" | "error";
  error?: string;
  durationMs: number;
  violations: NormalizedViolation[];
  incomplete: NormalizedViolation[];
}

export interface ScanReport {
  meta: {
    tool: "a11y-scan";
    version: string;
    scannedAt: string;
    wcagTags: string[];
    failOn: ImpactLevel[];
    durationMs: number;
    axeVersion?: string;
  };
  summary: {
    pagesScanned: number;
    pagesFailed: number;
    violations: ImpactCounts;
    blockingViolations: ImpactCounts;
    incomplete: number;
    blocking: number;
    status: "pass" | "fail" | "error";
  };
  pages: PageResult[];
  baseline?: BaselineDiffSummary;
}

export interface BaselineDiffSummary {
  path: string;
  knownCount: number;
  newCount: number;
  resolvedCount: number;
  newFindings: Array<{
    url: string;
    ruleId: string;
    selector: string;
    impact: ImpactLevel | null;
  }>;
}

export interface ScanOptions {
  wcagTags: string[];
  failOn: ImpactLevel[];
  version: string;
  axeVersion?: string;
}

function emptyImpactCounts(): ImpactCounts {
  return { critical: 0, serious: 0, moderate: 0, minor: 0 };
}

function isImpactLevel(value: string | null | undefined): value is ImpactLevel {
  return (
    value === "minor" ||
    value === "moderate" ||
    value === "serious" ||
    value === "critical"
  );
}

function normalizeViolation(
  result: Result,
  failOn: ImpactLevel[],
): NormalizedViolation {
  const impact = isImpactLevel(result.impact) ? result.impact : null;
  const isBlocking = impact !== null && failOn.includes(impact);

  return {
    id: result.id,
    impact,
    description: result.description,
    help: result.help,
    helpUrl: result.helpUrl,
    wcagTags: result.tags.filter((tag) => tag.startsWith("wcag")),
    isBlocking,
    nodes: result.nodes.map((node) => ({
      target: node.target as AxeTarget | AxeTarget[],
      html: node.html,
      failureSummary: node.failureSummary,
    })),
  };
}

function addViolationToCounts(
  counts: ImpactCounts,
  violation: NormalizedViolation,
): void {
  if (violation.impact) {
    counts[violation.impact] += 1;
  }
}

export function buildScanReport(
  pages: PageResult[],
  options: ScanOptions,
  startedAt: number,
): ScanReport {
  const violations = emptyImpactCounts();
  const blockingViolations = emptyImpactCounts();
  let incomplete = 0;
  let blocking = 0;
  let pagesFailed = 0;

  for (const page of pages) {
    if (page.status === "error") {
      pagesFailed += 1;
      continue;
    }

    for (const violation of page.violations) {
      addViolationToCounts(violations, violation);
      if (violation.isBlocking) {
        addViolationToCounts(blockingViolations, violation);
        blocking += 1;
      }
    }

    incomplete += page.incomplete.length;
  }

  let status: ScanReport["summary"]["status"];
  if (pagesFailed > 0) {
    status = "error";
  } else if (blocking > 0) {
    status = "fail";
  } else {
    status = "pass";
  }

  return {
    meta: {
      tool: "a11y-scan",
      version: options.version,
      scannedAt: new Date(startedAt).toISOString(),
      wcagTags: options.wcagTags,
      failOn: options.failOn,
      durationMs: Date.now() - startedAt,
      axeVersion: options.axeVersion,
    },
    summary: {
      pagesScanned: pages.length,
      pagesFailed,
      violations,
      blockingViolations,
      incomplete,
      blocking,
      status,
    },
    pages,
  };
}

export function normalizeAxeResults(
  url: string,
  durationMs: number,
  violations: Result[],
  incomplete: Result[],
  failOn: ImpactLevel[],
): PageResult {
  return {
    url,
    status: "ok",
    durationMs,
    violations: violations.map((result) => normalizeViolation(result, failOn)),
    incomplete: incomplete.map((result) => normalizeViolation(result, failOn)),
  };
}

export function createErrorPage(
  url: string,
  error: string,
  durationMs: number,
): PageResult {
  return {
    url,
    status: "error",
    error,
    durationMs,
    violations: [],
    incomplete: [],
  };
}

export function countTotalViolations(counts: ImpactCounts): number {
  return counts.critical + counts.serious + counts.moderate + counts.minor;
}

export function getExitCode(report: ScanReport): number {
  if (report.summary.status === "error") {
    return 2;
  }
  if (report.summary.status === "fail") {
    return 1;
  }
  return 0;
}

export function formatTarget(target: AxeTarget | AxeTarget[]): string {
  if (typeof target === "string") {
    return target;
  }
  if (Array.isArray(target) && target.length > 0) {
    const first = target[0];
    if (typeof first === "string") {
      return first;
    }
    if (Array.isArray(first)) {
      return first.join(" > ");
    }
  }
  return String(target);
}
