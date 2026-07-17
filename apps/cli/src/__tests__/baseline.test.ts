import { describe, expect, it } from "vitest";
import {
  compareBaselines,
  escapeCsv,
  isAuthorizedTarget,
  parseBaselineManifest,
  prepareBaselineTargets,
  renderCustomerHtml,
  renderDeliverySummary,
  renderResultsCsv,
  summarizeResults,
  type BaselineResult,
  type BaselineRun,
} from "../lib/baseline.js";

function manifest(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    engagementId: "acme-baseline",
    customerName: "Acme County",
    authorizedAt: "2026-07-16",
    authorizedHosts: ["example.org"],
    targets: [{ url: "https://docs.example.org/report.pdf", priority: "high" }],
    ...overrides,
  };
}

function result(overrides: Partial<BaselineResult> = {}): BaselineResult {
  return {
    url: "https://docs.example.org/report.pdf",
    label: "Annual report",
    priority: "high",
    notes: null,
    status: "audited",
    filename: "report.pdf",
    pageCount: 10,
    score: 55,
    grade: "F",
    auditedAt: "2026-07-16T10:00:00.000Z",
    reportUrl: "https://accessforge.example/report/abc",
    reportExpiresAt: "2027-07-16T10:00:00.000Z",
    cached: false,
    reason: null,
    ...overrides,
  };
}

function run(
  results: BaselineResult[],
  completedAt = "2026-07-16T10:00:00.000Z",
): BaselineRun {
  return {
    schemaVersion: 1,
    tool: "AccessForge",
    engagementId: "acme-baseline",
    customerName: "Acme County",
    authorizedAt: "2026-07-16",
    authorizedHosts: ["example.org"],
    manifestSha256: "a".repeat(64),
    apiBaseUrl: "https://accessforge.example",
    startedAt: completedAt,
    completedAt,
    summary: summarizeResults(results),
    results,
  };
}

describe("parseBaselineManifest", () => {
  it("normalizes valid hosts and applies the default target priority", () => {
    const parsed = parseBaselineManifest(
      manifest({
        authorizedHosts: ["Example.ORG.", "example.org"],
        targets: [{ url: "https://example.org/report.pdf" }],
      }),
    );
    expect(parsed.authorizedHosts).toEqual(["example.org"]);
    expect(parsed.targets[0].priority).toBe("normal");
  });

  it.each([
    [{ ...manifest(), schemaVersion: 2 }, "schemaVersion"],
    [{ ...manifest(), engagementId: "Acme Client" }, "engagementId"],
    [{ ...manifest(), authorizedHosts: [] }, "authorizedHosts"],
    [{ ...manifest(), authorizedAt: "not-a-date" }, "authorizedAt"],
    [{ ...manifest(), targets: [] }, "targets"],
  ])("rejects an invalid manifest", (value, message) => {
    expect(() => parseBaselineManifest(value)).toThrow(message as string);
  });
});

describe("authorized scope", () => {
  it("allows exact hosts and subdomains but rejects lookalikes and HTTP", () => {
    expect(
      isAuthorizedTarget("https://example.org/a.pdf", ["example.org"]),
    ).toBe(true);
    expect(
      isAuthorizedTarget("https://docs.example.org/a.pdf", ["example.org"]),
    ).toBe(true);
    expect(
      isAuthorizedTarget("https://example.org.evil.test/a.pdf", [
        "example.org",
      ]),
    ).toBe(false);
    expect(
      isAuthorizedTarget("http://example.org/a.pdf", ["example.org"]),
    ).toBe(false);
    expect(
      isAuthorizedTarget("https://user:secret@example.org/a.pdf", ["example.org"]),
    ).toBe(false);
  });

  it("records unauthorized, malformed, and duplicate targets as exclusions", () => {
    const parsed = parseBaselineManifest(
      manifest({
        targets: [
          { url: "https://example.org/a.pdf#first" },
          { url: "https://example.org/a.pdf#second" },
          { url: "https://evil.test/a.pdf" },
          { url: "not-a-url" },
        ],
      }),
    );
    const prepared = prepareBaselineTargets(parsed);
    expect(prepared.accepted).toHaveLength(1);
    expect(prepared.excluded.map((item) => item.reason)).toEqual([
      "Duplicate target",
      "URL must use HTTPS and match an authorized host",
      "Invalid URL",
    ]);
  });
});

describe("baseline comparison", () => {
  it("classifies improved, regressed, unchanged, new, unavailable, excluded, and removed targets", () => {
    const previous = run([
      result({
        url: "https://example.org/improved.pdf",
        score: 40,
        grade: "F",
      }),
      result({
        url: "https://example.org/regressed.pdf",
        score: 90,
        grade: "A",
      }),
      result({
        url: "https://example.org/unchanged.pdf",
        score: 70,
        grade: "C",
      }),
      result({
        url: "https://example.org/unavailable.pdf",
        score: 60,
        grade: "D",
      }),
      result({ url: "https://example.org/removed.pdf", score: 80, grade: "B" }),
    ]);
    const current = run(
      [
        result({
          url: "https://example.org/improved.pdf",
          score: 75,
          grade: "C",
        }),
        result({
          url: "https://example.org/regressed.pdf",
          score: 65,
          grade: "D",
        }),
        result({
          url: "https://example.org/unchanged.pdf",
          score: 70,
          grade: "C",
        }),
        result({
          url: "https://example.org/unavailable.pdf",
          status: "failed",
          score: null,
          grade: null,
          reason: "HTTP 404",
        }),
        result({ url: "https://example.org/new.pdf", score: 88, grade: "B" }),
        result({
          url: "https://example.org/excluded.pdf",
          status: "excluded",
          score: null,
          grade: null,
          reason: "Duplicate target",
        }),
      ],
      "2026-08-16T10:00:00.000Z",
    );

    const comparison = compareBaselines(previous, current);
    expect(comparison.summary).toEqual({
      new: 1,
      improved: 1,
      regressed: 1,
      unchanged: 1,
      unavailable: 1,
      excluded: 1,
      removed: 1,
    });
    expect(
      comparison.rows.find((row) => row.status === "improved")?.delta,
    ).toBe(35);
    expect(
      comparison.rows.find((row) => row.status === "regressed")?.delta,
    ).toBe(-25);
    expect(
      comparison.rows.find((row) => row.url.endsWith("excluded.pdf"))?.status,
    ).toBe("excluded");
    expect(renderCustomerHtml(current, comparison)).toContain("Excluded: 1");
    expect(renderDeliverySummary(current, comparison)).toContain("- Excluded: 1");
  });

  it("rejects comparison across different engagement IDs", () => {
    const previous = run([result()]);
    const current = { ...run([result()]), engagementId: "different-client" };
    expect(() => compareBaselines(previous, current)).toThrow(
      "same engagementId",
    );
  });
});

describe("delivery rendering", () => {
  it("neutralizes spreadsheet formulas in CSV output", () => {
    expect(escapeCsv('=HYPERLINK("https://evil.test")')).toBe(
      '"\'=HYPERLINK(""https://evil.test"")"',
    );
    const csv = renderResultsCsv(run([result({ label: "+SUM(1,1)" })]));
    expect(csv).toContain('"\'+SUM(1,1)"');
  });

  it("escapes customer-controlled HTML and refuses unsafe report schemes", () => {
    const html = renderCustomerHtml(
      run([
        result({
          label: "<img src=x onerror=alert(1)>",
          reportUrl: "javascript:alert(1)",
          reason: "<script>alert(1)</script>",
        }),
      ]),
    );
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("&lt;img");
  });

  it("prioritizes low-scoring documents and includes the legal limitation", () => {
    const markdown = renderDeliverySummary(
      run([result({ label: "Critical file", score: 30, grade: "F" })]),
    );
    expect(markdown).toContain("Critical file");
    expect(markdown).toContain("not a certification or legal opinion");
  });
});
