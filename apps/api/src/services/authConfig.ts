/**
 * Fail-closed startup validation for production access and auth secrets.
 *
 * When login is enabled, the JWT signing secret gates every session. If it
 * is unset or still the in-repo dev default, session cookies are forgeable
 * from the public source tree.
 */
const JWT_DEV_DEFAULT = "dev-secret-do-not-use-in-production";

export function checkAuthConfig(requireLogin: boolean): string | null {
  if (!requireLogin) return null;
  const secret = process.env.JWT_SECRET;
  if (!secret || secret === JWT_DEV_DEFAULT) {
    return (
      "JWT_SECRET must be set to a strong, non-default value when login is " +
      "enabled (AUTH_REQUIRE_LOGIN=true). It is currently " +
      (secret ? "the insecure in-repo dev default" : "unset") +
      ", which would let anyone forge session cookies. Set JWT_SECRET in the " +
      "environment and restart."
    );
  }
  return null;
}

/**
 * Production must never silently start with the public, anonymous API mode.
 * Operators may explicitly opt into anonymous requests only when a separate
 * trusted access layer (for example, an identity-aware reverse proxy or
 * private network) protects the service. This keeps the documented
 * single-tenant/operator pilot possible without making it the default.
 */
export function checkProductionAccessConfig(options: {
  nodeEnv?: string;
  requireLogin: boolean;
  allowAnonymousAccess: boolean;
}): string | null {
  if (
    options.nodeEnv === "production" &&
    !options.requireLogin &&
    !options.allowAnonymousAccess
  ) {
    return (
      "Production startup refused: AUTH_REQUIRE_LOGIN is false. Either enable " +
      "application login, or explicitly set ALLOW_ANONYMOUS_ACCESS=true only " +
      "when a trusted upstream access-control layer protects this single-tenant service."
    );
  }
  return null;
}
