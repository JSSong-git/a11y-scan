import type { Browser } from "playwright";

const DEFAULT_MAX_PAGES = 20;

function normalizeUrl(href: string, baseUrl: string): string | null {
  try {
    const url = new URL(href, baseUrl);
    if (!["http:", "https:", "file:"].includes(url.protocol)) {
      return null;
    }
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

function isSameOrigin(a: string, b: string): boolean {
  try {
    const urlA = new URL(a);
    const urlB = new URL(b);
    return urlA.origin === urlB.origin;
  } catch {
    return false;
  }
}

export async function discoverUrls(
  browser: Browser,
  seedUrl: string,
  maxPages = DEFAULT_MAX_PAGES,
): Promise<string[]> {
  const visited = new Set<string>();
  const queue = [seedUrl];
  const discovered: string[] = [];

  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    while (queue.length > 0 && discovered.length < maxPages) {
      const current = queue.shift()!;
      if (visited.has(current)) {
        continue;
      }
      visited.add(current);

      try {
        await page.goto(current, { waitUntil: "networkidle", timeout: 30_000 });
      } catch {
        continue;
      }

      discovered.push(current);

      const links = await page.$$eval("a[href]", (anchors) =>
        anchors.map((anchor) => anchor.getAttribute("href") ?? ""),
      );

      for (const href of links) {
        const resolved = normalizeUrl(href, current);
        if (!resolved || visited.has(resolved) || queue.includes(resolved)) {
          continue;
        }
        if (isSameOrigin(resolved, seedUrl)) {
          queue.push(resolved);
        }
      }
    }
  } finally {
    await page.close();
    await context.close();
  }

  return discovered;
}

export async function readUrlsFile(filePath: string): Promise<string[]> {
  const { readFile } = await import("node:fs/promises");
  const content = await readFile(filePath, "utf8");

  return content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
}
