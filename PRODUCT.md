# AccessForge product contract

## Product promise

AccessForge turns an authorized website or document collection into an accessibility work queue: inventory the content, run automated checks, preserve evidence, rank the most consequential findings, repeat the audit, and export results for owners and reviewers.

Automated results are decision support. They are not a legal opinion, a certification of WCAG conformance, or a substitute for testing by qualified people using assistive technology.

## First buyers and first use case

The first buyers are Humboldt County small businesses, nonprofits, school and special districts, cities, and public-facing service organizations that publish PDF or Microsoft Office documents but do not have a dedicated accessibility team.

The first paid use case is a public-document baseline audit:

1. The customer supplies an authorized public domain or a bounded URL list.
2. AccessForge audits PDF, DOCX, PPTX, and XLSX content and, where applicable, individual web pages.
3. The operator validates the highest-priority findings and removes obvious false positives.
4. The customer receives an inventory, prioritized remediation backlog, evidence links, and exported reports.
5. A later run is compared with the baseline to show what improved, regressed, or appeared since the last review.

## Current operating boundary

AccessForge currently provides:

- file upload and URL-based analysis;
- PDF and Microsoft Office document checks;
- WCAG-aligned scoring, findings, fix guidance, and a separate conformance gate;
- stored, expiring shareable reports and audit metadata;
- fleet/batch endpoints and exportable text, HTML, Markdown, JSON, CSV-friendly results;
- an operator-run paid baseline workflow with authorized scope, complete success/failure/exclusion records, evidence bundles, and repeat-run comparison;
- optional PDF remediation with lifecycle evidence; and
- optional email-OTP accounts and personal access tokens.

The launch promise does **not** include:

- an automatic declaration of legal compliance;
- a guarantee that every accessibility defect will be found;
- automatic recurring billing or customer provisioning;
- procurement-grade SSO, MFA, or multi-tenant isolation;
- unattended remediation of customer content without human review; or
- production processing of confidential, health, criminal-justice, tax, child, or similarly regulated information.

The initial service must use public documents or material the customer has explicitly authorized. PDF auto-remediation stays disabled unless a named operator enables it for a bounded engagement.

## Deployment path

The default launch deployment is a single-tenant, audit-only Docker service:

```bash
cp .env.example .env
docker compose up --build -d
```

The web application is served on `http://localhost:5102`; its API health endpoint is `http://localhost:5103/api/health`. SQLite data is kept in the `accessforge-data` Docker volume. Set `PRODUCTION_URL` to the HTTPS origin before exposing the service beyond localhost.

For production, place a TLS reverse proxy in front, set a strong privileged token if used, restrict allowed scan hosts, back up the SQLite volume, and complete the checklist in `SECURITY.md`. Remediation requires additional Java/OpenDataLoader and optional veraPDF configuration and is intentionally outside the default container promise.

## Commercial offer to validate

These are starting offers for customer discovery, not promised revenue or a public price commitment.

| Offer | Scope | Validation price |
| --- | --- | ---: |
| Accessibility baseline | Up to 25 public documents, reviewed findings, export, and a 30-minute walkthrough | $299 one time |
| Monthly watch | Up to 100 known public URLs, monthly re-audit, change summary, and prioritized backlog | $149/month |
| Organization watch | Up to 500 known public URLs, monthly re-audit, named reviewer, exports, and quarterly review | $399/month |
| Institutional pilot | Bounded 30-day inventory and evidence workflow, acceptance criteria, export, and deployment option | $2,500 fixed scope |
| Remediation support | Human-reviewed document fixes and verification evidence | Quoted per document |

The first sales motion is service-assisted: AccessForge does the repeatable analysis and evidence work while the operator performs intake, review, and delivery. Self-service billing should be added only after at least three paying customers demonstrate a repeatable package.

## Buyer acceptance criteria

A baseline engagement is complete when:

- every in-scope URL has a success, failure, or documented exclusion;
- each delivered finding links to source evidence and identifies the affected file or page;
- priorities distinguish machine-detected facts from items requiring human review;
- the customer can export its inventory and reports without vendor assistance; and
- the delivery includes a dated limitations statement and recommended next actions.

Monthly monitoring is successful when the customer can identify new, fixed, regressed, and unreachable items relative to the prior run. Until recurring scheduling is productized in the application, the operator may run this cadence through documented API automation.

## Near-term roadmap

1. Validate the baseline-audit offer with three paying customers and record delivery time, false-positive rate, and repeat-purchase intent.
2. Validate the new dated baseline/comparison delivery workflow, then add persistent monitored targets only if customers purchase recurring monitoring.
3. Add organization boundaries, roles, export/delete controls, and tested backup/restore.
4. Add managed scheduling and notifications.
5. Add metering and billing only after the service-assisted offer converts.

