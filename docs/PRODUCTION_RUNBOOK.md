# AccessForge production pilot runbook

This runbook describes a conservative, single-instance production pilot. It is not a multi-tenant SaaS deployment guide or a compliance certification.

## 1. Supported launch boundary

The first release should audit public documents or documents the customer has explicitly authorized. Do not use the initial pilot for health, tax, criminal-justice, child, credential, or other regulated/highly sensitive records.

The default deployment is one Docker Compose service with a persistent SQLite volume. Do not run multiple API replicas against the same SQLite database. Do not enable PDF remediation until its Java/OpenDataLoader/veraPDF toolchain, licensing, process isolation, timeouts, and cleanup have been validated on the actual host.

Automated checks are evidence and decision support. They do not prove legal compliance or replace manual review with assistive technology.

## 2. Choose an access mode

### Mode A — AccessForge authentication

Use this when users should sign in directly to AccessForge.

- Set `AUTH_REQUIRE_LOGIN=true`.
- Set `ALLOW_ANONYMOUS_ACCESS=false`.
- Set `ALLOWED_DOMAINS` to the exact customer email domains.
- Generate a unique JWT secret: `openssl rand -hex 32`.
- Configure SMTP credentials and a verified sender.
- Set `ADMIN_EMAILS` to named administrators.
- Test OTP delivery, login, logout, session revocation, PAT revocation, and removal of access.

The API refuses startup if login is enabled without a non-default JWT secret or valid mail configuration.

### Mode B — Protected single-tenant pilot behind an access gateway

Use only when a trusted upstream system (identity-aware proxy, VPN, or private network) authenticates and authorizes every person before requests reach AccessForge.

- Set `AUTH_REQUIRE_LOGIN=false`.
- Set `ALLOW_ANONYMOUS_ACCESS=true` explicitly.
- Do not publish the API port to the internet.
- Restrict the web entry point to the upstream gateway.
- Confirm that direct-origin access is blocked at the firewall/security-group layer.
- Document who can access the gateway and how access is revoked.

The explicit environment flag is a startup acknowledgement, not an access-control mechanism. Never use this mode with an unrestricted public origin.

## 3. Configure and start

1. Copy `.env.example` to `.env` and replace every example value.
2. Set `PRODUCTION_URL` to the exact HTTPS origin users will visit (for example, `https://audit.example.org`).
3. Configure `ANALYZE_URL_ALLOWED_HOSTS` with only customer-approved public hostnames. Leave it empty to disable URL-based audits.
4. Keep `REMEDIATION_ENABLED=false`.
5. Keep `ACCESSFORGE_API_PORT` bound to loopback; do not change the Compose binding to a public interface.
6. Put a maintained TLS reverse proxy in front of the web service. The proxy should forward the original host/protocol correctly and should be the single trusted proxy hop expected by the API.
7. Start with `docker compose up --build -d`.
8. Verify `docker compose ps`, `docker compose logs --tail=200 accessforge`, the API health endpoint from the host, and the HTTPS web origin.
9. Verify an unauthorized request cannot reach the origin or API directly.

## 4. Pre-launch validation

Run these commands against the exact commit intended for deployment:

```bash
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm build
pnpm test
docker build -t accessforge:release .
```

Then test the deployed image in a non-customer environment:

- API health and web homepage respond.
- Upload one known-good PDF, DOCX, PPTX, and XLSX fixture.
- Upload malformed, oversized, and unsupported files; verify safe rejection.
- Attempt URL audits against a permitted host and a non-permitted host.
- Verify redirects are revalidated and private/reserved IP destinations are blocked.
- Verify report export and expiration.
- Verify database persistence after container restart.
- Verify remediation remains unavailable while disabled.
- Verify logs do not contain document contents, credentials, JWTs, or privileged tokens.

## 5. Data, backups, and recovery

The named volume `accessforge-data` contains the SQLite database. It is the durable application state for the single-instance deployment.

- Schedule encrypted backups and restrict backup access.
- Test a restore into a separate staging instance before accepting customer documents.
- Record backup age and restoration test date.
- Do not assume a Docker image rebuild is a backup.
- Before filesystem-level volume snapshots, stop the service or use a SQLite-consistent backup method.
- Document retention, customer export, deletion, and end-of-engagement procedures.

## 6. Operations

Monitor:

- `/api/health` availability and response time;
- container restarts and application errors;
- host CPU, memory, disk space, and temporary-directory usage;
- reverse-proxy/TLS certificate expiry;
- backup completion and restore-test status;
- dependency and container-image security advisories.

Keep the service single-instance until concurrency, durable job processing, and database migration to a production server database have been deliberately designed and tested.

## 7. Release and rollback

- Deploy an immutable image built from a recorded Git commit.
- Keep the prior known-good image available.
- Back up the database before schema-changing releases.
- Run health and representative document tests after deployment.
- If the health check or document pipeline fails, stop accepting new audits and roll back to the prior image. Do not roll back the database unless the migration is known to be backward-compatible or a tested backup is restored.
- Record the deployed commit, image digest, backup identifier, and validation results.

## 8. Pilot acceptance gate

A limited pilot is ready only when all of the following are true:

- CI and container smoke tests pass on the release commit.
- The access mode is explicit and independently verified at the network boundary.
- TLS and origin configuration are correct.
- The URL host allowlist is restricted to approved customer domains.
- Backup and restore have been tested.
- A complete sample audit can be uploaded, reviewed, exported, and retrieved.
- A named operator can review false positives and communicate the limitations.
- Customer scope excludes regulated/highly sensitive documents.
- Monitoring, incident contact, retention, export, and deletion responsibilities are documented.
