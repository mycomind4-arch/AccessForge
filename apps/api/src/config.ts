/**
 * Package-local runtime bridge for the repository-wide audit configuration.
 *
 * Node package import targets must stay inside the package. Keeping this file
 * inside apps/api lets `#config` remain a stable specifier while the canonical
 * configuration continues to live at the repository root.
 */
export * from "../../../audit.config.ts";
