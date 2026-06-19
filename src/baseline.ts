import { readFile } from "node:fs/promises";
import type { ImpactLevel, ScanReport } from "./report.js";
import { formatTarget } from "./report.js";

export interface BaselineFinding {
  url: string;
  ruleId: string;
  selector: string;
  impact: ImpactLevel | null;
}

export interface BaselineDiff {
  baselinePath: string;
  knownCount: number;
  newFindings: BaselineFinding[];
  resolvedFindings: BaselineFinding[];
}

function normalizeUrlForBaseline(url: string): string {
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname.split("/").filter(Boolean);
    return segments.at(-1) ?? parsed.pathname;
  } catch {
    return url;
  }
}

function findingKey(finding: BaselineFinding): string {
  return `${normalizeUrlForBaseline(finding.url)}|${finding.ruleId}|${finding.selector}`;
}

export function extractBlockingFindings(report: ScanReport): BaselineFinding[] {
  const findings: BaselineFinding[] = [];

  for (const page of report.pages) {
    if (page.status === "error") {
      continue;
    }

    for (const violation of page.violations) {
      if (!violation.isBlocking) {
        continue;
      }

      if (violation.nodes.length === 0) {
        findings.push({
          url: page.url,
          ruleId: violation.id,
          selector: "(page)",
          impact: violation.impact,
        });
        continue;
      }

      for (const node of violation.nodes) {
        findings.push({
          url: page.url,
          ruleId: violation.id,
          selector: formatTarget(node.target),
          impact: violation.impact,
        });
      }
    }
  }

  return findings;
}

export async function loadBaselineReport(path: string): Promise<ScanReport> {
  const content = await readFile(path, "utf8");
  const report = JSON.parse(content) as ScanReport;

  if (report.meta?.tool !== "a11y-scan" || !Array.isArray(report.pages)) {
    throw new Error(`Invalid baseline file: ${path}`);
  }

  return report;
}

export function diffAgainstBaseline(
  current: ScanReport,
  baseline: ScanReport,
  baselinePath: string,
): BaselineDiff {
  const currentFindings = extractBlockingFindings(current);
  const baselineFindings = extractBlockingFindings(baseline);

  const baselineKeys = new Set(baselineFindings.map(findingKey));
  const currentKeys = new Set(currentFindings.map(findingKey));

  return {
    baselinePath,
    knownCount: baselineFindings.length,
    newFindings: currentFindings.filter(
      (finding) => !baselineKeys.has(findingKey(finding)),
    ),
    resolvedFindings: baselineFindings.filter(
      (finding) => !currentKeys.has(findingKey(finding)),
    ),
  };
}

export function getExitCodeWithBaseline(
  report: ScanReport,
  diff: BaselineDiff | undefined,
): number {
  if (report.summary.status === "error") {
    return 2;
  }

  if (diff) {
    return diff.newFindings.length > 0 ? 1 : 0;
  }

  return report.summary.status === "fail" ? 1 : 0;
}
