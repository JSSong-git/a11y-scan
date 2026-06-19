import type {
  ImpactLevel,
  NormalizedViolation,
  ScanReport,
} from "./report.js";
import { formatTarget } from "./report.js";

type SarifLevel = "error" | "warning" | "note" | "none";

interface SarifRule {
  id: string;
  name: string;
  shortDescription: { text: string };
  fullDescription?: { text: string };
  helpUri: string;
  properties?: {
    tags?: string[];
    "security-severity"?: string;
  };
}

interface SarifResult {
  ruleId: string;
  level: SarifLevel;
  message: { text: string };
  helpUri?: string;
  locations: Array<{
    physicalLocation: {
      artifactLocation: { uri: string };
    };
    logicalLocations?: Array<{
      name: string;
      kind: string;
    }>;
  }>;
}

function impactToLevel(impact: ImpactLevel | null): SarifLevel {
  if (impact === "critical" || impact === "serious") {
    return "error";
  }
  if (impact === "moderate") {
    return "warning";
  }
  if (impact === "minor") {
    return "note";
  }
  return "warning";
}

function impactToSecuritySeverity(impact: ImpactLevel | null): string {
  if (impact === "critical") {
    return "9.0";
  }
  if (impact === "serious") {
    return "7.0";
  }
  if (impact === "moderate") {
    return "5.0";
  }
  if (impact === "minor") {
    return "3.0";
  }
  return "5.0";
}

function buildRule(violation: NormalizedViolation): SarifRule {
  return {
    id: violation.id,
    name: violation.id,
    shortDescription: { text: violation.help },
    fullDescription: { text: violation.description },
    helpUri: violation.helpUrl,
    properties: {
      tags: violation.wcagTags,
      "security-severity": impactToSecuritySeverity(violation.impact),
    },
  };
}

function buildResults(
  pageUrl: string,
  violation: NormalizedViolation,
  kind: "violation" | "incomplete",
): SarifResult[] {
  const level =
    kind === "incomplete" ? "warning" : impactToLevel(violation.impact);
  const prefix = kind === "incomplete" ? "[incomplete] " : "";

  if (violation.nodes.length === 0) {
    return [
      {
        ruleId: violation.id,
        level,
        message: { text: `${prefix}${violation.help}` },
        helpUri: violation.helpUrl,
        locations: [
          {
            physicalLocation: {
              artifactLocation: { uri: pageUrl },
            },
          },
        ],
      },
    ];
  }

  return violation.nodes.map((node) => {
    const selector = formatTarget(node.target);
    const summary = node.failureSummary ? ` ${node.failureSummary}` : "";

    return {
      ruleId: violation.id,
      level,
      message: {
        text: `${prefix}${violation.help} (selector: ${selector})${summary}`,
      },
      helpUri: violation.helpUrl,
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri: pageUrl },
          },
          logicalLocations: [
            {
              name: selector,
              kind: "module",
            },
          ],
        },
      ],
    };
  });
}

export function renderSarifReport(report: ScanReport): string {
  const rules = new Map<string, SarifRule>();
  const results: SarifResult[] = [];

  for (const page of report.pages) {
    if (page.status === "error") {
      results.push({
        ruleId: "a11y-scan/page-error",
        level: "error",
        message: {
          text: page.error ?? "Failed to scan page",
        },
        locations: [
          {
            physicalLocation: {
              artifactLocation: { uri: page.url },
            },
          },
        ],
      });
      rules.set("a11y-scan/page-error", {
        id: "a11y-scan/page-error",
        name: "page-error",
        shortDescription: { text: "Page failed to load or scan" },
        helpUri: "https://github.com/dequelabs/axe-core",
      });
      continue;
    }

    for (const violation of page.violations) {
      rules.set(violation.id, buildRule(violation));
      results.push(...buildResults(page.url, violation, "violation"));
    }

    for (const incomplete of page.incomplete) {
      rules.set(incomplete.id, buildRule(incomplete));
      results.push(...buildResults(page.url, incomplete, "incomplete"));
    }
  }

  const sarif = {
    version: "2.1.0",
    $schema:
      "https://json.schemastore.org/sarif-2.1.0.json",
    runs: [
      {
        tool: {
          driver: {
            name: "a11y-scan",
            version: report.meta.version,
            informationUri: "https://www.deque.com/axe/",
            rules: [...rules.values()],
          },
        },
        results,
      },
    ],
  };

  return `${JSON.stringify(sarif, null, 2)}\n`;
}

export function countSarifResults(report: ScanReport): number {
  let count = 0;
  for (const page of report.pages) {
    if (page.status === "error") {
      count += 1;
      continue;
    }
    for (const violation of page.violations) {
      count += Math.max(violation.nodes.length, 1);
    }
    for (const incomplete of page.incomplete) {
      count += Math.max(incomplete.nodes.length, 1);
    }
  }
  return count;
}
