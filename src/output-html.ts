import type {
  NormalizedViolation,
  PageResult,
  ScanReport,
} from "./report.js";
import { countTotalViolations, formatTarget } from "./report.js";

const IMPACT_ORDER = ["critical", "serious", "moderate", "minor"] as const;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function impactRank(impact: NormalizedViolation["impact"]): number {
  if (!impact) {
    return IMPACT_ORDER.length;
  }
  const index = IMPACT_ORDER.indexOf(impact);
  return index === -1 ? IMPACT_ORDER.length : index;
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

function formatDuration(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

function statusClass(status: ScanReport["summary"]["status"]): string {
  if (status === "pass") {
    return "badge pass";
  }
  if (status === "fail") {
    return "badge fail";
  }
  return "badge error";
}

function renderSummaryTable(report: ScanReport): string {
  const rows = report.pages.flatMap((page) =>
    page.violations.map((violation) => ({ page, violation })),
  );

  rows.sort(
    (a, b) =>
      impactRank(a.violation.impact) - impactRank(b.violation.impact),
  );

  if (rows.length === 0) {
    return "<p class='muted'>No violations found.</p>";
  }

  const body = rows
    .map(({ page, violation }) => {
      const wcag = violation.wcagTags.join(", ") || "—";
      return `<tr>
        <td><span class="impact impact-${violation.impact ?? "unknown"}">${escapeHtml(violation.impact ?? "unknown")}</span></td>
        <td><code>${escapeHtml(violation.id)}</code></td>
        <td>${escapeHtml(violation.description)}</td>
        <td>${violation.nodes.length}</td>
        <td>${escapeHtml(wcag)}</td>
        <td><a href="${escapeHtml(violation.helpUrl)}" target="_blank" rel="noopener noreferrer">Guide</a></td>
        <td class="url-cell">${escapeHtml(page.url)}</td>
      </tr>`;
    })
    .join("\n");

  return `<table>
    <thead>
      <tr>
        <th>Impact</th>
        <th>Rule</th>
        <th>Description</th>
        <th>Elements</th>
        <th>WCAG</th>
        <th>Help</th>
        <th>Page</th>
      </tr>
    </thead>
    <tbody>
      ${body}
    </tbody>
  </table>`;
}

function renderViolationDetails(violation: NormalizedViolation): string {
  const blockingBadge = violation.isBlocking
    ? '<span class="badge fail">CI FAIL</span>'
    : "";

  const nodes = violation.nodes
    .map((node) => {
      const summary = node.failureSummary
        ? `<p class="failure-summary">${escapeHtml(node.failureSummary)}</p>`
        : "";

      return `<li>
        <p><strong>Selector:</strong> <code>${escapeHtml(formatTarget(node.target))}</code></p>
        <p><strong>HTML:</strong></p>
        <pre><code>${escapeHtml(node.html)}</code></pre>
        ${summary}
      </li>`;
    })
    .join("\n");

  return `<details class="violation">
    <summary>
      <span class="impact impact-${violation.impact ?? "unknown"}">${escapeHtml(violation.impact ?? "unknown")}</span>
      <code>${escapeHtml(violation.id)}</code>
      ${blockingBadge}
      <span class="muted">${escapeHtml(violation.help)}</span>
    </summary>
    <p>${escapeHtml(violation.description)}</p>
    <p><a href="${escapeHtml(violation.helpUrl)}" target="_blank" rel="noopener noreferrer">Deque University guide</a></p>
    <ul class="nodes">${nodes}</ul>
  </details>`;
}

function renderPageSection(page: PageResult): string {
  if (page.status === "error") {
    return `<section class="page-section">
      <h2>${escapeHtml(page.url)}</h2>
      <p class="error">Scan error: ${escapeHtml(page.error ?? "Unknown error")}</p>
    </section>`;
  }

  const violations = page.violations
    .map((violation) => renderViolationDetails(violation))
    .join("\n");

  const incomplete =
    page.incomplete.length > 0
      ? `<section class="incomplete-block">
          <h3>Incomplete on this page</h3>
          ${page.incomplete.map((item) => renderViolationDetails(item)).join("\n")}
        </section>`
      : "";

  return `<section class="page-section">
    <h2>${escapeHtml(page.url)}</h2>
    <p class="muted">Duration: ${formatDuration(page.durationMs)} | Violations: ${page.violations.length} | Incomplete: ${page.incomplete.length}</p>
    ${violations || "<p class='muted'>No violations on this page.</p>"}
    ${incomplete}
  </section>`;
}

function renderIncompleteSection(report: ScanReport): string {
  const items = report.pages.flatMap((page) =>
    page.incomplete.map((item) => ({ page, item })),
  );

  if (items.length === 0) {
    return "";
  }

  const list = items
    .map(
      ({ page, item }) => `<li>
        <strong>${escapeHtml(item.id)}</strong> on ${escapeHtml(page.url)}
        — ${item.nodes.length} element(s)
        (<a href="${escapeHtml(item.helpUrl)}" target="_blank" rel="noopener noreferrer">guide</a>)
      </li>`,
    )
    .join("\n");

  return `<section class="incomplete-section">
    <h2>Needs manual review</h2>
    <p>These checks could not be fully evaluated automatically. Manual review is required.</p>
    <ul>${list}</ul>
  </section>`;
}

export function renderHtmlReport(report: ScanReport): string {
  const { meta, summary } = report;
  const targetLabel =
    report.pages.length === 1
      ? report.pages[0]?.url ?? ""
      : `${report.pages.length} pages scanned`;

  const urlsList =
    report.pages.length > 1
      ? `<ul class="url-list">${report.pages
          .map((page) => `<li>${escapeHtml(page.url)}</li>`)
          .join("")}</ul>`
      : "";

  const totalViolations = countTotalViolations(summary.violations);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>a11y-scan report — ${escapeHtml(summary.status.toUpperCase())}</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #ffffff;
      --text: #1a1a1a;
      --muted: #666;
      --border: #ddd;
      --pass: #0f7b3a;
      --fail: #b42318;
      --error: #8a2c0a;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #111;
        --text: #f2f2f2;
        --muted: #aaa;
        --border: #333;
      }
    }
    body {
      font-family: system-ui, -apple-system, Segoe UI, sans-serif;
      margin: 0;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    main { max-width: 1100px; margin: 0 auto; padding: 2rem 1.5rem 3rem; }
    h1, h2, h3 { line-height: 1.25; }
    .muted { color: var(--muted); }
    .badge {
      display: inline-block;
      padding: 0.15rem 0.55rem;
      border-radius: 999px;
      font-size: 0.8rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }
    .badge.pass { background: #e8f7ee; color: var(--pass); }
    .badge.fail { background: #fdecec; color: var(--fail); }
    .badge.error { background: #fff1e8; color: var(--error); }
    .summary-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
      gap: 0.75rem;
      margin: 1.25rem 0 2rem;
    }
    .card {
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 0.9rem 1rem;
    }
    .card strong { display: block; font-size: 1.4rem; }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 1rem 0 2rem;
      font-size: 0.95rem;
    }
    th, td {
      border: 1px solid var(--border);
      padding: 0.55rem 0.65rem;
      text-align: left;
      vertical-align: top;
    }
    th { background: rgba(127,127,127,0.08); }
    .url-cell { word-break: break-all; max-width: 240px; }
    .impact { font-weight: 700; text-transform: uppercase; font-size: 0.8rem; }
    .impact-critical, .impact-serious { color: var(--fail); }
    .impact-moderate { color: #9a6700; }
    .impact-minor { color: var(--muted); }
    .page-section, .incomplete-section {
      border-top: 1px solid var(--border);
      padding-top: 1.5rem;
      margin-top: 1.5rem;
    }
    details.violation {
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 0.75rem 1rem;
      margin: 0.75rem 0;
    }
    details.violation summary {
      cursor: pointer;
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: center;
    }
    pre {
      overflow-x: auto;
      background: rgba(127,127,127,0.08);
      padding: 0.75rem;
      border-radius: 6px;
    }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .url-list { padding-left: 1.25rem; word-break: break-all; }
    footer {
      border-top: 1px solid var(--border);
      margin-top: 2rem;
      padding-top: 1rem;
      color: var(--muted);
      font-size: 0.9rem;
    }
    .error { color: var(--fail); }
  </style>
</head>
<body>
  <main>
    <header>
      <h1>Accessibility Scan Report</h1>
      <p>
        <span class="${statusClass(summary.status)}">${escapeHtml(summary.status)}</span>
        <span class="muted">scanned ${escapeHtml(meta.scannedAt)}</span>
      </p>
      <p><strong>Target:</strong> ${escapeHtml(targetLabel)}</p>
      ${urlsList}
      <p><strong>Standard:</strong> ${escapeHtml(formatWcagLabel(meta.wcagTags))}</p>
      <p class="muted">Fail on: ${escapeHtml(meta.failOn.join(", "))}</p>
    </header>

    <section class="summary-grid">
      <div class="card"><span class="muted">Duration</span><strong>${formatDuration(meta.durationMs)}</strong></div>
      <div class="card"><span class="muted">Pages</span><strong>${summary.pagesScanned}</strong></div>
      <div class="card"><span class="muted">Violations</span><strong>${totalViolations}</strong></div>
      <div class="card"><span class="muted">Blocking</span><strong>${summary.blocking}</strong></div>
      <div class="card"><span class="muted">Incomplete</span><strong>${summary.incomplete}</strong></div>
      <div class="card"><span class="muted">Critical</span><strong>${summary.violations.critical}</strong></div>
      <div class="card"><span class="muted">Serious</span><strong>${summary.violations.serious}</strong></div>
    </section>

    <section>
      <h2>Summary</h2>
      ${renderSummaryTable(report)}
    </section>

    <section>
      <h2>Page details</h2>
      ${report.pages.map((page) => renderPageSection(page)).join("\n")}
    </section>

    ${renderIncompleteSection(report)}

    <footer>
      <p>Generated by a11y-scan v${escapeHtml(meta.version)}${
        meta.axeVersion
          ? ` · axe-core v${escapeHtml(meta.axeVersion)}`
          : ""
      }</p>
      <p>Automated checks do not replace a full WCAG audit. Manual testing with keyboard navigation and screen readers is still required.</p>
    </footer>
  </main>
</body>
</html>`;
}
