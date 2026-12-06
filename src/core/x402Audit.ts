// Pure fetch, zero-dependency, SSRF-guarded x402 endpoint compliance auditor for Cloudflare Workers & Node.

export type AuditGrade = "A" | "B" | "C" | "D" | "F";
export type AuditCheckId = "well_known_x402" | "openapi_spec" | "llms_txt" | "payment_402_challenge";
export type AuditCheckStatus = "pass" | "warn" | "fail" | "skip";
export type AuditSeverity = "critical" | "high" | "medium" | "low";

export interface AuditOptions {
  url: string;
  paid_path?: string;
  timeout_ms?: number;
}

export interface AuditCheck {
  id: AuditCheckId;
  name: string;
  url: string | null;
  status: AuditCheckStatus;
  http_status: number | null;
  points: number;
  max_points: number;
  summary: string;
  details: Record<string, unknown>;
}

export interface AuditIssue {
  severity: AuditSeverity;
  check_id: AuditCheckId;
  code: string;
  message: string;
}

export interface X402AuditResult {
  url: string;
  score: number;
  grade: AuditGrade;
  x402_version: number | null;
  checks: AuditCheck[];
  issues: AuditIssue[];
  recommendations: string[];
}

const DEFAULT_TIMEOUT_MS = 8_000;
const MAX_BODY_CHARS = 200_000;
const USER_AGENT = "cf-x402-mcp/0.4 (+x402_endpoint_audit)";

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata",
  "metadata.google.internal",
]);

const PLACEHOLDER_ADDRESSES = new Set([
  "0x000000000000000000000000000000000000dead",
  "0x0000000000000000000000000000000000000000",
]);

const HTTP_METHODS = ["post", "get", "put", "patch", "delete"] as const;

function isPrivateIpv4Octets(a: number, b: number, c: number, d: number): boolean {
  if (![a, b, c, d].every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) return true;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // 192.0.0.0/24, TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a >= 224) return true; // 224.0.0.0/4 multicast & 240.0.0.0/4 reserved
  return false;
}

function isPrivateOrLocalHost(rawHostname: string): boolean {
  const host = rawHostname.toLowerCase().replace(/\.+$/, "");
  if (!host) return true;

  const bare = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  if (BLOCKED_HOSTNAMES.has(bare)) return true;
  if (bare.endsWith(".localhost") || bare.endsWith(".local") || bare.endsWith(".internal")) return true;

  const ipv4 = bare.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    return isPrivateIpv4Octets(Number(ipv4[1]), Number(ipv4[2]), Number(ipv4[3]), Number(ipv4[4]));
  }

  if (bare.includes(":")) {
    const v6 = bare.split("%")[0];
    // Loopback (::1) and unspecified (::)
    if (v6 === "::1" || v6 === "::" || /^0+(:0+)*(:0*1)?$/.test(v6)) return true;
    // IPv4-mapped IPv6 dotted form (e.g., ::ffff:127.0.0.1)
    const mappedDot = v6.match(/^(?:0*:)*:ffff:(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (mappedDot) {
      return isPrivateIpv4Octets(Number(mappedDot[1]), Number(mappedDot[2]), Number(mappedDot[3]), Number(mappedDot[4]));
    }
    // IPv4-mapped IPv6 canonical hex form (e.g., ::ffff:7f00:1 produced by WHATWG URL)
    const mappedHex = v6.match(/^(?:0*:)*:ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (mappedHex) {
      const hi = parseInt(mappedHex[1], 16);
      const lo = parseInt(mappedHex[2], 16);
      return isPrivateIpv4Octets((hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff);
    }
    // Unique local fc00::/7 (fc00..fdff)
    if (/^f[cd][0-9a-f]{2}:/.test(v6)) return true;
    // Link-local fe80::/10 (fe80..febf)
    if (/^fe[89ab][0-9a-f]:/.test(v6)) return true;
    // Multicast ff00::/8
    if (/^ff[0-9a-f]{2}:/.test(v6)) return true;
    // 6to4 embedding private IPv4 (2002:xxxx:xxxx::)
    const sixToFour = v6.match(/^2002:([0-9a-f]{1,4}):([0-9a-f]{1,4})(?::|$)/);
    if (sixToFour) {
      const hi = parseInt(sixToFour[1], 16);
      const lo = parseInt(sixToFour[2], 16);
      if (isPrivateIpv4Octets((hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff)) return true;
    }
    // Deprecated IPv4-compatible ::xxxx:xxxx
    const compatHex = v6.match(/^::([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (compatHex) {
      const hi = parseInt(compatHex[1], 16);
      const lo = parseInt(compatHex[2], 16);
      if (isPrivateIpv4Octets((hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff)) return true;
    }
  }

  return false;
}

/** Validates that a target URL is a safe public HTTPS URL (strict SSRF guard). */
export function assertSafeAuditUrl(raw: string): URL {
  if (!raw || typeof raw !== "string") throw new Error("url is required");
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new Error("invalid url");
  }
  if (u.protocol !== "https:") throw new Error("only https:// urls are allowed");
  if (u.username || u.password) throw new Error("url credentials are not allowed");
  if (!u.hostname || isPrivateOrLocalHost(u.hostname)) {
    throw new Error("private or local host blocked");
  }
  return u;
}

function scoreToGrade(score: number): AuditGrade {
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 70) return "C";
  if (score >= 60) return "D";
  return "F";
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isValidPayToAddress(addr: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(addr) || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr);
}

function resolvePaidTarget(origin: string, rawPath: string): { url: string; path: string } {
  const trimmed = rawPath.trim();
  const candidate = /^https?:\/\//i.test(trimmed) || trimmed.startsWith("//")
    ? new URL(trimmed, origin)
    : new URL(trimmed.startsWith("/") ? trimmed : `/${trimmed}`, origin);
  assertSafeAuditUrl(candidate.toString());
  if (candidate.origin !== origin) {
    throw new Error("paid_path must stay on the same origin as url");
  }
  return { url: candidate.toString(), path: candidate.pathname + candidate.search };
}

function parseResourceEntry(entry: unknown, origin: string): { method: "GET" | "POST"; path: string } | null {
  if (typeof entry === "string") {
    const trimmed = entry.trim();
    const m = trimmed.match(/^(GET|POST)\s+(.+)$/i);
    const method: "GET" | "POST" = m && m[1].toUpperCase() === "GET" ? "GET" : "POST";
    const rawTarget = m ? m[2].trim() : trimmed;
    try {
      const resolved = resolvePaidTarget(origin, rawTarget);
      if (isDiscoveryPath(resolved.path)) return null;
      return { method, path: resolved.path };
    } catch {
      return null;
    }
  }
  if (isPlainObject(entry)) {
    const rawPath = typeof entry.path === "string"
      ? entry.path
      : (typeof entry.url === "string" ? entry.url : (typeof entry.endpoint === "string" ? entry.endpoint : ""));
    if (!rawPath) return null;
    const methodStr = typeof entry.method === "string" ? entry.method.toUpperCase() : "POST";
    const method: "GET" | "POST" = methodStr === "GET" ? "GET" : "POST";
    try {
      const resolved = resolvePaidTarget(origin, rawPath);
      if (isDiscoveryPath(resolved.path)) return null;
      return { method, path: resolved.path };
    } catch {
      return null;
    }
  }
  return null;
}

function isDiscoveryPath(pathname: string): boolean {
  const base = pathname.split("?")[0];
  return base === "/" || base === "/health" || base === "/.well-known/x402" || base === "/openapi.json" || base === "/llms.txt";
}

interface SafeFetchResult {
  res: Response | null;
  text: string;
  error: string | null;
}

async function safeFetch(
  targetUrl: string,
  init: RequestInit,
  fetcher: typeof fetch,
  timeoutMs: number,
): Promise<SafeFetchResult> {
  assertSafeAuditUrl(targetUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let res = await fetcher(targetUrl, {
      ...init,
      redirect: "manual",
      signal: controller.signal,
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (loc) {
        const nextUrl = new URL(loc, targetUrl).toString();
        assertSafeAuditUrl(nextUrl);
        res = await fetcher(nextUrl, {
          ...init,
          redirect: "manual",
          signal: controller.signal,
        });
      }
    }
    const text = (await res.text()).slice(0, MAX_BODY_CHARS);
    return { res, text, error: null };
  } catch (err) {
    return { res: null, text: "", error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}

interface WellKnownOutcome {
  check: AuditCheck;
  issues: AuditIssue[];
  recommendations: string[];
  x402Version: number | null;
  discoveredPaidTarget: { method: "GET" | "POST"; path: string } | null;
}

async function probeWellKnown(origin: string, fetcher: typeof fetch, timeoutMs: number): Promise<WellKnownOutcome> {
  const targetUrl = `${origin}/.well-known/x402`;
  const issues: AuditIssue[] = [];
  const recommendations: string[] = [];
  const fetched = await safeFetch(
    targetUrl,
    { method: "GET", headers: { accept: "application/json", "user-agent": USER_AGENT } },
    fetcher,
    timeoutMs,
  );

  if (!fetched.res) {
    issues.push({
      severity: "high",
      check_id: "well_known_x402",
      code: "well_known_unreachable",
      message: `Failed to fetch /.well-known/x402: ${fetched.error || "network error"}`,
    });
    recommendations.push("Serve a valid x402 v2 discovery manifest at GET /.well-known/x402 with x402Version, network, asset, and payTo.");
    return {
      check: {
        id: "well_known_x402",
        name: "Discovery Manifest (/.well-known/x402)",
        url: targetUrl,
        status: "fail",
        http_status: null,
        points: 0,
        max_points: 30,
        summary: `Unreachable (${fetched.error || "network error"})`,
        details: { error: fetched.error },
      },
      issues,
      recommendations,
      x402Version: null,
      discoveredPaidTarget: null,
    };
  }

  if (!fetched.res.ok) {
    issues.push({
      severity: "high",
      check_id: "well_known_x402",
      code: "well_known_missing",
      message: `GET /.well-known/x402 returned HTTP ${fetched.res.status}.`,
    });
    recommendations.push("Expose GET /.well-known/x402 returning HTTP 200 JSON with x402Version, network, asset, and payTo.");
    return {
      check: {
        id: "well_known_x402",
        name: "Discovery Manifest (/.well-known/x402)",
        url: targetUrl,
        status: "fail",
        http_status: fetched.res.status,
        points: 0,
        max_points: 30,
        summary: `Missing or error (HTTP ${fetched.res.status})`,
        details: {},
      },
      issues,
      recommendations,
      x402Version: null,
      discoveredPaidTarget: null,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(fetched.text);
  } catch {
    issues.push({
      severity: "high",
      check_id: "well_known_x402",
      code: "well_known_invalid_json",
      message: "GET /.well-known/x402 did not return valid JSON.",
    });
    recommendations.push("Return valid JSON with Content-Type: application/json from GET /.well-known/x402.");
    return {
      check: {
        id: "well_known_x402",
        name: "Discovery Manifest (/.well-known/x402)",
        url: targetUrl,
        status: "fail",
        http_status: fetched.res.status,
        points: 0,
        max_points: 30,
        summary: "Invalid JSON payload",
        details: {},
      },
      issues,
      recommendations,
      x402Version: null,
      discoveredPaidTarget: null,
    };
  }

  if (!isPlainObject(parsed)) {
    issues.push({
      severity: "high",
      check_id: "well_known_x402",
      code: "well_known_not_object",
      message: "GET /.well-known/x402 JSON root must be an object.",
    });
    recommendations.push("Return a JSON object at GET /.well-known/x402 containing x402Version, network, asset, and payTo.");
    return {
      check: {
        id: "well_known_x402",
        name: "Discovery Manifest (/.well-known/x402)",
        url: targetUrl,
        status: "fail",
        http_status: fetched.res.status,
        points: 0,
        max_points: 30,
        summary: "Manifest root is not a JSON object",
        details: {},
      },
      issues,
      recommendations,
      x402Version: null,
      discoveredPaidTarget: null,
    };
  }

  let points = 8; // HTTP 200 + valid JSON object
  const firstAccept = Array.isArray(parsed.accepts) && isPlainObject(parsed.accepts[0]) ? parsed.accepts[0] : null;

  const rawX402Version = typeof parsed.x402Version === "number" ? parsed.x402Version : null;
  const rawLegacyVersion = typeof parsed.version === "number" ? parsed.version : null;
  const detectedVersion = rawX402Version ?? rawLegacyVersion;

  if (rawX402Version === 2) {
    points += 5;
  } else if (rawX402Version !== null && rawX402Version >= 1) {
    points += 3;
    issues.push({
      severity: "medium",
      check_id: "well_known_x402",
      code: "legacy_x402_version",
      message: `Manifest declares x402Version ${rawX402Version}; x402 v2 is recommended.`,
    });
    recommendations.push("Upgrade /.well-known/x402 and 402 challenges to x402Version: 2.");
  } else if (rawLegacyVersion !== null) {
    points += 2;
    issues.push({
      severity: "medium",
      check_id: "well_known_x402",
      code: "nonstandard_version_key",
      message: "Manifest uses `version` instead of `x402Version`.",
    });
    recommendations.push("Include explicit `x402Version: 2` in /.well-known/x402.");
  } else {
    issues.push({
      severity: "high",
      check_id: "well_known_x402",
      code: "missing_x402_version",
      message: "Manifest is missing numeric `x402Version`.",
    });
    recommendations.push("Add `x402Version: 2` to /.well-known/x402.");
  }

  const network = typeof parsed.network === "string" && parsed.network.trim()
    ? parsed.network.trim()
    : (firstAccept && typeof firstAccept.network === "string" && firstAccept.network.trim() ? firstAccept.network.trim() : null);
  if (network) {
    points += 5;
  } else {
    issues.push({
      severity: "high",
      check_id: "well_known_x402",
      code: "missing_network",
      message: "Manifest is missing `network` (e.g. eip155:8453 or solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp).",
    });
    recommendations.push("Set CAIP-2 `network` (e.g. eip155:8453) in /.well-known/x402.");
  }

  const asset = typeof parsed.asset === "string" && parsed.asset.trim()
    ? parsed.asset.trim()
    : (firstAccept && typeof firstAccept.asset === "string" && firstAccept.asset.trim() ? firstAccept.asset.trim() : null);
  if (asset) {
    points += 5;
  } else {
    issues.push({
      severity: "high",
      check_id: "well_known_x402",
      code: "missing_asset",
      message: "Manifest is missing settlement `asset` token address.",
    });
    recommendations.push("Set settlement `asset` (e.g. Base USDC 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913) in /.well-known/x402.");
  }

  const payTo = typeof parsed.payTo === "string" && parsed.payTo.trim()
    ? parsed.payTo.trim()
    : (firstAccept && typeof firstAccept.payTo === "string" && firstAccept.payTo.trim() ? firstAccept.payTo.trim() : null);
  if (payTo) {
    if (PLACEHOLDER_ADDRESSES.has(payTo.toLowerCase())) {
      points += 2;
      issues.push({
        severity: "medium",
        check_id: "well_known_x402",
        code: "placeholder_pay_to",
        message: "Manifest `payTo` is set to a placeholder/burn address.",
      });
      recommendations.push("Replace placeholder `payTo` with your real public EVM or Solana recipient address.");
    } else if (isValidPayToAddress(payTo)) {
      points += 7;
    } else {
      points += 2;
      issues.push({
        severity: "medium",
        check_id: "well_known_x402",
        code: "invalid_pay_to_format",
        message: "Manifest `payTo` is not a valid EVM (0x...) or Solana base58 address.",
      });
      recommendations.push("Use a valid checksum/hex EVM address or base58 Solana address for `payTo`.");
    }
  } else {
    issues.push({
      severity: "high",
      check_id: "well_known_x402",
      code: "missing_pay_to",
      message: "Manifest is missing recipient `payTo` address.",
    });
    recommendations.push("Include your public `payTo` wallet address in /.well-known/x402.");
  }

  let discoveredPaidTarget: { method: "GET" | "POST"; path: string } | null = null;
  const candidateLists = [parsed.resources, parsed.endpoints];
  for (const list of candidateLists) {
    if (Array.isArray(list)) {
      for (const item of list) {
        const parsedTarget = parseResourceEntry(item, origin);
        if (parsedTarget) {
          discoveredPaidTarget = parsedTarget;
          break;
        }
      }
    }
    if (discoveredPaidTarget) break;
  }
  if (!discoveredPaidTarget && typeof parsed.paidPath === "string") {
    discoveredPaidTarget = parseResourceEntry(parsed.paidPath, origin);
  }

  const status: AuditCheckStatus = points >= 26 ? "pass" : points >= 15 ? "warn" : "fail";
  return {
    check: {
      id: "well_known_x402",
      name: "Discovery Manifest (/.well-known/x402)",
      url: targetUrl,
      status,
      http_status: fetched.res.status,
      points,
      max_points: 30,
      summary: status === "pass"
        ? `Valid x402 v${detectedVersion ?? "?"} manifest (${network})`
        : `Manifest incomplete (${points}/30 pts)`,
      details: {
        x402Version: detectedVersion,
        network,
        asset,
        payTo,
        has_tools: Array.isArray(parsed.tools) ? parsed.tools.length : 0,
      },
    },
    issues,
    recommendations,
    x402Version: detectedVersion,
    discoveredPaidTarget,
  };
}

interface OpenApiOutcome {
  check: AuditCheck;
  issues: AuditIssue[];
  recommendations: string[];
  discoveredPaidTarget: { method: "GET" | "POST"; path: string } | null;
  pathMethods: Map<string, "GET" | "POST">;
}

async function probeOpenApi(origin: string, fetcher: typeof fetch, timeoutMs: number): Promise<OpenApiOutcome> {
  const targetUrl = `${origin}/openapi.json`;
  const issues: AuditIssue[] = [];
  const recommendations: string[] = [];
  const pathMethods = new Map<string, "GET" | "POST">();

  const fetched = await safeFetch(
    targetUrl,
    { method: "GET", headers: { accept: "application/json", "user-agent": USER_AGENT } },
    fetcher,
    timeoutMs,
  );

  if (!fetched.res || !fetched.res.ok) {
    issues.push({
      severity: "high",
      check_id: "openapi_spec",
      code: fetched.res ? "openapi_missing" : "openapi_unreachable",
      message: fetched.res
        ? `GET /openapi.json returned HTTP ${fetched.res.status}.`
        : `Failed to fetch /openapi.json: ${fetched.error || "network error"}`,
    });
    recommendations.push("Serve an OpenAPI 3.1 spec at GET /openapi.json with x-payment-info and JSON schemas for x402scan compatibility.");
    return {
      check: {
        id: "openapi_spec",
        name: "OpenAPI Specification (/openapi.json)",
        url: targetUrl,
        status: "fail",
        http_status: fetched.res?.status ?? null,
        points: 0,
        max_points: 30,
        summary: fetched.res ? `Missing or error (HTTP ${fetched.res.status})` : `Unreachable (${fetched.error || "network error"})`,
        details: fetched.error ? { error: fetched.error } : {},
      },
      issues,
      recommendations,
      discoveredPaidTarget: null,
      pathMethods,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(fetched.text);
  } catch {
    issues.push({
      severity: "high",
      check_id: "openapi_spec",
      code: "openapi_invalid_json",
      message: "GET /openapi.json did not return valid JSON.",
    });
    recommendations.push("Return valid JSON from GET /openapi.json.");
    return {
      check: {
        id: "openapi_spec",
        name: "OpenAPI Specification (/openapi.json)",
        url: targetUrl,
        status: "fail",
        http_status: fetched.res.status,
        points: 0,
        max_points: 30,
        summary: "Invalid JSON payload",
        details: {},
      },
      issues,
      recommendations,
      discoveredPaidTarget: null,
      pathMethods,
    };
  }

  if (!isPlainObject(parsed)) {
    issues.push({
      severity: "high",
      check_id: "openapi_spec",
      code: "openapi_not_object",
      message: "GET /openapi.json root must be a JSON object.",
    });
    recommendations.push("Serve a valid OpenAPI 3.x root object at GET /openapi.json.");
    return {
      check: {
        id: "openapi_spec",
        name: "OpenAPI Specification (/openapi.json)",
        url: targetUrl,
        status: "fail",
        http_status: fetched.res.status,
        points: 0,
        max_points: 30,
        summary: "OpenAPI root is not an object",
        details: {},
      },
      issues,
      recommendations,
      discoveredPaidTarget: null,
      pathMethods,
    };
  }

  let points = 6; // Valid JSON 200
  const openapiVersion = typeof parsed.openapi === "string" ? parsed.openapi.trim() : null;
  if (openapiVersion && /^3\.\d+(?:\.\d+)?/.test(openapiVersion)) {
    points += 6;
  } else {
    issues.push({
      severity: "high",
      check_id: "openapi_spec",
      code: "invalid_openapi_version",
      message: `Expected OpenAPI 3.x, found "${openapiVersion ?? "missing"}".`,
    });
    recommendations.push("Declare `openapi: \"3.1.0\"` (or 3.0.x) in /openapi.json.");
  }

  let totalOps = 0;
  let paymentInfoOps = 0;
  let completePaymentInfoOps = 0;
  let opsWithReqSchema = 0;
  let opsWithResSchema = 0;
  let opsWith402 = 0;
  let firstPaidFromPaymentInfo: { method: "GET" | "POST"; path: string } | null = null;
  let firstPaidFrom402: { method: "GET" | "POST"; path: string } | null = null;

  if (isPlainObject(parsed.paths)) {
    for (const [pathKey, rawPathItem] of Object.entries(parsed.paths)) {
      if (!isPlainObject(rawPathItem)) continue;
      for (const m of HTTP_METHODS) {
        const op = rawPathItem[m];
        if (!isPlainObject(op)) continue;
        totalOps += 1;
        const probeMethod: "GET" | "POST" = m === "get" ? "GET" : "POST";
        if (!pathMethods.has(pathKey)) pathMethods.set(pathKey, probeMethod);

        const paymentInfo = op["x-payment-info"];
        if (isPlainObject(paymentInfo)) {
          paymentInfoOps += 1;
          const hasPrice = isPlainObject(paymentInfo.price) && (paymentInfo.price.amount !== undefined || paymentInfo.price.currency !== undefined);
          const hasProtocols = Array.isArray(paymentInfo.protocols) && paymentInfo.protocols.length > 0;
          if (hasPrice && hasProtocols) completePaymentInfoOps += 1;
          if (!firstPaidFromPaymentInfo && !isDiscoveryPath(pathKey)) {
            firstPaidFromPaymentInfo = { method: probeMethod, path: pathKey };
          }
        }

        const reqBody = isPlainObject(op.requestBody) ? op.requestBody : null;
        const reqContent = reqBody && isPlainObject(reqBody.content) ? reqBody.content : null;
        const reqJson = reqContent && isPlainObject(reqContent["application/json"]) ? reqContent["application/json"] : null;
        const hasReqSchema = Boolean(
          (reqJson && isPlainObject(reqJson.schema)) ||
          (Array.isArray(op.parameters) && op.parameters.length > 0),
        );
        if (hasReqSchema) opsWithReqSchema += 1;

        const responses = isPlainObject(op.responses) ? op.responses : null;
        if (responses) {
          const okRes = isPlainObject(responses["200"]) ? responses["200"] : (isPlainObject(responses["201"]) ? responses["201"] : null);
          const okContent = okRes && isPlainObject(okRes.content) ? okRes.content : null;
          const okJson = okContent && isPlainObject(okContent["application/json"]) ? okContent["application/json"] : null;
          if (okJson && isPlainObject(okJson.schema)) opsWithResSchema += 1;
          if (responses["402"] !== undefined) {
            opsWith402 += 1;
            if (!firstPaidFrom402 && !isDiscoveryPath(pathKey)) {
              firstPaidFrom402 = { method: probeMethod, path: pathKey };
            }
          }
        }
      }
    }
  }

  if (totalOps > 0) {
    points += 4;
  } else {
    issues.push({
      severity: "high",
      check_id: "openapi_spec",
      code: "openapi_no_operations",
      message: "OpenAPI document defines no HTTP operations under `paths`.",
    });
    recommendations.push("Document at least one paid HTTP operation under `paths` in /openapi.json.");
  }

  if (completePaymentInfoOps > 0) {
    points += 8;
  } else if (paymentInfoOps > 0) {
    points += 4;
    issues.push({
      severity: "medium",
      check_id: "openapi_spec",
      code: "incomplete_x_payment_info",
      message: "Operations include `x-payment-info`, but price or protocols metadata is incomplete.",
    });
    recommendations.push("Populate `x-payment-info.price` (mode, currency, amount) and `x-payment-info.protocols: [{ x402: {} }]` on paid routes.");
  } else {
    issues.push({
      severity: "high",
      check_id: "openapi_spec",
      code: "missing_x_payment_info",
      message: "No OpenAPI operation declares `x-payment-info` pricing metadata.",
    });
    recommendations.push("Add `x-payment-info` with fixed USD price and `protocols: [{ x402: {} }]` to paid operations in /openapi.json.");
  }

  if (opsWithReqSchema > 0) {
    points += 3;
  } else {
    issues.push({
      severity: "medium",
      check_id: "openapi_spec",
      code: "missing_request_schemas",
      message: "No OpenAPI operation defines requestBody JSON schema or query parameters.",
    });
    recommendations.push("Add JSON Schema definitions under `requestBody` or `parameters` for each operation.");
  }

  if (opsWithResSchema > 0 && opsWith402 > 0) {
    points += 3;
  } else if (opsWithResSchema > 0 || opsWith402 > 0) {
    points += 1;
    issues.push({
      severity: "low",
      check_id: "openapi_spec",
      code: "incomplete_response_schemas",
      message: "Operations should document both a 200 JSON response schema and a 402 Payment Required response.",
    });
    recommendations.push("Include both a `200` JSON schema and a `402` response entry on paid operations.");
  } else {
    issues.push({
      severity: "medium",
      check_id: "openapi_spec",
      code: "missing_response_schemas",
      message: "No OpenAPI operation documents a 200 JSON schema or 402 response.",
    });
    recommendations.push("Document `200` response JSON schemas and `402` Payment Required responses in /openapi.json.");
  }

  const status: AuditCheckStatus = points >= 25 ? "pass" : points >= 14 ? "warn" : "fail";
  return {
    check: {
      id: "openapi_spec",
      name: "OpenAPI Specification (/openapi.json)",
      url: targetUrl,
      status,
      http_status: fetched.res.status,
      points,
      max_points: 30,
      summary: status === "pass"
        ? `OpenAPI ${openapiVersion} with ${completePaymentInfoOps}/${totalOps} x402-annotated ops`
        : `OpenAPI spec incomplete (${points}/30 pts)`,
      details: {
        openapi: openapiVersion,
        operations: totalOps,
        payment_info_operations: paymentInfoOps,
        complete_payment_info_operations: completePaymentInfoOps,
        operations_with_request_schema: opsWithReqSchema,
        operations_with_response_schema: opsWithResSchema,
        operations_with_402: opsWith402,
      },
    },
    issues,
    recommendations,
    discoveredPaidTarget: firstPaidFromPaymentInfo ?? firstPaidFrom402,
    pathMethods,
  };
}

interface LlmsOutcome {
  check: AuditCheck;
  issues: AuditIssue[];
  recommendations: string[];
}

async function probeLlmsTxt(origin: string, fetcher: typeof fetch, timeoutMs: number): Promise<LlmsOutcome> {
  const targetUrl = `${origin}/llms.txt`;
  const issues: AuditIssue[] = [];
  const recommendations: string[] = [];

  const fetched = await safeFetch(
    targetUrl,
    { method: "GET", headers: { accept: "text/plain, text/markdown;q=0.9", "user-agent": USER_AGENT } },
    fetcher,
    timeoutMs,
  );

  if (!fetched.res || !fetched.res.ok) {
    issues.push({
      severity: "low",
      check_id: "llms_txt",
      code: "llms_txt_missing",
      message: fetched.res
        ? `GET /llms.txt returned HTTP ${fetched.res.status}.`
        : `Failed to fetch /llms.txt: ${fetched.error || "network error"}`,
    });
    recommendations.push("Publish GET /llms.txt describing MCP/REST endpoints, pricing, and sample usage for AI agents.");
    return {
      check: {
        id: "llms_txt",
        name: "Agent Discovery Doc (/llms.txt)",
        url: targetUrl,
        status: "fail",
        http_status: fetched.res?.status ?? null,
        points: 0,
        max_points: 10,
        summary: fetched.res ? `Not found (HTTP ${fetched.res.status})` : `Unreachable (${fetched.error || "network error"})`,
        details: {},
      },
      issues,
      recommendations,
    };
  }

  const body = fetched.text.trim();
  const looksLikeHtml = /^\s*<!doctype\s+html|^\s*<html[\s>]/i.test(body);
  if (!body || looksLikeHtml) {
    issues.push({
      severity: "low",
      check_id: "llms_txt",
      code: "llms_txt_invalid_content",
      message: looksLikeHtml ? "GET /llms.txt returned HTML instead of plain text/Markdown." : "GET /llms.txt returned an empty body.",
    });
    recommendations.push("Return plain text or Markdown (`text/plain; charset=utf-8`) from GET /llms.txt.");
    return {
      check: {
        id: "llms_txt",
        name: "Agent Discovery Doc (/llms.txt)",
        url: targetUrl,
        status: "fail",
        http_status: fetched.res.status,
        points: 0,
        max_points: 10,
        summary: looksLikeHtml ? "Returned HTML fallback instead of text" : "Empty body",
        details: { length: body.length },
      },
      issues,
      recommendations,
    };
  }

  let points = 6;
  const hasStructure = body.length >= 40 && (/(^|\n)#\s+\S/.test(body) || /https?:\/\/|\/mcp|\/openapi\.json|x402/i.test(body));
  if (hasStructure) {
    points += 4;
  } else {
    issues.push({
      severity: "low",
      check_id: "llms_txt",
      code: "llms_txt_sparse",
      message: "/llms.txt is very short or lacks Markdown headings / endpoint references.",
    });
    recommendations.push("Include Markdown headings, endpoint URLs, and pricing summary in /llms.txt.");
  }

  return {
    check: {
      id: "llms_txt",
      name: "Agent Discovery Doc (/llms.txt)",
      url: targetUrl,
      status: points === 10 ? "pass" : "warn",
      http_status: fetched.res.status,
      points,
      max_points: 10,
      summary: points === 10 ? `Available (${body.length} chars)` : `Minimal /llms.txt (${body.length} chars)`,
      details: { length: body.length, content_type: fetched.res.headers.get("content-type") },
    },
    issues,
    recommendations,
  };
}

interface PaymentChallengeOutcome {
  check: AuditCheck;
  issues: AuditIssue[];
  recommendations: string[];
  x402Version: number | null;
}

function decodePaymentRequiredHeader(raw: string): Record<string, unknown> | null {
  try {
    const decoded = JSON.parse(atob(raw.trim()));
    return isPlainObject(decoded) ? decoded : null;
  } catch {
    try {
      const direct = JSON.parse(raw.trim());
      return isPlainObject(direct) ? direct : null;
    } catch {
      return null;
    }
  }
}

async function probePayment402(
  target: { url: string; path: string; method: "GET" | "POST" } | null,
  fetcher: typeof fetch,
  timeoutMs: number,
): Promise<PaymentChallengeOutcome> {
  const issues: AuditIssue[] = [];
  const recommendations: string[] = [];

  if (!target) {
    issues.push({
      severity: "high",
      check_id: "payment_402_challenge",
      code: "no_paid_path_discovered",
      message: "No paid endpoint path was supplied or discoverable from /.well-known/x402 or /openapi.json.",
    });
    recommendations.push("Pass `paid_path` or declare paid endpoints with `x-payment-info` in /openapi.json or `resources` in /.well-known/x402.");
    return {
      check: {
        id: "payment_402_challenge",
        name: "Unpaid HTTP 402 Challenge & CORS",
        url: null,
        status: "fail",
        http_status: null,
        points: 0,
        max_points: 30,
        summary: "No paid path available to probe",
        details: {},
      },
      issues,
      recommendations,
      x402Version: null,
    };
  }

  let methodUsed: "GET" | "POST" = target.method;
  const buildInit = (m: "GET" | "POST"): RequestInit =>
    m === "POST"
      ? { method: "POST", headers: { "content-type": "application/json", accept: "application/json", "user-agent": USER_AGENT }, body: "{}" }
      : { method: "GET", headers: { accept: "application/json", "user-agent": USER_AGENT } };

  let fetched = await safeFetch(target.url, buildInit(methodUsed), fetcher, timeoutMs);
  // Automatic method fallback if endpoint uses the opposite HTTP verb
  if (fetched.res && fetched.res.status === 405) {
    const altMethod: "GET" | "POST" = methodUsed === "POST" ? "GET" : "POST";
    const retry = await safeFetch(target.url, buildInit(altMethod), fetcher, timeoutMs);
    if (retry.res && retry.res.status !== 405) {
      fetched = retry;
      methodUsed = altMethod;
    }
  }

  if (!fetched.res) {
    issues.push({
      severity: "high",
      check_id: "payment_402_challenge",
      code: "payment_probe_unreachable",
      message: `Failed to probe ${methodUsed} ${target.path}: ${fetched.error || "network error"}`,
    });
    recommendations.push("Ensure paid endpoints are publicly reachable over HTTPS and return HTTP 402 to unpaid requests.");
    return {
      check: {
        id: "payment_402_challenge",
        name: "Unpaid HTTP 402 Challenge & CORS",
        url: target.url,
        status: "fail",
        http_status: null,
        points: 0,
        max_points: 30,
        summary: `Probe unreachable (${fetched.error || "network error"})`,
        details: { method: methodUsed, error: fetched.error },
      },
      issues,
      recommendations,
      x402Version: null,
    };
  }

  let points = 0;
  let detectedVersion: number | null = null;
  const httpStatus = fetched.res.status;

  if (httpStatus === 402) {
    points += 12;
  } else if (httpStatus >= 200 && httpStatus < 300) {
    issues.push({
      severity: "critical",
      check_id: "payment_402_challenge",
      code: "unpaid_request_not_gated",
      message: `${methodUsed} ${target.path} returned HTTP ${httpStatus} without payment instead of HTTP 402.`,
    });
    recommendations.push("Gate paid routes before request execution so unpaid calls always return HTTP 402 Payment Required.");
  } else {
    issues.push({
      severity: "high",
      check_id: "payment_402_challenge",
      code: "unexpected_unpaid_status",
      message: `Unpaid ${methodUsed} ${target.path} returned HTTP ${httpStatus} instead of HTTP 402.`,
    });
    recommendations.push("Check payment headers BEFORE body validation so unpaid probes consistently receive HTTP 402.");
  }

  const prHeader = fetched.res.headers.get("payment-required");
  let decodedHeader: Record<string, unknown> | null = null;
  if (prHeader && prHeader.trim()) {
    decodedHeader = decodePaymentRequiredHeader(prHeader);
    if (decodedHeader && (Array.isArray(decodedHeader.accepts) || typeof decodedHeader.x402Version === "number")) {
      points += 10;
      if (typeof decodedHeader.x402Version === "number") detectedVersion = decodedHeader.x402Version;
    } else {
      points += 5;
      issues.push({
        severity: "medium",
        check_id: "payment_402_challenge",
        code: "malformed_payment_required_header",
        message: "PAYMENT-REQUIRED header is present but not valid base64-encoded x402 JSON.",
      });
      recommendations.push("Base64-encode the x402 v2 challenge JSON (with `x402Version` and `accepts`) in the `PAYMENT-REQUIRED` header.");
    }
  } else {
    issues.push({
      severity: "high",
      check_id: "payment_402_challenge",
      code: "missing_payment_required_header",
      message: "Response is missing the `PAYMENT-REQUIRED` header.",
    });
    recommendations.push("Include a base64-encoded `PAYMENT-REQUIRED` header on HTTP 402 responses.");
  }

  // Fallback version extraction from 402 JSON body if header was absent
  if (detectedVersion === null && httpStatus === 402 && fetched.text) {
    try {
      const bodyJson = JSON.parse(fetched.text);
      if (isPlainObject(bodyJson) && typeof bodyJson.x402Version === "number") {
        detectedVersion = bodyJson.x402Version;
      }
    } catch {
      // ignore non-JSON body
    }
  }

  const exposeHeader = fetched.res.headers.get("access-control-expose-headers") || "";
  const allowOrigin = fetched.res.headers.get("access-control-allow-origin") || "";
  const exposedList = exposeHeader.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const exposesPaymentRequired = exposedList.includes("payment-required") || exposedList.includes("*");

  if (exposesPaymentRequired) {
    points += 5;
  } else {
    issues.push({
      severity: "medium",
      check_id: "payment_402_challenge",
      code: "cors_missing_expose_payment_required",
      message: "CORS `Access-Control-Expose-Headers` does not expose `PAYMENT-REQUIRED`.",
    });
    recommendations.push("Set `Access-Control-Expose-Headers: PAYMENT-REQUIRED, PAYMENT-RESPONSE` so browser and SDK clients can read 402 headers.");
  }

  if (allowOrigin.trim()) {
    points += 3;
  } else {
    issues.push({
      severity: "low",
      check_id: "payment_402_challenge",
      code: "cors_missing_allow_origin",
      message: "Response is missing `Access-Control-Allow-Origin` header.",
    });
    recommendations.push("Set `Access-Control-Allow-Origin: *` (or allowed origins) on x402 API responses.");
  }

  const status: AuditCheckStatus = points >= 25 ? "pass" : points >= 12 ? "warn" : "fail";
  return {
    check: {
      id: "payment_402_challenge",
      name: "Unpaid HTTP 402 Challenge & CORS",
      url: target.url,
      status,
      http_status: httpStatus,
      points,
      max_points: 30,
      summary: status === "pass"
        ? `HTTP 402 + PAYMENT-REQUIRED + CORS verified on ${methodUsed} ${target.path}`
        : `402 challenge incomplete on ${methodUsed} ${target.path} (HTTP ${httpStatus}, ${points}/30 pts)`,
      details: {
        method: methodUsed,
        paid_path: target.path,
        has_payment_required_header: Boolean(prHeader && prHeader.trim()),
        payment_required_decoded: Boolean(decodedHeader),
        cors_exposes_payment_required: exposesPaymentRequired,
        cors_allow_origin: allowOrigin || null,
      },
    },
    issues,
    recommendations,
    x402Version: detectedVersion,
  };
}

/** Deterministic offline sample audit (makes zero outbound network requests). */
export function auditX402Sample(): X402AuditResult {
  const sampleOrigin = "https://demo-api.x402.dev";
  return {
    url: sampleOrigin,
    score: 90,
    grade: "A",
    x402_version: 2,
    checks: [
      {
        id: "well_known_x402",
        name: "Discovery Manifest (/.well-known/x402)",
        url: `${sampleOrigin}/.well-known/x402`,
        status: "pass",
        http_status: 200,
        points: 30,
        max_points: 30,
        summary: "Valid x402 v2 manifest (eip155:8453)",
        details: {
          x402Version: 2,
          network: "eip155:8453",
          asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
          payTo: "0x1111111111111111111111111111111111111111",
          has_tools: 4,
        },
      },
      {
        id: "openapi_spec",
        name: "OpenAPI Specification (/openapi.json)",
        url: `${sampleOrigin}/openapi.json`,
        status: "pass",
        http_status: 200,
        points: 30,
        max_points: 30,
        summary: "OpenAPI 3.1.0 with 4/4 x402-annotated ops",
        details: {
          openapi: "3.1.0",
          operations: 4,
          payment_info_operations: 4,
          complete_payment_info_operations: 4,
          operations_with_request_schema: 4,
          operations_with_response_schema: 4,
          operations_with_402: 4,
        },
      },
      {
        id: "llms_txt",
        name: "Agent Discovery Doc (/llms.txt)",
        url: `${sampleOrigin}/llms.txt`,
        status: "fail",
        http_status: 404,
        points: 0,
        max_points: 10,
        summary: "Not found (HTTP 404)",
        details: {},
      },
      {
        id: "payment_402_challenge",
        name: "Unpaid HTTP 402 Challenge & CORS",
        url: `${sampleOrigin}/api/analyze`,
        status: "pass",
        http_status: 402,
        points: 30,
        max_points: 30,
        summary: "HTTP 402 + PAYMENT-REQUIRED + CORS verified on POST /api/analyze",
        details: {
          method: "POST",
          paid_path: "/api/analyze",
          has_payment_required_header: true,
          payment_required_decoded: true,
          cors_exposes_payment_required: true,
          cors_allow_origin: "*",
        },
      },
    ],
    issues: [
      {
        severity: "low",
        check_id: "llms_txt",
        code: "llms_txt_missing",
        message: "GET /llms.txt returned HTTP 404.",
      },
    ],
    recommendations: [
      "Publish GET /llms.txt describing MCP/REST endpoints, pricing, and sample usage for AI agents.",
    ],
  };
}

/** Audits a public HTTPS x402 server for discovery, OpenAPI, llms.txt, and HTTP 402 challenge compliance. */
export async function auditX402Endpoint(
  opts: AuditOptions,
  fetcher: typeof fetch = fetch,
): Promise<X402AuditResult> {
  const parsedUrl = assertSafeAuditUrl(opts.url);
  const origin = parsedUrl.origin;
  const timeoutMs = Math.min(15_000, Math.max(500, opts.timeout_ms ?? DEFAULT_TIMEOUT_MS));

  // Determine if a paid path is already specified up front (either via paid_path or endpoint pathname)
  let upfrontTarget: { url: string; path: string; method: "GET" | "POST" } | null = null;
  if (opts.paid_path && opts.paid_path.trim()) {
    const resolved = resolvePaidTarget(origin, opts.paid_path);
    upfrontTarget = { ...resolved, method: "POST" };
  } else if (!isDiscoveryPath(parsedUrl.pathname)) {
    const pathWithQuery = parsedUrl.pathname + parsedUrl.search;
    upfrontTarget = { url: `${origin}${pathWithQuery}`, path: pathWithQuery, method: "POST" };
  }

  let wellKnown: WellKnownOutcome;
  let openApi: OpenApiOutcome;
  let llms: LlmsOutcome;
  let payment: PaymentChallengeOutcome;

  if (upfrontTarget) {
    [wellKnown, openApi, llms, payment] = await Promise.all([
      probeWellKnown(origin, fetcher, timeoutMs),
      probeOpenApi(origin, fetcher, timeoutMs),
      probeLlmsTxt(origin, fetcher, timeoutMs),
      probePayment402(upfrontTarget, fetcher, timeoutMs),
    ]);
  } else {
    [wellKnown, openApi, llms] = await Promise.all([
      probeWellKnown(origin, fetcher, timeoutMs),
      probeOpenApi(origin, fetcher, timeoutMs),
      probeLlmsTxt(origin, fetcher, timeoutMs),
    ]);
    const discovered = wellKnown.discoveredPaidTarget ?? openApi.discoveredPaidTarget;
    let inferredTarget: { url: string; path: string; method: "GET" | "POST" } | null = null;
    if (discovered) {
      try {
        inferredTarget = {
          ...resolvePaidTarget(origin, discovered.path),
          method: openApi.pathMethods.get(discovered.path) ?? discovered.method,
        };
      } catch {
        inferredTarget = null;
      }
    }
    payment = await probePayment402(inferredTarget, fetcher, timeoutMs);
  }

  const checks = [wellKnown.check, openApi.check, llms.check, payment.check];
  const score = Math.min(100, Math.max(0, checks.reduce((sum, c) => sum + c.points, 0)));
  const issues = [...wellKnown.issues, ...openApi.issues, ...llms.issues, ...payment.issues];
  const recommendations = Array.from(
    new Set([
      ...wellKnown.recommendations,
      ...openApi.recommendations,
      ...llms.recommendations,
      ...payment.recommendations,
    ]),
  );
  const x402Version = wellKnown.x402Version ?? payment.x402Version;

  return {
    url: parsedUrl.toString().replace(/\/$/, ""),
    score,
    grade: scoreToGrade(score),
    x402_version: x402Version,
    checks,
    issues,
    recommendations,
  };
}
