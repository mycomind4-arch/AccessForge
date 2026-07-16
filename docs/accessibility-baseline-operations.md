# AccessForge baseline audit operations

This is the operator workflow for the first paid AccessForge offer: a bounded,
public-document accessibility baseline. It deliberately uses the existing
SSRF-hardened API and shareable reports. It does not claim legal certification
and does not require customer accounts, billing automation, or multi-tenant
infrastructure.

## Before accepting payment

Agree in writing on:

- the customer and engagement name;
- the exact authorized public hostnames;
- the bounded list of document URLs;
- the price, delivery date, and included review call;
- the fact that automated results require human review; and
- how failed, excluded, removed, or unreachable URLs will be handled.

Do not use this initial service for confidential or regulated documents.

## Prepare the deployment

Set the API deployment's URL allowlist to the authorized customer hosts and
restart it:

```env
ANALYZE_URL_ALLOWED_HOSTS=example.org,www.example.org
```

If authentication is enabled, create a personal access token for the operator.
Keep it out of shell history:

```bash
export ACCESSFORGE_API_URL=https://accessforge.example.com
export ACCESSFORGE_API_TOKEN='token-from-the-deployment'
```

`ACCESSFORGE_API_URL` must use HTTPS except when running against localhost.

## Create and validate the scope manifest

Copy `examples/baseline-manifest.example.json`. Use a stable `engagementId` for
the customer because repeat runs compare only baselines with the same ID.
Every target must use HTTPS and match an exact authorized host or subdomain.
Malformed, duplicate, HTTP, and out-of-scope targets are recorded as exclusions.

## Run the baseline

```bash
pnpm --filter @accessforge/a11y-audit baseline -- \
  --manifest ./customer-scope.json
```

The default output is a timestamped directory under
`accessforge-deliveries/<engagementId>/`. A delivery contains:

- `scope-manifest.json` — normalized authorized scope;
- `baseline.json` — reusable machine-readable baseline and evidence metadata;
- `results.csv` — complete audited/failed/excluded inventory;
- `customer-report.html` — customer-facing prioritized report;
- `delivery-summary.md` — operator walkthrough and limitations; and
- individual shareable evidence links created by the AccessForge API.

The command exits non-zero when any target failed to audit. Exclusions remain
visible but do not cause a network failure. Resolve or explain every non-audited
target before marking an engagement complete.

## Run a monthly comparison

Keep the first delivery's `baseline.json`, then run the same engagement manifest
against it:

```bash
pnpm --filter @accessforge/a11y-audit baseline -- \
  --manifest ./customer-scope.json \
  --previous ./prior-delivery/baseline.json
```

The new delivery adds `comparison.json` and `comparison.csv`, classifying each
URL as new, improved, regressed, unchanged, unavailable, or removed. Use
`--force` only when a fresh analysis is required despite an unchanged document;
otherwise server-side content-hash deduplication preserves stable reports and
reduces work.

## Delivery gate

Before sending the bundle:

- confirm every in-scope target is audited, failed, or explicitly excluded;
- manually review the highest-priority D/F findings for obvious false positives;
- verify report links and expiration dates;
- keep the limitations section intact;
- record delivery time and operator review time; and
- ask whether the customer wants remediation support or monthly monitoring.

The immediate upsell is the monthly comparison run, not self-service software.
Automate billing and provisioning only after this workflow converts repeatedly.
