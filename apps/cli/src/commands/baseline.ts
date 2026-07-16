import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import {
  compareBaselines,
  parseBaselineManifest,
  prepareBaselineTargets,
  renderComparisonCsv,
  renderCustomerHtml,
  renderDeliverySummary,
  renderResultsCsv,
  sha256Text,
  summarizeResults,
  type BaselineComparison,
  type BaselineManifest,
  type BaselinePriority,
  type BaselineResult,
  type BaselineRun,
  type BaselineTarget,
} from "../lib/baseline.js";
import { BOLD, CYAN, DIM, GREEN, RED, RESET, YELLOW } from "../lib/colors.js";

interface BaselineArgs {
  manifest?: string;
  output?: string;
  api: string;
  previous?: string;
  force: boolean;
  help: boolean;
}

interface AuditUrlResponse {
  filename?: string;
  pageCount?: number | null;
  audited?: string | null;
  strict?: { score?: number | null; grade?: string | null };
  reportUrl?: string;
  reportExpiresAt?: string;
  cached?: boolean;
  error?: string;
}

function parseArgs(argv: string[]): BaselineArgs {
  const result: BaselineArgs = {
    api: process.env.ACCESSFORGE_API_URL || "http://localhost:5103",
    force: false,
    help: false,
  };

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--manifest" || arg === "-m") {
      result.manifest = argv[++index];
    } else if (arg === "--output" || arg === "-o") {
      result.output = argv[++index];
    } else if (arg === "--api") {
      result.api = argv[++index];
    } else if (arg === "--previous") {
      result.previous = argv[++index];
    } else if (arg === "--force") {
      result.force = true;
    } else if (arg === "--help" || arg === "-h") {
      result.help = true;
    } else if (arg === "--") {
      continue;
    } else {
      throw new Error(`Unknown baseline option: ${arg}`);
    }
  }
  return result;
}

function printHelp(): void {
  console.log(`
${BOLD}a11y-audit baseline${RESET} — Create a customer-ready accessibility baseline

${BOLD}Usage:${RESET}
  a11y-audit baseline --manifest scope.json
  a11y-audit baseline --manifest scope.json --previous prior/baseline.json

${BOLD}Options:${RESET}
  --manifest, -m <file>  Required customer scope manifest
  --output, -o <dir>     Delivery directory (default: dated directory)
  --api <url>            AccessForge API (default: ACCESSFORGE_API_URL or localhost:5103)
  --previous <file>      Prior baseline.json for improvement/regression comparison
  --force                Bypass server-side content-hash deduplication
  --help, -h             Show this help

${BOLD}Authentication:${RESET}
  Set ACCESSFORGE_API_TOKEN in the environment when the deployment requires
  a PAT or privileged bearer token. Tokens are intentionally not accepted as
  command-line arguments because shell history is not a safe secret store.

${BOLD}Output:${RESET}
  baseline.json, results.csv, customer-report.html, delivery-summary.md,
  scope-manifest.json, and optional comparison.json/comparison.csv.
`);
}

function normalizeApiBase(value: string): string {
  const parsed = new URL(value);
  if (parsed.username || parsed.password) {
    throw new Error("--api must not contain embedded credentials");
  }
  const local =
    parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol !== "https:" && !(local && parsed.protocol === "http:")) {
    throw new Error("--api must use HTTPS, except for localhost development");
  }
  parsed.pathname = parsed.pathname.replace(/\/$/, "");
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString().replace(/\/$/, "");
}

function defaultOutputDir(engagementId: string, completedAt: string): string {
  const stamp = completedAt.replace(/[:.]/g, "-");
  return resolve("accessforge-deliveries", engagementId, stamp);
}

function resultBase(
  target: BaselineTarget,
): Pick<BaselineResult, "url" | "label" | "priority" | "notes"> {
  return {
    url: target.url,
    label:
      target.label ?? (basename(new URL(target.url).pathname) || target.url),
    priority: (target.priority ?? "normal") as BaselinePriority,
    notes: target.notes ?? null,
  };
}

async function auditTarget(
  apiBaseUrl: string,
  target: BaselineTarget,
  token: string | undefined,
  force: boolean,
): Promise<BaselineResult> {
  const base = resultBase(target);
  try {
    const response = await fetch(`${apiBaseUrl}/api/audit-url`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ url: target.url, force }),
      signal: AbortSignal.timeout(180_000),
    });
    let payload: AuditUrlResponse = {};
    try {
      payload = (await response.json()) as AuditUrlResponse;
    } catch {
      // The HTTP status remains useful when a proxy returns a non-JSON body.
    }

    if (!response.ok) {
      return {
        ...base,
        status: "failed",
        filename: null,
        pageCount: null,
        score: null,
        grade: null,
        auditedAt: null,
        reportUrl: null,
        reportExpiresAt: null,
        cached: null,
        reason:
          payload.error || `AccessForge API returned HTTP ${response.status}`,
      };
    }

    if (typeof payload.strict?.score !== "number" || !payload.reportUrl) {
      return {
        ...base,
        status: "failed",
        filename: null,
        pageCount: null,
        score: null,
        grade: null,
        auditedAt: null,
        reportUrl: null,
        reportExpiresAt: null,
        cached: null,
        reason: "AccessForge API returned an incomplete audit result",
      };
    }

    return {
      ...base,
      status: "audited",
      filename: payload.filename ?? null,
      pageCount: payload.pageCount ?? null,
      score: payload.strict.score,
      grade: payload.strict.grade ?? null,
      auditedAt: payload.audited ?? null,
      reportUrl: payload.reportUrl,
      reportExpiresAt: payload.reportExpiresAt ?? null,
      cached: payload.cached ?? false,
      reason: null,
    };
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return {
      ...base,
      status: "failed",
      filename: null,
      pageCount: null,
      score: null,
      grade: null,
      auditedAt: null,
      reportUrl: null,
      reportExpiresAt: null,
      cached: null,
      reason: timedOut
        ? "AccessForge API request timed out"
        : "Could not reach AccessForge API",
    };
  }
}

function loadPrevious(path: string): BaselineRun {
  const value = JSON.parse(readFileSync(resolve(path), "utf-8")) as BaselineRun;
  if (
    value?.schemaVersion !== 1 ||
    value?.tool !== "AccessForge" ||
    typeof value.engagementId !== "string" ||
    !Array.isArray(value.results)
  ) {
    throw new Error(
      "--previous must point to an AccessForge baseline.json file",
    );
  }
  return value;
}

export async function runBaseline(argv: string[]): Promise<void> {
  let args: BaselineArgs;
  try {
    args = parseArgs(argv);
  } catch (error) {
    console.error(`${RED}Error: ${(error as Error).message}${RESET}`);
    process.exit(2);
    return;
  }

  if (args.help) {
    printHelp();
    return;
  }
  if (!args.manifest) {
    console.error(`${RED}Error: --manifest is required${RESET}`);
    process.exit(2);
    return;
  }

  const manifestPath = resolve(args.manifest);
  if (!existsSync(manifestPath)) {
    console.error(`${RED}Error: Manifest not found: ${manifestPath}${RESET}`);
    process.exit(2);
    return;
  }

  let manifestText: string;
  let manifest: BaselineManifest;
  let apiBaseUrl: string;
  try {
    manifestText = readFileSync(manifestPath, "utf-8");
    manifest = parseBaselineManifest(JSON.parse(manifestText));
    apiBaseUrl = normalizeApiBase(args.api);
  } catch (error) {
    console.error(`${RED}Error: ${(error as Error).message}${RESET}`);
    process.exit(2);
    return;
  }

  const startedAt = new Date().toISOString();
  const { accepted, excluded } = prepareBaselineTargets(manifest);
  const token = process.env.ACCESSFORGE_API_TOKEN?.trim() || undefined;
  const results: BaselineResult[] = [];

  console.log(
    `\n${BOLD}AccessForge baseline:${RESET} ${manifest.customerName}`,
  );
  console.log(
    `  ${accepted.length} authorized targets, ${excluded.length} exclusions`,
  );
  for (let index = 0; index < accepted.length; index++) {
    const target = accepted[index];
    console.log(
      `  ${CYAN}[${index + 1}/${accepted.length}]${RESET} ${target.label ?? target.url}`,
    );
    const result = await auditTarget(apiBaseUrl, target, token, args.force);
    results.push(result);
    if (result.status === "audited") {
      console.log(
        `    ${GREEN}${result.grade ?? "—"} ${result.score}/100${RESET}`,
      );
    } else {
      console.log(`    ${YELLOW}${result.reason}${RESET}`);
    }
  }
  results.push(...excluded);

  const completedAt = new Date().toISOString();
  const run: BaselineRun = {
    schemaVersion: 1,
    tool: "AccessForge",
    engagementId: manifest.engagementId,
    customerName: manifest.customerName,
    authorizedAt: manifest.authorizedAt,
    authorizedHosts: manifest.authorizedHosts,
    manifestSha256: sha256Text(manifestText),
    apiBaseUrl,
    startedAt,
    completedAt,
    summary: summarizeResults(results),
    results,
  };

  let comparison: BaselineComparison | undefined;
  if (args.previous) {
    try {
      comparison = compareBaselines(loadPrevious(args.previous), run);
    } catch (error) {
      console.error(`${RED}Error: ${(error as Error).message}${RESET}`);
      process.exit(2);
      return;
    }
  }

  const outputDir = args.output
    ? resolve(args.output)
    : defaultOutputDir(run.engagementId, completedAt);
  const baselinePath = join(outputDir, "baseline.json");
  if (existsSync(baselinePath)) {
    console.error(
      `${RED}Error: Output already contains baseline.json: ${outputDir}${RESET}`,
    );
    process.exit(2);
    return;
  }
  mkdirSync(outputDir, { recursive: true });
  writeFileSync(
    join(outputDir, "scope-manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  writeFileSync(baselinePath, JSON.stringify(run, null, 2) + "\n");
  writeFileSync(join(outputDir, "results.csv"), renderResultsCsv(run));
  writeFileSync(
    join(outputDir, "customer-report.html"),
    renderCustomerHtml(run, comparison),
  );
  writeFileSync(
    join(outputDir, "delivery-summary.md"),
    renderDeliverySummary(run, comparison),
  );
  if (comparison) {
    writeFileSync(
      join(outputDir, "comparison.json"),
      JSON.stringify(comparison, null, 2) + "\n",
    );
    writeFileSync(
      join(outputDir, "comparison.csv"),
      renderComparisonCsv(comparison),
    );
  }

  console.log(`\n${GREEN}${BOLD}Delivery bundle written:${RESET} ${outputDir}`);
  console.log(
    `  ${run.summary.audited} audited, ${run.summary.failed} failed, ${run.summary.excluded} excluded`,
  );
  console.log(
    `  ${DIM}Open customer-report.html for the customer-facing report.${RESET}\n`,
  );

  if (run.summary.failed > 0) process.exitCode = 1;
}
