/**
 * Regression tests for the SSRF guard's IP classifier and literal handling.
 */
import { describe, it, expect } from "vitest";
import { isPrivateIP, resolvePublicIp, SafeFetchError } from "../services/safeFetch.js";

describe("isPrivateIP — public addresses pass through", () => {
  it.each(["8.8.8.8", "1.1.1.1", "93.184.216.34", "2606:2800:220:1:248:1893:25c8:1946"])(
    "treats %s as public",
    (ip) => expect(isPrivateIP(ip)).toBe(false),
  );
});

describe("isPrivateIP — IPv4 private and non-global ranges", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "192.168.1.1",
    "172.16.0.1",
    "169.254.169.254",
    "0.0.0.0",
    "100.64.0.1",
    "100.127.255.254",
    "192.0.2.1",
    "192.88.99.1",
    "198.18.0.1",
    "198.51.100.1",
    "203.0.113.1",
    "224.0.0.1",
    "240.0.0.1",
  ])("blocks %s", (ip) => expect(isPrivateIP(ip)).toBe(true));
});

describe("isPrivateIP — IPv6 literals (bracketed and bare)", () => {
  it.each(["::1", "[::1]", "fe80::1", "[fe80::1]", "fc00::1", "[fc00::1]", "::"])(
    "blocks IPv6 private/loopback/link-local %s",
    (ip) => expect(isPrivateIP(ip)).toBe(true),
  );

  it.each([
    "::ffff:127.0.0.1",
    "[::ffff:127.0.0.1]",
    "::ffff:7f00:1",
    "[::ffff:7f00:1]",
    "::ffff:169.254.169.254",
    "[::ffff:a9fe:a9fe]",
    "::ffff:10.0.0.1",
  ])("blocks IPv4-mapped-IPv6 form %s", (ip) => expect(isPrivateIP(ip)).toBe(true));

  it.each(["2001:db8::1", "2002:7f00:1::1"])("blocks non-public IPv6 range %s", (ip) =>
    expect(isPrivateIP(ip)).toBe(true),
  );

  it("treats a public IPv4-mapped address as public", () => {
    expect(isPrivateIP("::ffff:8.8.8.8")).toBe(false);
    expect(isPrivateIP("[::ffff:8.8.8.8]")).toBe(false);
  });
});

describe("resolvePublicIp", () => {
  it("rejects bracketed IPv6 loopback literals without attempting DNS", async () => {
    await expect(resolvePublicIp("[::1]")).rejects.toMatchObject({
      code: "private_ip",
    } satisfies Partial<SafeFetchError>);
  });
});
