# a11y-scan

WCAG accessibility scanner CLI powered by [axe-core](https://github.com/dequelabs/axe-core) and [Playwright](https://playwright.dev/).

## Install

```bash
npm install -g a11y-scan
npx playwright install chromium
```

Or run without installing:

```bash
npx a11y-scan https://example.com
```

## Usage

```bash
# Single URL
a11y-scan https://example.com

# Reports (JSON + HTML + SARIF)
a11y-scan https://example.com --output-dir ./reports --format text

# Baseline regression gate (fail only on new blocking issues)
a11y-scan https://example.com --baseline baselines/prod.json

# Update baseline snapshot
a11y-scan https://example.com --baseline baselines/prod.json --update-baseline

# Multi-page
a11y-scan --urls pages.txt
a11y-scan https://example.com --crawl --max-pages 20

# Authenticated pages
a11y-scan https://app.example.com/app --storage-state .auth/user.json
```

## Exit codes

| Code | Meaning |
|------|---------|
| `0` | Pass (or no new baseline regressions) |
| `1` | Blocking violations (or new baseline regressions) |
| `2` | Scan error |

## CI

See [`.github/workflows/a11y.yml`](.github/workflows/a11y.yml) for GitHub Actions with SARIF upload and baseline diff.

## Publish

Maintainers: create an npm token with publish scope, add `NPM_TOKEN` to GitHub repository secrets, then publish via the release workflow or:

```bash
npm login
npm publish --access public
```

## License

MIT
