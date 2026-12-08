# AccessForge security policy

## Supported version

Security fixes are applied to the current `main` branch. Until the first AccessForge release is tagged, no older fork revision should be considered supported.

## Reporting a vulnerability

Do not disclose a suspected vulnerability in a public issue. Contact the repository owner privately through GitHub and include the affected commit, reproduction steps, impact, and any safe proof of concept. Do not include customer documents, credentials, tokens, or personal information in the report.

The maintainer should acknowledge a report within three business days, validate severity, agree on a disclosure window, and publish a fix or mitigation before public detail is released.

## Security boundary

AccessForge processes attacker-influenced files and URLs. Existing controls include file-size and parser time limits, concurrency caps, OOXML ZIP-bomb limits, private/reserved-address blocking for URL fetches, hostname allowlists, security headers, rate limiting, hashed one-time codes and tokens, expiring share links, numbered SQLite migrations, and deletion controls for remediation output.

Important limitations:

- The application is a single-instance SQLite deployment and does not provide multi-tenant isolation.
- Email OTP is not procurement-grade MFA.
- Shared report URLs act like bearer links and remain available until they expire.
- Report and audit metadata are retained for 365 days by the current configuration; verify the configured retention before each customer engagement.
- Optional remediation invokes external tools and must remain disabled until their binaries, licenses, resource limits, and cleanup behavior are verified in the target environment.
- Automated findings are decision support, not legal advice, a conformance certification, or a substitute for assistive-technology testing.

## Production access modes

The API now refuses to start in `NODE_ENV=production` when `AUTH_REQUIRE_LOGIN=false` unless `ALLOW_ANONYMOUS_ACCESS=true` is explicitly set.

Choose exactly one operating mode:

1. **Application authentication:** set `AUTH_REQUIRE_LOGIN=true`, configure a strong unique `JWT_SECRET`, allowed email domains, administrator addresses, and working SMTP delivery. Test login, logout, token revocation, and account removal.
2. **Protected single-tenant pilot:** set `AUTH_REQUIRE_LOGIN=false` and `ALLOW_ANONYMOUS_ACCESS=true` only when a trusted identity-aware proxy, VPN, or private network authenticates and authorizes every user before requests reach AccessForge. Do not expose this mode directly to the public internet.

The API port should remain private. The Compose configuration binds the host API port to loopback; keep it that way unless a documented network design requires otherwise. Configure `PRODUCTION_URL` to the exact public HTTPS origin and terminate TLS at a maintained reverse proxy.

## Production launch checklist

- [ ] Choose and document one of the two access modes above; never rely on the anonymous-mode opt-in alone as an access-control layer.
- [ ] Terminate TLS at a maintained reverse proxy and set `PRODUCTION_URL` to the exact HTTPS origin.
- [ ] Restrict inbound traffic to the web entry point and required administration paths; keep the API port private.
- [ ] Set `ANALYZE_URL_ALLOWED_HOSTS` to customer-approved public hosts; keep private/reserved-address blocking enabled.
- [ ] Generate high-entropy values for every enabled secret; do not reuse development values.
- [ ] If the privileged API tier is enabled, generate and rotate `API_PRIVILEGED_TOKEN` as a secret and never put it in URLs or logs.
- [ ] If `AUTH_REQUIRE_LOGIN=true`, configure `JWT_SECRET`, `SMTP_FROM`, SMTP credentials, `ALLOWED_DOMAINS`, and named administrators; test the full account lifecycle.
- [ ] Keep `REMEDIATION_ENABLED=false` unless the engagement explicitly requires it and its external runtime is tested.
- [ ] Back up the SQLite data volume, encrypt backups, test restore, and document retention/deletion ownership.
- [ ] Run `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, and `pnpm test` for the exact deployed commit.
- [ ] Review dependency advisories and generate a production dependency/license inventory.
- [ ] Configure monitoring for `/api/health`, disk usage, memory, process restarts, TLS expiry, and backup success.
- [ ] Document the incident contact, outage procedure, customer notification threshold, and export/exit process.
- [ ] Use only public documents or content the customer explicitly authorized for the initial pilot; do not process regulated or highly sensitive records.

## Data handling rules

- Use public documents or content the customer explicitly authorized.
- Do not submit secrets, private keys, credentials, or regulated records.
- Minimize stored metadata and avoid putting personal information in filenames.
- Treat exported reports and share links as potentially sensitive customer work product.
- Honor the customer's export and deletion request at the end of an engagement.
- Record who enabled remediation and who reviewed its output.

## Dependency and upstream handling

The imported application is pinned in `upstream.lock.json`; JavaScript dependencies are pinned by `pnpm-lock.yaml`. Preserve upstream copyright and license text. Review upstream changes before rebasing or copying them, and do not silently replace the pinned source.

Container images, operating-system packages, Chromium, qpdf, OpenDataLoader, and veraPDF have their own security and update lifecycles. Pin and scan the final image used in production rather than treating the Dockerfile's source tag as a complete software bill of materials.
