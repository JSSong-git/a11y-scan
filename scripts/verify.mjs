import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pathToFileURL } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

function run(args) {
  const result = spawnSync("node", ["dist/cli.js", ...args], {
    cwd: root,
    encoding: "utf8",
    shell: false,
  });
  return result;
}

const violationsUrl = pathToFileURL(
  join(root, "fixtures", "violations.html"),
).href;

console.log("verify: known violations detected");
const failRun = run([violationsUrl, "--format", "json"]);
if (failRun.status !== 1) {
  console.error("expected exit 1 for violations fixture");
  process.exit(1);
}

console.log("verify: clean page passes");
const cleanUrl = pathToFileURL(join(root, "fixtures", "clean.html")).href;
const passRun = run([cleanUrl, "--format", "json"]);
if (passRun.status !== 0) {
  console.error("expected exit 0 for clean fixture");
  process.exit(1);
}

console.log("verify: baseline allows known issues");
const baselineRun = run([
  violationsUrl,
  "--baseline",
  "baselines/violations.json",
  "--format",
  "json",
]);
if (baselineRun.status !== 0) {
  console.error("expected exit 0 with matching baseline");
  console.error(baselineRun.stderr);
  process.exit(1);
}

const baselineReport = JSON.parse(
  readFileSync(join(root, "baselines", "violations.json"), "utf8"),
);
const currentReport = JSON.parse(failRun.stdout);
if (baselineReport.pages[0].violations.length !== currentReport.pages[0].violations.length) {
  console.error("baseline is out of date with fixture");
  process.exit(1);
}

console.log("all checks passed");
