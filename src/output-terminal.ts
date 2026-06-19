import type { BaselineDiff } from "./baseline.js";
import type { ScanReport } from "./report.js";
import { formatTarget } from "./report.js";

interface TerminalOptions {
  color: boolean;
  outputPath?: string;
  htmlPath?: string;
  sarifPath?: string;
  baselineDiff?: BaselineDiff;
}

const IMPACT_ORDER = ["critical", "serious", "moderate", "minor"] as const;

function colorize(text: string, color: string, enabled: boolean): string {
  if (!enabled) {
    return text;
  }
  const codes: Record<string, string> = {
    red: "\x1b[31m",
    yellow: "\x1b[33m",
    green: "\x1b[32m",
    dim: "\x1b[2m",
    reset: "\x1b[0m",
  };
  return `${codes[color] ?? ""}${text}${codes.reset}`;
}

function formatDuration(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatWcagLabel(tags: string[]): string {
  if (tags.includes("wcag22aa")) {
    return "WCAG 2.2 AA";
  }
  if (tags.includes("wcag21aa")) {
    return "WCAG 2.1 AA";
  }
  return tags.join(", ");
}

function getTopIncomplete(report: ScanReport, limit: number) {
  const items = report.pages.flatMap((page) =>
    page.incomplete.map((item) => ({ pageUrl: page.url, item })),
  );

  return items.slice(0, limit);
}

function getTopViolations(report: ScanReport, limit: number) {
  const violations = report.pages.flatMap((page) =>
    page.violations.map((violation) => ({ pageUrl: page.url, violation })),
  );

  return violations
    .sort((a, b) => {
      const aIndex = IMPACT_ORDER.indexOf(
        a.violation.impact ?? "minor",
      );
      const bIndex = IMPACT_ORDER.indexOf(
        b.violation.impact ?? "minor",
      );
      return aIndex - bIndex;
    })
    .slice(0, limit);
}

export function printTerminalSummary(
  report: ScanReport,
  exitCode: number,
  options: TerminalOptions,
): void {
  const { color } = options;
  const pageCount = report.pages.length;
  const targetLabel =
    pageCount === 1
      ? (report.pages[0]?.url ?? "(no url)")
      : `${pageCount} pages`;

  const statusText =
    options.baselineDiff
      ? options.baselineDiff.newFindings.length === 0
        ? colorize("PASS (baseline)", "green", color)
        : colorize("FAIL (new issues)", "red", color)
      : report.summary.status === "pass"
        ? colorize("PASS", "green", color)
        : report.summary.status === "fail"
          ? colorize("FAIL", "red", color)
          : colorize("ERROR", "red", color);

  const lines: string[] = [
    `a11y-scan v${report.meta.version} | ${formatWcagLabel(report.meta.wcagTags)} | ${targetLabel}`,
    "",
    `  Status:  ${statusText} (exit ${exitCode})`,
    `  Duration: ${formatDuration(report.meta.durationMs)}`,
    "",
    "  Violations (blocking / total):",
    `    critical:  ${report.summary.blockingViolations.critical} / ${report.summary.violations.critical}`,
    `    serious:   ${report.summary.blockingViolations.serious} / ${report.summary.violations.serious}`,
    `    moderate:  ${report.summary.blockingViolations.moderate} / ${report.summary.violations.moderate}`,
    `    minor:     ${report.summary.blockingViolations.minor} / ${report.summary.violations.minor}`,
  ];

  if (report.summary.incomplete > 0) {
    lines.push(
      `  Incomplete:  ${report.summary.incomplete} (manual review needed)`,
    );
  }

  if (options.baselineDiff) {
    lines.push(
      "",
      "  Baseline diff:",
      `    known:    ${options.baselineDiff.knownCount}`,
      `    new:      ${options.baselineDiff.newFindings.length}`,
      `    resolved: ${options.baselineDiff.resolvedFindings.length}`,
    );

    if (options.baselineDiff.newFindings.length > 0) {
      lines.push("", "  New blocking issues:");
      for (const finding of options.baselineDiff.newFindings.slice(0, 5)) {
        lines.push(
          `    [${finding.impact ?? "unknown"}] ${finding.ruleId}`,
          `      → ${finding.selector}`,
        );
      }
    }
  }

  const topIncomplete = getTopIncomplete(report, 5);
  if (topIncomplete.length > 0) {
    lines.push("", "  Needs manual review:");
    for (const { item } of topIncomplete) {
      const firstTarget = item.nodes[0]
        ? formatTarget(item.nodes[0].target)
        : "(no target)";
      lines.push(
        `    [incomplete] ${item.id} — ${item.nodes.length} element(s)`,
        `      → ${firstTarget}`,
        `      → ${item.helpUrl}`,
      );
    }
  }

  const topViolations = getTopViolations(report, 5);
  if (topViolations.length > 0) {
    lines.push("", "  Top issues:");
    for (const { violation } of topViolations) {
      const impact = violation.impact ?? "unknown";
      const impactLabel =
        impact === "critical" || impact === "serious"
          ? colorize(`[${impact}]`, impact === "critical" ? "red" : "yellow", color)
          : `[${impact}]`;
      const firstTarget = violation.nodes[0]
        ? formatTarget(violation.nodes[0].target)
        : "(no target)";

      lines.push(
        `    ${impactLabel} ${violation.id} — ${violation.nodes.length} element(s)`,
        `      → ${firstTarget}`,
        `      → ${violation.helpUrl}`,
      );
    }
  }

  if (options.outputPath) {
    lines.push("", `  Report: ${options.outputPath}`);
  }

  if (options.htmlPath) {
    lines.push(`  HTML:   ${options.htmlPath}`);
  }

  if (options.sarifPath) {
    lines.push(`  SARIF:  ${options.sarifPath}`);
  }

  process.stderr.write(`${lines.join("\n")}\n`);
}
