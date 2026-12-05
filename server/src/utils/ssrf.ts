import dns from "node:dns/promises";
import net from "node:net";
import { Agent, fetch as undiciFetch, type RequestInit as UndiciRequestInit } from "undici";

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata.google.internal",
  "metadata",
]);

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark 198.18.0.0/15
  if (a >= 224) return true; // multicast/reserved
  return false;
}

/**
 * Parses any valid IPv6 address (compressed `::`, leading zeros, or trailing dotted IPv4)
 * into exactly 8 16-bit integer hextets.
 */
function parseIpv6Hextets(ip: string): number[] | null {
  let addr = ip.toLowerCase();
  const lastColon = addr.lastIndexOf(":");
  if (lastColon !== -1 && addr.slice(lastColon + 1).includes(".")) {
    const v4Part = addr.slice(lastColon + 1);
    const octets = v4Part.split(".").map(Number);
    if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return null;
    }
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    addr = `${addr.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = addr.split("::");
  if (halves.length > 2) return null;

  const parseSide = (side: string): number[] | null => {
    if (!side) return [];
    const groups = side.split(":");
    const nums: number[] = [];
    for (const g of groups) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
      nums.push(parseInt(g, 16));
    }
    return nums;
  };

  if (halves.length === 1) {
    const groups = parseSide(halves[0]);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseSide(halves[0]);
  const right = parseSide(halves[1]);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;

  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

function hextetsToIpv4(hi: number, lo: number): string {
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

export function isBlockedIp(ip: string): boolean {
  const cleaned = ip.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  const ipVersion = net.isIP(cleaned);
  if (ipVersion === 4) {
    return isBlockedIpv4(cleaned);
  }
  if (ipVersion === 6) {
    const h = parseIpv6Hextets(cleaned);
    if (!h) return true;

    const firstSixZero = h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0;
    // Unspecified (::) and loopback (::1)
    if (firstSixZero && h[6] === 0 && (h[7] === 0 || h[7] === 1)) {
      return true;
    }
    // IPv4-compatible (::xxxx:yyyy)
    if (firstSixZero) {
      return isBlockedIpv4(hextetsToIpv4(h[6], h[7]));
    }
    // IPv4-mapped (::ffff:xxxx:yyyy)
    if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0xffff) {
      return isBlockedIpv4(hextetsToIpv4(h[6], h[7]));
    }
    // NAT64 (64:ff9b::/96)
    if (h[0] === 0x0064 && h[1] === 0xff9b && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) {
      return true;
    }
    // 6to4 (2002::/16)
    if (h[0] === 0x2002) {
      return true;
    }
    // Unique-local (fc00::/7)
    if ((h[0] & 0xfe00) === 0xfc00) {
      return true;
    }
    // Link-local (fe80::/10)
    if ((h[0] & 0xffc0) === 0xfe80) {
      return true;
    }
    // Multicast (ff00::/8)
    if ((h[0] & 0xff00) === 0xff00) {
      return true;
    }
    return false;
  }
  return true;
}

export class SsrfBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SsrfBlockedError";
  }
}

/**
 * Validates that a URL is public HTTP/HTTPS and returns the parsed URL plus a pinned safe public IP.
 */
export async function assertSafePublicUrl(
  rawUrl: string
): Promise<{ url: URL; pinnedIp: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SsrfBlockedError("Invalid URL format");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new SsrfBlockedError(`Unsupported protocol: ${parsed.protocol}`);
  }

  if (parsed.username || parsed.password) {
    throw new SsrfBlockedError("URLs with embedded credentials are not allowed");
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!hostname) {
    throw new SsrfBlockedError("Missing hostname");
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".localhost")
  ) {
    throw new SsrfBlockedError(`Blocked internal hostname: ${hostname}`);
  }

  const strippedIp = hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(strippedIp) !== 0) {
    if (isBlockedIp(strippedIp)) {
      throw new SsrfBlockedError(`Blocked private or loopback IP: ${strippedIp}`);
    }
    return { url: parsed, pinnedIp: strippedIp };
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(hostname, { all: true });
  } catch {
    throw new SsrfBlockedError(`DNS resolution failed for ${hostname}`);
  }

  if (records.length === 0) {
    throw new SsrfBlockedError(`Could not resolve hostname: ${hostname}`);
  }

  for (const record of records) {
    if (isBlockedIp(record.address)) {
      throw new SsrfBlockedError(`Hostname resolves to private IP: ${record.address}`);
    }
  }

  const preferred = records.find((r) => r.family === 4) ?? records[0];
  return { url: parsed, pinnedIp: preferred.address };
}

function createPinnedDispatcher(expectedHostname: string, pinnedIp: string): Agent {
  const family = net.isIP(pinnedIp) === 6 ? 6 : 4;
  return new Agent({
    keepAliveTimeout: 500,
    keepAliveMaxTimeout: 500,
    connect: {
      lookup: (reqHostname, opts, cb) => {
        if (reqHostname.toLowerCase().replace(/\.$/, "") !== expectedHostname) {
          cb(new SsrfBlockedError(`Unexpected DNS lookup for ${reqHostname}`), "", 4);
          return;
        }
        if ((opts as { all?: boolean } | undefined)?.all) {
          (cb as unknown as (err: null, addrs: Array<{ address: string; family: number }>) => void)(
            null,
            [{ address: pinnedIp, family }]
          );
        } else {
          cb(null, pinnedIp, family);
        }
      },
    },
  });
}

/**
 * Fetches a public URL while pinning the DNS-validated IP and re-validating every redirect target.
 */
export async function safeFetchPublicUrl(
  rawUrl: string,
  init: Omit<UndiciRequestInit, "dispatcher" | "redirect" | "signal"> = {},
  timeoutMs = 6_000,
  maxRedirects = 5
): Promise<{
  response: Awaited<ReturnType<typeof undiciFetch>>;
  finalUrl: string;
  close: () => Promise<void>;
}> {
  let target = await assertSafePublicUrl(rawUrl);

  for (let i = 0; i <= maxRedirects; i++) {
    const expectedHost = target.url.hostname.toLowerCase().replace(/\.$/, "");
    const dispatcher = createPinnedDispatcher(expectedHost, target.pinnedIp);

    try {
      const response = await undiciFetch(target.url.toString(), {
        ...init,
        dispatcher,
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        await response.body?.cancel().catch(() => {});
        await dispatcher.close().catch(() => {});
        if (!location) {
          throw new Error("Redirect missing Location header");
        }
        const nextUrl = new URL(location, target.url).toString();
        target = await assertSafePublicUrl(nextUrl);
        continue;
      }

      return {
        response,
        finalUrl: target.url.toString(),
        close: () => dispatcher.close().catch(() => {}),
      };
    } catch (err) {
      await dispatcher.close().catch(() => {});
      throw err;
    }
  }

  throw new Error("Too many redirects");
}
