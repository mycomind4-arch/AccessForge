import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import { globalLimiter } from "./middleware/rateLimiter.js";
import authRoutes from "./routes/auth.js";
import analyzeRoutes from "./routes/analyze.js";
import reportsRoutes from "./routes/reports.js";
import logsRoutes from "./routes/logs.js";
import bulkInventoryRoutes from "./routes/bulk-from-inventory.js";
import analyzeUrlRoutes from "./routes/analyze-url.js";
import auditUrlRoutes from "./routes/audit-url.js";
import auditUrlPageRoutes from "./routes/audit-url-page.js";
import tokensRoutes from "./routes/tokens.js";
import remediateRoutes from "./routes/remediate.js";
import { runCleanup, startCleanupInterval } from "./services/remediationCleanup.js";

// Import db to trigger table creation on startup
import "./db/sqlite.js";
import { validateMailConfig } from "./mailer.js";
import { checkAuthConfig, checkProductionAccessConfig } from "./services/authConfig.js";
import { ANALYSIS, AUTH, DEPLOY } from "#config";

const isProduction = process.env.NODE_ENV === "production";

// Refuse to expose the anonymous API accidentally in production. Anonymous
// mode remains available only as an explicit opt-in for a single-tenant
// deployment protected by a trusted upstream access-control layer.
const productionAccessError = checkProductionAccessConfig({
  nodeEnv: process.env.NODE_ENV,
  requireLogin: AUTH.REQUIRE_LOGIN,
  allowAnonymousAccess: process.env.ALLOW_ANONYMOUS_ACCESS === "true",
});
if (productionAccessError) {
  console.error(`[API] Refusing to start: ${productionAccessError}`);
  process.exit(1);
}

// Validate email + auth-secret config before starting — only needed when
// auth requires OTP emails and JWT sessions. Fail closed: a missing/default
// JWT_SECRET with login enabled would let anyone forge session cookies.
if (AUTH.REQUIRE_LOGIN) {
  validateMailConfig();
  const authConfigError = checkAuthConfig(AUTH.REQUIRE_LOGIN);
  if (authConfigError) {
    console.error(`[API] Refusing to start: ${authConfigError}`);
    process.exit(1);
  }
}

const app = express();
const PORT = Number(process.env.PORT) || 5103;

// Trust proxy — exactly one trusted reverse proxy is expected in production.
app.set("trust proxy", 1);

// Security headers
app.use(helmet());

// CORS
app.use(
  cors({
    origin: isProduction ? DEPLOY.PRODUCTION_URL : DEPLOY.DEV_FRONTEND_URL,
    credentials: true,
  }),
);

// Body parsing
app.use(express.json({ limit: "1mb" }));
// text/plain is used by bulk-from-inventory when the caller pipes NDJSON directly
app.use(express.text({ limit: "5mb", type: "text/plain" }));
app.use(cookieParser());

// Global rate limit
app.use(globalLimiter);

// Routes
app.use("/api/auth", authRoutes);
app.use("/api", analyzeRoutes);
app.use("/api", reportsRoutes);
app.use("/api", logsRoutes);
app.use("/api", bulkInventoryRoutes);
app.use("/api", analyzeUrlRoutes);
app.use("/api", auditUrlRoutes);
app.use("/api", auditUrlPageRoutes);
app.use("/api", tokensRoutes);
app.use("/api", remediateRoutes);

// Remediation cleanup: one-shot on startup to reconcile from any crash,
// then a periodic sweep. Gated internally on REMEDIATION.ENABLED so it's
// a no-op until the feature is turned on.
void runCleanup().catch((e) => {
  console.error("Initial remediation cleanup failed:", e);
});
startCleanupInterval();

// Health check — also serves as the root API response
const startedAt = new Date();

function healthPayload() {
  const uptimeSec = Math.floor((Date.now() - startedAt.getTime()) / 1000);
  const days = Math.floor(uptimeSec / 86400);
  const hours = Math.floor((uptimeSec % 86400) / 3600);
  const minutes = Math.floor((uptimeSec % 3600) / 60);
  const seconds = uptimeSec % 60;
  const uptime =
    days > 0
      ? `${days}d ${hours}h ${minutes}m ${seconds}s`
      : hours > 0
        ? `${hours}h ${minutes}m ${seconds}s`
        : `${minutes}m ${seconds}s`;

  return { status: "ok", uptime };
}

app.get("/", (_req, res) => res.json(healthPayload()));
app.get("/api", (_req, res) => res.json(healthPayload()));
app.get("/api/health", (_req, res) => res.json(healthPayload()));

// Global error handler — never leak internals
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);

  // Multer file size error
  if (err.code === "LIMIT_FILE_SIZE") {
    res.status(413).json({
      error: `This file is too large. The maximum upload size is ${ANALYSIS.MAX_FILE_SIZE_MB} MB.`,
      details:
        "Large PDFs are often inflated by uncompressed images. To reduce file size: (1) In Adobe Acrobat, use File → Save As Other → Reduced Size PDF; (2) Use File → Save As Other → Optimized PDF to downsample images; (3) Split the document into smaller sections (File → Organize Pages → Split) and analyze each part separately.",
    });
    return;
  }

  const status = err.status || 500;
  res.status(status).json({
    error: status === 500 ? "Internal server error" : err.message,
  });
});

const server = app.listen(PORT, () => {
  console.log(`[API] Running on http://localhost:${PORT}`);
  console.log(`[API] Environment: ${process.env.NODE_ENV || "development"}`);
});

// Process-level safety nets. An uncaught exception leaves process state
// unknown, so stop accepting requests and exit after allowing a short drain.
process.on("unhandledRejection", (reason) => {
  console.error("[API] Unhandled rejection:", reason);
});
process.on("uncaughtException", (err) => {
  console.error("[API] Uncaught exception:", err);
  process.exitCode = 1;
  server.close(() => process.exit(1));
  setTimeout(() => process.exit(1), 5000).unref();
});
