import { createHash } from "node:crypto";

export type BaselinePriority = "high" | "normal" | "low";
export type BaselineStatus = "audited" | "failed" | "excluded";

export interface BaselineTarget {
  url: string;
  label?: string;
  priority?: BaselinePriority;
  notes?: string;
}

export interface BaselineManifest {
  schemaVersion: 1;
  engagementId: string;
  customerName: string;
  authorizedAt: string;
  authorizedHosts: string[];
  targets: BaselineTarget[];
}

export interface BaselineResult {
  url: string;
  label: string;
  priority: BaselinePriority;
  notes: string | null;
  status: BaselineStatus;
  filename: string | null;
  pageCount: number | null;
  score: number | null;
  grade: string | null;
  auditedAt: string | null;
  reportUrl: string | null;
  reportExpiresAt: string | null;
  cached: boolean | null;
  reason: string | null;
}

export interface BaselineRun {
  schemaVersion: 1;
  tool: "AccessForge";
  engagementId: string;
  customerName: string;
  authorizedAt: string;
  authorizedHosts: string[];
  manifestSha256: string;
  apiBaseUrl: string;
  startedAt: string;
  completedAt: string;
  summary: {
    total: number;
    audited: number;
    failed: number;
    excluded: number;
    cached: number;
  };
  results: BaselineResult[];
}

export type ComparisonStatus =
  | "new"
  | "improved"
  | "regressed"
  | "unchanged"
  | "unavailable"
  | "excluded"
  | "removed";

export interface BaselineComparisonRow {
  url: string;
  label: string;
  status: ComparisonStatus;
  previousScore: number | null;
  currentScore: number | null;
  delta: number | null;
  previousGrade: string | null;
  currentGrade: string | null;
  reportUrl: string | null;
}

export interface BaselineComparison {
  previousCompletedAt: string;
  currentCompletedAt: string;
  summary: Record<ComparisonStatus, number>;
  rows: BaselineComparisonRow[];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeHost(value: string): string {
  return value.trim().toLowerCase().replace(/^@/, "").replace(/\.$/, "");
}

function isHostname(value: string): boolean {
  return /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(
    value,
  );
}

function optionalText(
  value: unknown,
  field: string,
  maxLength: number,
): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${field} must be a non-empty string when provided`);
  }
  if (value.trim().length > maxLength) {
    throw new Error(`${field} must be ${maxLength} characters or fewer`);
  }
  return value.trim();
}

export function parseBaselineManifest(value: unknown): BaselineManifest {
  if (!isObject(value)) throw new Error("Manifest must be a JSON object");
  if (value.schemaVersion !== 1)
    throw new Error("Manifest schemaVersion must be 1");

  const engagementId = optionalText(value.engagementId, "engagementId", 64);
  if (!engagementId || !/^[a-z0-9][a-z0-9-]*$/.test(engagementId)) {
    throw new Error(
      "engagementId must use lowercase letters, numbers, and hyphens",
    );
  }

  const customerName = optionalText(value.customerName, "customerName", 200);
  if (!customerName) throw new Error("customerName is required");

  const authorizedAt = optionalText(value.authorizedAt, "authorizedAt", 64);
  if (!authorizedAt || Number.isNaN(Date.parse(authorizedAt))) {
    throw new Error("authorizedAt must be an ISO-8601 date or timestamp");
  }

  if (
    !Array.isArray(value.authorizedHosts) ||
    value.authorizedHosts.length === 0
  ) {
    throw new Error("authorizedHosts must contain at least one hostname");
  }
  const authorizedHosts = [
    ...new Set(
      value.authorizedHosts.map((host, index) => {
        if (typeof host !== "string") {
          throw new Error(`authorizedHosts[${index}] must be a hostname`);
        }
        const normalized = normalizeHost(host);
        if (!isHostname(normalized)) {
          throw new Error(
            `authorizedHosts[${index}] is not a valid public hostname`,
          );
        }
        return normalized;
      }),
    ),
  ];

  if (!Array.isArray(value.targets) || value.targets.length === 0) {
    throw new Error("targets must contain at least one URL");
  }
  if (value.targets.length > 500)
    throw new Error("targets may contain at most 500 URLs");

  const targets = value.targets.map((target, index): BaselineTarget => {
    if (!isObject(target))
      throw new Error(`targets[${index}] must be an object`);
    if (typeof target.url !== "string" || target.url.trim().length === 0) {
      throw new Error(`targets[${index}].url is required`);
    }
    const priority = target.priority ?? "normal";
    if (priority !== "high" && priority !== "normal" && priority !== "low") {
      throw new Error(
        `targets[${index}].priority must be high, normal, or low`,
      );
    }
    return {
      url: target.url.trim(),
      label: optionalText(target.label, `targets[${index}].label`, 300),
      priority,
      notes: optionalText(target.notes, `targets[${index}].notes`, 1000),
    };
  });

  return {
    schemaVersion: 1,
    engagementId,
    customerName,
    authorizedAt,
    authorizedHosts,
    targets,
  };
}

export function isAuthorizedTarget(
  url: string,
  authorizedHosts: string[],
): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return false;
    const hostname = parsed.hostname.toLowerCase();
    return authorizedHosts.some(
      (host) => hostname === host || hostname.endsWith(`.${host}`),
    );
  } catch {
    return false;
  }
}

export function prepareBaselineTargets(manifest: BaselineManifest): {
  accepted: BaselineTarget[];
  excluded: BaselineResult[];
} {
  const accepted: BaselineTarget[] = [];
  const excluded: BaselineResult[] = [];
  const seen = new Set<string>();

  for (const target of manifest.targets) {
    let reason: string | null = null;
    let normalized = target.url;
    try {
      const parsed = new URL(target.url);
      parsed.hash = "";
      normalized = parsed.toString();
    } catch {
      reason = "Invalid URL";
    }
    if (!reason && !isAuthorizedTarget(normalized, manifest.authorizedHosts)) {
      reason = "URL must use HTTPS and match an authorized host";
    }
    if (!reason && seen.has(normalized)) reason = "Duplicate target";

    if (reason) {
      excluded.push({
        url: target.url,
        label: target.label ?? target.url,
        priority: target.priority ?? "normal",
        notes: target.notes ?? null,
        status: "excluded",
        filename: null,
        pageCount: null,
        score: null,
        grade: null,
        auditedAt: null,
        reportUrl: null,
        reportExpiresAt: null,
        cached: null,
        reason,
      });
      continue;
    }

    seen.add(normalized);
    accepted.push({ ...target, url: normalized });
  }

  return { accepted, excluded };
}

export function sha256Text(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function summarizeResults(
  results: BaselineResult[],
): BaselineRun["summary"] {
  return {
    total: results.length,
    audited: results.filter((result) => result.status === "audited").length,
    failed: results.filter((result) => result.status === "failed").length,
    excluded: results.filter((result) => result.status === "excluded").length,
    cached: results.filter((result) => result.cached === true).length,
  };
}

export function compareBaselines(
  previous: BaselineRun,
  current: BaselineRun,
): BaselineComparison {
  if (previous.engagementId !== current.engagementId) {
    throw new Error("Comparison baseline must have the same engagementId");
  }

  const previousByUrl = new Map(
    previous.results.map((result) => [result.url, result]),
  );
  const currentByUrl = new Map(
    current.results.map((result) => [result.url, result]),
  );
  const urls = [...new Set([...currentByUrl.keys(), ...previousByUrl.keys()])];
  const summary: Record<ComparisonStatus, number> = {
    new: 0,
    improved: 0,
    regressed: 0,
    unchanged: 0,
    unavailable: 0,
    excluded: 0,
    removed: 0,
  };

  const rows = urls.map((url): BaselineComparisonRow => {
    const before = previousByUrl.get(url);
    const after = currentByUrl.get(url);
    let status: ComparisonStatus;
    let delta: number | null = null;

    if (!after) {
      status = "removed";
    } else if (after.status === "excluded") {
      status = "excluded";
    } else if (!before) {
      status = "new";
    } else if (after.status !== "audited" || after.score === null) {
      status = "unavailable";
    } else if (before.status !== "audited" || before.score === null) {
      status = "new";
    } else {
      delta = after.score - before.score;
      status = delta > 0 ? "improved" : delta < 0 ? "regressed" : "unchanged";
    }
    summary[status]++;

    return {
      url,
      label: after?.label ?? before?.label ?? url,
      status,
      previousScore: before?.score ?? null,
      currentScore: after?.score ?? null,
      delta,
      previousGrade: before?.grade ?? null,
      currentGrade: after?.grade ?? null,
      reportUrl: after?.reportUrl ?? null,
    };
  });

  return {
    previousCompletedAt: previous.completedAt,
    currentCompletedAt: current.completedAt,
    summary,
    rows,
  };
}

export function escapeCsv(value: unknown): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function renderResultsCsv(run: BaselineRun): string {
  const rows = [
    [
      "Status",
      "Priority",
      "Label",
      "URL",
      "Filename",
      "Pages",
      "Score",
      "Grade",
      "Audited At",
      "Report URL",
      "Reason",
    ],
    ...run.results.map((result) => [
      result.status,
      result.priority,
      result.label,
      result.url,
      result.filename,
      result.pageCount,
      result.score,
      result.grade,
      result.auditedAt,
      result.reportUrl,
      result.reason,
    ]),
  ];
  return rows.map((row) => row.map(escapeCsv).join(",")).join("\n") + "\n";
}

export function renderComparisonCsv(comparison: BaselineComparison): string {
  const rows = [
    [
      "Status",
      "Label",
      "URL",
      "Previous Score",
      "Current Score",
      "Delta",
      "Previous Grade",
      "Current Grade",
      "Report URL",
    ],
    ...comparison.rows.map((row) => [
      row.status,
      row.label,
      row.url,
      row.previousScore,
      row.currentScore,
      row.delta,
      row.previousGrade,
      row.currentGrade,
      row.reportUrl,
    ]),
  ];
  return rows.map((row) => row.map(escapeCsv).join(",")).join("\n") + "\n";
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function safeLink(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

export function renderCustomerHtml(
  run: BaselineRun,
  comparison?: BaselineComparison,
): string {
  const audited = run.results
    .filter((result) => result.status === "audited")
    .sort((a, b) => (a.score ?? 101) - (b.score ?? 101));
  const other = run.results.filter((result) => result.status !== "audited");
  const row = (result: BaselineResult) => {
    const link = safeLink(result.reportUrl);
    return `<tr><td>${escapeHtml(result.priority)}</td><td>${escapeHtml(result.label)}</td><td>${escapeHtml(result.grade)}</td><td>${escapeHtml(result.score)}</td><td>${link ? `<a href="${escapeHtml(link)}">Open report</a>` : escapeHtml(result.reason)}</td></tr>`;
  };
  const comparisonBlock = comparison
    ? `<section><h2>Changes since prior baseline</h2><p>Improved: ${comparison.summary.improved} · Regressed: ${comparison.summary.regressed} · New: ${comparison.summary.new} · Unavailable: ${comparison.summary.unavailable} · Excluded: ${comparison.summary.excluded} · Removed: ${comparison.summary.removed}</p></section>`
    : "";

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(run.customerName)} accessibility baseline</title><style>body{font-family:system-ui,sans-serif;max-width:1100px;margin:40px auto;padding:0 20px;color:#18212f}h1,h2{color:#10243e}.summary{display:flex;gap:12px;flex-wrap:wrap}.card{border:1px solid #d8e0ea;border-radius:10px;padding:14px 18px;background:#f8fafc}table{width:100%;border-collapse:collapse;margin:16px 0}th,td{text-align:left;border-bottom:1px solid #d8e0ea;padding:10px}th{background:#eef4f8}small,.muted{color:#536273}.notice{border-left:4px solid #cc7a00;padding:12px 16px;background:#fff8e8}</style></head><body><h1>${escapeHtml(run.customerName)} accessibility baseline</h1><p class="muted">Engagement ${escapeHtml(run.engagementId)} · completed ${escapeHtml(run.completedAt)}</p><div class="summary"><div class="card"><strong>${run.summary.audited}</strong><br>audited</div><div class="card"><strong>${run.summary.failed}</strong><br>failed</div><div class="card"><strong>${run.summary.excluded}</strong><br>excluded</div></div>${comparisonBlock}<h2>Prioritized results</h2><table><thead><tr><th>Priority</th><th>Document</th><th>Grade</th><th>Score</th><th>Evidence</th></tr></thead><tbody>${audited.map(row).join("")}</tbody></table>${other.length ? `<h2>Failures and exclusions</h2><table><tbody>${other.map(row).join("")}</tbody></table>` : ""}<div class="notice"><strong>Important limitation:</strong> Automated checks identify many document barriers but cannot establish legal compliance or replace review by qualified people using assistive technology.</div><p><small>Generated by AccessForge. Manifest SHA-256: ${escapeHtml(run.manifestSha256)}</small></p></body></html>`;
}

export function renderDeliverySummary(
  run: BaselineRun,
  comparison?: BaselineComparison,
): string {
  const priorityQueue = run.results
    .filter(
      (result) => result.status === "audited" && (result.score ?? 100) < 80,
    )
    .sort((a, b) => {
      const priority = { high: 0, normal: 1, low: 2 };
      return (
        priority[a.priority] - priority[b.priority] ||
        (a.score ?? 100) - (b.score ?? 100)
      );
    });
  const lines = [
    `# ${run.customerName} accessibility baseline`,
    "",
    `- Engagement: ${run.engagementId}`,
    `- Completed: ${run.completedAt}`,
    `- Authorized: ${run.authorizedAt}`,
    `- Manifest SHA-256: \`${run.manifestSha256}\``,
    `- Results: ${run.summary.audited} audited, ${run.summary.failed} failed, ${run.summary.excluded} excluded`,
    "",
    "## Priority queue",
    "",
    ...(priorityQueue.length
      ? priorityQueue.map(
          (result, index) =>
            `${index + 1}. **${result.label}** — ${result.grade ?? "—"} (${result.score ?? "—"}/100), ${result.priority} priority${result.reportUrl ? ` — [evidence report](${result.reportUrl})` : ""}`,
        )
      : [
          "No audited document scored below 80. Review the individual reports for manual checks.",
        ]),
    "",
  ];

  if (comparison) {
    lines.push(
      "## Change since prior baseline",
      "",
      `- Improved: ${comparison.summary.improved}`,
      `- Regressed: ${comparison.summary.regressed}`,
      `- New: ${comparison.summary.new}`,
      `- Unavailable: ${comparison.summary.unavailable}`,
      `- Excluded: ${comparison.summary.excluded}`,
      `- Removed from scope: ${comparison.summary.removed}`,
      "",
    );
  }

  lines.push(
    "## Limitations",
    "",
    "AccessForge provides automated diagnostic evidence, not a certification or legal opinion. Human review and assistive-technology testing remain necessary. A failed or excluded target is not a passing result; it must be resolved or documented before delivery is complete.",
    "",
  );
  return lines.join("\n");
}
