/**
 * SSRF-hardened HTTP fetch for URL-based PDF auditing.
 *
 * Every redirect hop is revalidated, DNS is pinned to the actual connection,
 * private/reserved destinations are rejected, and response bodies are capped.
 */
import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { URL } from "node:url";

const MAX_REDIRECTS = 3;
const DEFAULT_TIMEOUT_MS = 30_000;

export interface SafeFetchResult {
  ok: boolean;
  status: number;
  statusText: string;
  buffer: Buffer;
  finalUrl: string;
  resolvedIp: string;
}

export class SafeFetchError extends Error {
  readonly code: SafeFetchErrorCode;
  constructor(code: SafeFetchErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export type SafeFetchErrorCode =
  | "malformed_url"
  | "private_ip"
  | "dns_failed"
  | "redirect_loop"
  | "redirect_invalid"
  | "too_many_redirects"
  | "timeout"
  | "network_error"
  | "oversized";

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxBytes: number;
  validateUrl: (url: URL) => void;
}

function isPrivateIPv4(ip: string): boolean {
  if (isIP(ip) !== 4) return false;
  const parts = ip.split(".").map(Number);
  const [a, b, c] = parts;

  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b !== undefined && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 0) return true; // IETF protocol assignments
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 192 && b === 88 && c === 99) return true; // deprecated 6to4 relay
  if (a === 198 && b !== undefined && b >= 18 && b <= 19) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // documentation
  if (a === 203 && b === 0 && c === 113) return true; // documentation
  if (a === 100 && b !== undefined && b >= 64 && b <= 127) return true; // carrier-grade NAT
  if (a >= 224) return true; // multicast and reserved
  return false;
}

function isPrivateIPv6(ip: string): boolean {
  const unbracketed = ip.replace(/^\[/, "").replace(/\]$/, "");
  if (isIP(unbracketed) !== 6) return false;
  const lower = unbracketed.toLowerCase();

  if (lower === "::1" || lower === "::" || lower === "::0") return true;
  const v4MappedMatch = lower.match(/^::ffff:([0-9a-f.:]+)$/i);
  if (v4MappedMatch) {
    const inner = v4MappedMatch[1];
    if (inner && isIP(inner) === 4 && isPrivateIPv4(inner)) return true;
    if (inner && /^[0-9a-f]{1,4}:[0-9a-f]{1,4}$/i.test(inner)) {
      const [hi, lo] = inner.split(":");
      if (hi && lo) {
        const dotted = [
          parseInt(hi.slice(0, 2) || "0", 16),
          parseInt(hi.slice(2) || "0", 16),
          parseInt(lo.slice(0, 2) || "0", 16),
          parseInt(lo.slice(2) || "0", 16),
        ].join(".");
        if (isPrivateIPv4(dotted)) return true;
      }
    }
  }
  if (/^f[cd]/i.test(lower)) return true; // unique local fc00::/7
  if (/^fe[89ab]/i.test(lower)) return true; // link-local fe80::/10
  if (lower.startsWith("ff")) return true; // multicast ff00::/8
  if (lower.startsWith("2001:db8:")) return true; // documentation 2001:db8::/32
  if (lower.startsWith("2002:")) return true; // 6to4 may encode non-public IPv4
  return false;
}

export function isPrivateIP(ip: string): boolean {
  return isPrivateIPv4(ip) || isPrivateIPv6(ip);
}

/**
 * Resolve and pin a public address. If DNS returns a mixed public/private
 * answer set, reject the hostname rather than selecting whichever answer
 * happens to be first. This avoids resolver-order-dependent SSRF behavior.
 */
export async function resolvePublicIp(hostname: string): Promise<string> {
  const unbracketed = hostname.replace(/^\[/, "").replace(/\]$/, "");
  if (isIP(unbracketed)) {
    if (isPrivateIP(unbracketed)) {
      throw new SafeFetchError(
        "private_ip",
        `Resolved IP '${unbracketed}' is in a private/reserved range`,
      );
    }
    return unbracketed;
  }

  let results: Array<{ address: string; family: number }>;
  try {
    results = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch (err: any) {
    throw new SafeFetchError(
      "dns_failed",
      `DNS lookup failed for '${hostname}': ${err?.code ?? err?.message ?? "unknown"}`,
    );
  }

  if (results.length === 0) {
    throw new SafeFetchError("dns_failed", `DNS lookup returned no addresses for '${hostname}'`);
  }
  const blocked = results.find(({ address }) => isPrivateIP(address));
  if (blocked) {
    throw new SafeFetchError(
      "private_ip",
      `'${hostname}' has a private/reserved DNS answer '${blocked.address}'. This is blocked to prevent SSRF.`,
    );
  }
  return results[0]!.address;
}

async function singleHop(
  url: URL,
  resolvedIp: string,
  timeoutMs: number,
  maxBytes: number,
): Promise<{
  status: number;
  statusText: string;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}> {
  const isHttps = url.protocol === "https:";
  const port = url.port ? Number(url.port) : isHttps ? 443 : 80;
  const options: https.RequestOptions = {
    host: resolvedIp,
    port,
    path: url.pathname + url.search,
    method: "GET",
    headers: {
      host: url.host,
      "user-agent": "AccessForge/1.x (document accessibility audit)",
      accept: "application/pdf,*/*;q=0.8",
    },
    timeout: timeoutMs,
    servername: url.hostname,
  };

  return new Promise((resolve, reject) => {
    const reqFn = isHttps ? https.request : http.request;
    const req = reqFn(options, (res) => {
      const chunks: Buffer[] = [];
      let total = 0;
      res.on("data", (chunk: Buffer) => {
        total += chunk.length;
        if (total > maxBytes) {
          req.destroy(
            new SafeFetchError("oversized", `Response exceeded ${maxBytes} byte cap during transfer`),
          );
          return;
        }
        chunks.push(chunk);
      });
      res.on("end", () => {
        resolve({
          status: res.statusCode ?? 0,
          statusText: res.statusMessage ?? "",
          headers: res.headers,
          body: Buffer.concat(chunks),
        });
      });
      res.on("error", (err) => reject(new SafeFetchError("network_error", err.message)));
    });
    req.on("timeout", () => {
      req.destroy(new SafeFetchError("timeout", `Request exceeded ${timeoutMs}ms`));
    });
    req.on("error", (err: any) => {
      if (err instanceof SafeFetchError) reject(err);
      else reject(new SafeFetchError("network_error", err?.message ?? String(err)));
    });
    req.end();
  });
}

export async function safeFetch(
  initialUrl: string,
  opts: SafeFetchOptions,
): Promise<SafeFetchResult> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const visited = new Set<string>();
  let currentUrl: URL;
  try {
    currentUrl = new URL(initialUrl);
  } catch {
    throw new SafeFetchError("malformed_url", `Cannot parse URL: ${initialUrl}`);
  }
  if (currentUrl.protocol !== "http:" && currentUrl.protocol !== "https:") {
    throw new SafeFetchError(
      "malformed_url",
      `Only http/https URLs are supported; got '${currentUrl.protocol}'`,
    );
  }

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const urlKey = currentUrl.toString();
    if (visited.has(urlKey)) {
      throw new SafeFetchError("redirect_loop", `Redirect loop detected at ${urlKey}`);
    }
    visited.add(urlKey);
    opts.validateUrl(currentUrl);
    const resolvedIp = await resolvePublicIp(currentUrl.hostname);
    const resp = await singleHop(currentUrl, resolvedIp, timeoutMs, opts.maxBytes);

    if (resp.status >= 300 && resp.status < 400 && resp.headers.location) {
      if (hop >= MAX_REDIRECTS) {
        throw new SafeFetchError("too_many_redirects", `Exceeded ${MAX_REDIRECTS} redirects`);
      }
      let nextUrl: URL;
      try {
        nextUrl = new URL(resp.headers.location, currentUrl);
      } catch {
        throw new SafeFetchError(
          "redirect_invalid",
          `Redirect Location header is malformed: '${resp.headers.location}'`,
        );
      }
      if (nextUrl.protocol !== "http:" && nextUrl.protocol !== "https:") {
        throw new SafeFetchError(
          "redirect_invalid",
          `Redirect target uses disallowed scheme '${nextUrl.protocol}'`,
        );
      }
      currentUrl = nextUrl;
      continue;
    }

    return {
      ok: resp.status >= 200 && resp.status < 300,
      status: resp.status,
      statusText: resp.statusText,
      buffer: resp.body,
      finalUrl: currentUrl.toString(),
      resolvedIp,
    };
  }

  throw new SafeFetchError("too_many_redirects", `Exceeded ${MAX_REDIRECTS} redirects`);
}
