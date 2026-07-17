/**
 * Package-local runtime bridge for the repository-wide audit configuration.
 *
 * Node package import targets must stay inside the package. This bridge keeps
 * `#config` valid while the canonical configuration remains at the repository
 * root.
 */
export * from "../../../audit.config.ts";
