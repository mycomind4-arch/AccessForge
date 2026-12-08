/**
 * Startup fail-closed checks for session secrets and production access mode.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { checkAuthConfig, checkProductionAccessConfig } from "../services/authConfig.js";

const DEV_DEFAULT = "dev-secret-do-not-use-in-production";

describe("checkAuthConfig", () => {
  const orig = process.env.JWT_SECRET;
  beforeEach(() => {
    delete process.env.JWT_SECRET;
  });
  afterEach(() => {
    if (orig === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = orig;
  });

  it("returns an error when login is required but JWT_SECRET is unset", () => {
    delete process.env.JWT_SECRET;
    expect(checkAuthConfig(true)).toMatch(/JWT_SECRET/);
  });

  it("returns an error when login is required but JWT_SECRET is the dev default", () => {
    process.env.JWT_SECRET = DEV_DEFAULT;
    expect(checkAuthConfig(true)).toMatch(/JWT_SECRET/);
  });

  it("passes (null) when login is required and a real secret is set", () => {
    process.env.JWT_SECRET = "a-real-long-random-production-secret-value";
    expect(checkAuthConfig(true)).toBeNull();
  });

  it("passes (null) when login is disabled regardless of secret", () => {
    delete process.env.JWT_SECRET;
    expect(checkAuthConfig(false)).toBeNull();
  });
});

describe("checkProductionAccessConfig", () => {
  const base = {
    nodeEnv: "production",
    requireLogin: false,
    allowAnonymousAccess: false,
  };

  it("refuses production anonymous mode unless explicitly enabled", () => {
    expect(checkProductionAccessConfig(base)).toMatch(/ALLOW_ANONYMOUS_ACCESS=true/);
  });

  it("allows production login mode without anonymous opt-in", () => {
    expect(checkProductionAccessConfig({ ...base, requireLogin: true })).toBeNull();
  });

  it("allows explicitly protected single-tenant anonymous mode", () => {
    expect(checkProductionAccessConfig({ ...base, allowAnonymousAccess: true })).toBeNull();
  });

  it("does not change development startup behavior", () => {
    expect(checkProductionAccessConfig({ ...base, nodeEnv: "development" })).toBeNull();
  });
});
