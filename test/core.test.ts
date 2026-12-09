import { describe, it, expect } from "vitest";
import { sieveCiLog } from "../src/core/ciLogSieve";
import { triageSnippet } from "../src/core/repoSecTriage";
import { loadSignals, queryEdge, normalizeSignals, DEMO_SIGNALS } from "../src/core/marketEdge";
import { assertSafePublicHttpsUrl, distillHtmlToMarkdown, distillTarget } from "../src/core/webDistill";
import { routeLlmCost, OFFICIAL_MODELS, FREE_CREDITS_PROGRAMS } from "../src/core/llmCostRouter";
import { assertSafeAuditUrl, auditX402Endpoint, auditX402Sample } from "../src/core/x402Audit";
import { auditAiFloorRedline, SKU_IDS, SKU_PROFILES, COMPLIANCE_CHECKLIST } from "../src/core/aiFloorRedlineAudit";
import { usdToAtomic, buildRequirements, isValidAddress, PLACEHOLDER_PAY_TO } from "../src/x402";

const LOG = [
  "2026-01-01T00:00:00.1Z ##[group]Run npm test",
  "2026-01-01T00:00:01Z \u001b[31mFAIL\u001b[0m src/a.test.ts",
  "Error: Cannot find module 'foo'",
  "    at Object.<anonymous> (a.js:1:1)",
  "    at Module._compile (node:internal:2:2)",
  "Error: Cannot find module 'foo'",
  "    at Object.<anonymous> (a.js:1:1)",
  "    at Module._compile (node:internal:2:2)",
  ...Array(50).fill("ok noise line"),
  "##[error]Process completed with exit code 1.",
].join("\n");

describe("ciLogSieve", () => {
  const r = sieveCiLog(LOG);
  it("finds root cause, skipping cascade exit-code line", () => expect(r.root_cause).toBe("Error: Cannot find module 'foo'"));
  it("dedupes repeated errors with counts", () => expect(r.errors.find((e) => e.text.includes("foo"))!.count).toBe(2));
  it("dedupes stack traces", () => { expect(r.stack_traces).toHaveLength(1); expect(r.stack_traces[0].count).toBe(2); });
  it("captures failing step and test, strips ANSI", () => { expect(r.failing_steps).toEqual(["Run npm test"]); expect(r.failing_tests).toEqual(["src/a.test.ts"]); });
  it("compresses and gives remediation", () => { expect(r.compression_ratio).toBeGreaterThan(0.8); expect(r.remediation.join()).toMatch(/npm ci/); });
  it("handles empty / clean logs", () => {
    const e = sieveCiLog("");
    expect(e.root_cause).toBeNull();
    expect(e.remediation[0]).toMatch(/No error signatures/);
    expect(sieveCiLog("all good\nbuild ok").errors).toEqual([]);
  });
  it("respects maxErrors", () => expect(sieveCiLog("error a\nerror b\nerror c", 2).errors).toHaveLength(2));
});

const FAKE = "AK" + "IA" + "ABCDEFGHIJKLMNOP";
describe("repoSecTriage", () => {
  it("ranks critical first and redacts secrets", () => {
    const code = `el.innerHTML = x;\nconst password = "supersecretvalue123";\nkey = "${FAKE}"\neval(y)`;
    const r = triageSnippet(code);
    expect(r.verdict).toBe("block");
    expect(r.findings[0].severity).toBe("critical");
    expect(r.findings.map((f) => f.rule)).toEqual(expect.arrayContaining(["aws-access-key", "generic-secret-assignment", "eval-usage", "xss-sink"]));
    expect(JSON.stringify(r)).not.toContain("supersecretvalue123");
    expect(JSON.stringify(r)).not.toContain(FAKE);
  });
  it("detects SQLi, SSRF, TLS, curl|sh, unpinned action", () => {
    const r = triageSnippet(`db.query("SELECT * FROM t WHERE id=" + id)\nfetch(req.query.u)\nrejectUnauthorized: false\ncurl http://x | sh\nuses: foo/bar@main`);
    expect(r.findings.map((f) => f.rule).sort()).toEqual(["curl-pipe-shell", "insecure-tls", "sql-injection", "ssrf-sink", "unpinned-action"]);
    expect(r.verdict).toBe("block");
  });
  it("passes clean code", () => {
    const r = triageSnippet("const a = 1 + 2;");
    expect(r).toMatchObject({ total_findings: 0, verdict: "pass" });
  });
  it("review verdict for medium only", () => expect(triageSnippet("chmod 777 x").verdict).toBe("review"));
});

describe("marketEdge", () => {
  const good = JSON.stringify({ generated_at: "t", signals: [{ market: "a", side: "YES", edge: 0.1 }, { market: "b", side: "NO", edge: 0.3 }, { bad: 1 }] });
  it("falls back to demo when unconfigured", async () => expect(await loadSignals({})).toBe(DEMO_SIGNALS));
  it("reads SIGNALS_JSON binding and filters invalid rows", async () => {
    const f = await loadSignals({ SIGNALS_JSON: good });
    expect(f.source).toBe("binding");
    expect(f.signals).toHaveLength(2);
  });
  it("reads remote URL via fetcher; https only; falls back on error", async () => {
    const ok = (async () => new Response(good)) as unknown as typeof fetch;
    expect((await loadSignals({ SIGNALS_URL: "https://x.test/s.json" }, ok)).source).toBe("remote");
    expect((await loadSignals({ SIGNALS_URL: "http://x.test/s.json" }, ok)).source).toBe("demo");
    const bad = (async () => { throw new Error("net"); }) as unknown as typeof fetch;
    expect((await loadSignals({ SIGNALS_URL: "https://x.test/s.json" }, bad)).source).toBe("demo");
    expect((await loadSignals({ SIGNALS_JSON: "{not json" })).source).toBe("demo");
  });
  it("queryEdge sorts, filters, limits", () => {
    const f = normalizeSignals(JSON.parse(good), "binding")!;
    expect(queryEdge(f, 0, 10).signals[0].market).toBe("b");
    expect(queryEdge(f, 0.2).signals).toHaveLength(1);
    expect(queryEdge(f, 0, 1).signals).toHaveLength(1);
  });
  it("accepts bare array and rejects junk", () => {
    expect(normalizeSignals([{ market: "a", edge: 1 }], "binding")!.signals).toHaveLength(1);
    expect(normalizeSignals(null, "binding")).toBeNull();
    expect(normalizeSignals({ x: 1 }, "binding")).toBeNull();
  });
  it("preserves stats, disclaimer, derives generated_at, backfills default_strategy, and rejects non-finite edges", () => {
    const f = normalizeSignals(
      {
        disclaimer: "sim",
        stats: { open_trades: 25, default_strategy: "track1_nwp" },
        signals: [
          { market: "Paris 4C", side: "YES", edge: 0.12, ts: "2026-12-05T15:32:33" },
          { market: "Tokyo 8C", side: "NO", edge: 0.2, strategy: "track3_metar" },
          { market: "BadNaN", side: "YES", edge: Number.NaN },
          { market: "BadInf", side: "YES", edge: Number.POSITIVE_INFINITY },
        ],
      },
      "binding",
    )!;
    expect(f.disclaimer).toBe("sim");
    expect(f.stats).toEqual({ open_trades: 25, default_strategy: "track1_nwp" });
    expect(f.generated_at).toBe("2026-12-05T15:32:33");
    expect(f.signals).toHaveLength(2);
    expect(f.signals[0].strategy).toBe("track1_nwp");
    expect(f.signals[1].strategy).toBe("track3_metar");
  });
});

describe("webDistill", () => {
  it("strips boilerplate and extracts markdown, headings, and links", () => {
    const html = `<title>Docs</title><nav>Skip</nav><main><h1>Intro</h1><p>Read <a href="https://a.test">Guide</a></p></main>`;
    const r = distillHtmlToMarkdown(html, "https://a.test");
    expect(r.title).toBe("Docs");
    expect(r.markdown).toContain("# Intro");
    expect(r.markdown).toContain("[Guide](https://a.test)");
    expect(r.markdown).not.toContain("Skip");
    expect(r.headings).toEqual([{ level: 1, text: "Intro" }]);
  });
  it("blocks private, loopback, IPv4-mapped IPv6, credentials, and non-https URLs (SSRF guard)", () => {
    expect(() => assertSafePublicHttpsUrl("http://example.com")).toThrow(/https/);
    expect(() => assertSafePublicHttpsUrl("https://user:pass@example.com")).toThrow(/credentials/i);
    expect(() => assertSafePublicHttpsUrl("https://127.0.0.1/x")).toThrow(/private/);
    expect(() => assertSafePublicHttpsUrl("https://169.254.169.254/latest")).toThrow(/private/);
    expect(() => assertSafePublicHttpsUrl("https://localhost:8787")).toThrow(/private/);
    expect(() => assertSafePublicHttpsUrl("https://[::ffff:127.0.0.1]/x")).toThrow(/private/);
    expect(() => assertSafePublicHttpsUrl("https://[::ffff:7f00:1]/x")).toThrow(/private/);
    expect(assertSafePublicHttpsUrl("https://docs.example.com/api").hostname).toBe("docs.example.com");
  });
  it("fetches public https url via fetcher, follows safe https redirects, and blocks 3xx SSRF redirects", async () => {
    const f = (async () => new Response("<main><h2>Hi</h2><p>Body</p></main>", { status: 200 })) as unknown as typeof fetch;
    const r = await distillTarget({ url: "https://docs.example.com" }, f);
    expect(r.markdown).toContain("## Hi");
    expect(r.estimated_tokens).toBeGreaterThan(0);

    // Safe relative HTTPS redirect succeeds and updates final url
    const safeRedir = (async (u: string | URL | Request) => {
      if (String(u) === "https://docs.example.com/old") {
        return new Response(null, { status: 301, headers: { location: "/new" } });
      }
      return new Response("<main><h1>Moved</h1></main>", { status: 200 });
    }) as unknown as typeof fetch;
    const r2 = await distillTarget({ url: "https://docs.example.com/old" }, safeRedir);
    expect(r2.url).toBe("https://docs.example.com/new");
    expect(r2.markdown).toContain("# Moved");

    // 3xx redirect to private/internal host or IPv4-mapped IPv6 is blocked without contacting target
    const contacted: string[] = [];
    const ssrfRedir = (async (u: string | URL | Request) => {
      const s = String(u);
      contacted.push(s);
      if (s.includes("169.254.169.254") || s.includes("7f00:1") || s.includes("127.0.0.1")) {
        throw new Error("SSRF LEAK");
      }
      return new Response(null, { status: 302, headers: { location: "https://[::ffff:127.0.0.1]/secret" } });
    }) as unknown as typeof fetch;
    await expect(distillTarget({ url: "https://redir.example.com/go" }, ssrfRedir)).rejects.toThrow(/private/i);
    expect(contacted).toEqual(["https://redir.example.com/go"]);
  });
});

describe("llmCostRouter", () => {
  it("ranks official models, computes 80/20 hybrid savings, and matches 5 official free-credit programs", () => {
    expect(OFFICIAL_MODELS).toHaveLength(12);
    expect(FREE_CREDITS_PROGRAMS).toHaveLength(5);
    const r = routeLlmCost({ input_tokens_m: 50, output_tokens_m: 10, cache_hit_pct: 40, compression_pct: 50, capability: "coding", limit: 5 });
    expect(r.ranked_models).toHaveLength(5);
    expect(r.ranked_models[0].optimized_cost_usd).toBeLessThanOrEqual(r.ranked_models[1].optimized_cost_usd);
    expect(r.hybrid_80_20.savings_usd).toBeGreaterThan(0);
    expect(r.hybrid_80_20.savings_pct).toBeGreaterThan(50);
    expect(r.free_credits_matches).toHaveLength(5);
    expect(r.market_benchmark).toBeUndefined();
  });

  it("clamps invalid inputs and includes anonymized benchmark only when requested (0 leaks)", () => {
    const r = routeLlmCost({ input_tokens_m: -50, output_tokens_m: Number.NaN, cache_hit_pct: 999, include_market_benchmark: true, limit: 3 });
    expect(r.workload.input_tokens_m).toBe(0.1);
    expect(r.workload.output_tokens_m).toBe(10);
    expect(r.workload.cache_hit_pct).toBe(95);
    expect(r.market_benchmark?.anonymized).toBe(true);
    expect(r.market_benchmark?.redline_usd_floor).toBe(55.0);
    const raw = JSON.stringify(r);
    expect(raw).not.toMatch(/t\.me\//i);
    expect(raw).not.toMatch(/@[A-Za-z0-9_]{3,}/);
  });
});

describe("x402Audit", () => {
  it("blocks non-https, credentials, localhost, private IPv4, IPv6 ULA/loopback, and IPv4-mapped IPv6 (SSRF guard)", () => {
    const blocked = [
      "http://example.com",
      "ftp://example.com/x",
      "https://user:pass@example.com",
      "https://localhost",
      "https://localhost.",
      "https://api.localhost",
      "https://svc.local",
      "https://meta.internal",
      "https://0.0.0.0",
      "https://127.0.0.1/api",
      "https://127.42.0.1",
      "https://10.0.0.1",
      "https://172.16.0.1",
      "https://172.31.255.254",
      "https://192.168.1.10",
      "https://169.254.169.254/latest/meta-data",
      "https://[::1]/api",
      "https://[fc00::1]/api",
      "https://[fd12:3456::1]/api",
      "https://[fe80::1]/api",
      "https://[::ffff:127.0.0.1]/api",
      "https://[::ffff:169.254.169.254]/latest",
      "https://[::ffff:10.0.0.5]/internal",
    ];
    for (const u of blocked) {
      expect(() => assertSafeAuditUrl(u), u).toThrow();
    }
    expect(assertSafeAuditUrl("https://api.example.com/v1").hostname).toBe("api.example.com");
    expect(assertSafeAuditUrl("https://172.15.0.1").hostname).toBe("172.15.0.1");
    expect(assertSafeAuditUrl("https://172.32.0.1").hostname).toBe("172.32.0.1");
  });

  it("rejects SSRF targets and cross-origin paid_path before calling fetcher", async () => {
    const mustNotRun = (async () => { throw new Error("fetcher must not be called"); }) as unknown as typeof fetch;
    await expect(auditX402Endpoint({ url: "https://127.0.0.1" }, mustNotRun)).rejects.toThrow(/private/i);
    await expect(auditX402Endpoint({ url: "http://api.example.com" }, mustNotRun)).rejects.toThrow(/https/i);
    await expect(auditX402Endpoint({ url: "https://api.example.com", paid_path: "https://127.0.0.1/leak" }, mustNotRun)).rejects.toThrow();
    await expect(auditX402Endpoint({ url: "https://api.example.com", paid_path: "//other.example.com/paid" }, mustNotRun)).rejects.toThrow(/same origin/i);
  });

  it("scores a fully compliant x402 v2 server >= 90 (100 / A) and auto-discovers paid route", async () => {
    const challenge = {
      x402Version: 2,
      error: "payment required",
      accepts: [{ scheme: "exact", network: "eip155:8453", amount: "10000", asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", payTo: "0x" + "a".repeat(40) }],
    };
    const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
      const method = (init?.method || "GET").toUpperCase();
      if (u.pathname === "/.well-known/x402") {
        return Response.json({
          x402Version: 2,
          network: "eip155:8453",
          asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
          payTo: "0x" + "a".repeat(40),
          tools: [{ name: "analyze" }],
        });
      }
      if (u.pathname === "/openapi.json") {
        return Response.json({
          openapi: "3.1.0",
          info: { title: "demo", version: "1.0.0" },
          paths: {
            "/api/analyze": {
              post: {
                "x-payment-info": { price: { mode: "fixed", currency: "USD", amount: "0.010000" }, protocols: [{ x402: {} }] },
                requestBody: { content: { "application/json": { schema: { type: "object", properties: { q: { type: "string" } } } } } },
                responses: {
                  "200": { description: "ok", content: { "application/json": { schema: { type: "object" } } } },
                  "402": { description: "Payment Required" },
                },
              },
            },
          },
        });
      }
      if (u.pathname === "/llms.txt") {
        return new Response("# Demo x402 Server\n\nMCP endpoint: https://good.example.com/mcp\nOpenAPI: /openapi.json", {
          status: 200,
          headers: { "content-type": "text/plain; charset=utf-8" },
        });
      }
      if (u.pathname === "/api/analyze" && method === "POST") {
        return new Response(JSON.stringify(challenge), {
          status: 402,
          headers: {
            "content-type": "application/json",
            "PAYMENT-REQUIRED": btoa(JSON.stringify(challenge)),
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Expose-Headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE",
          },
        });
      }
      return new Response("not found", { status: 404 });
    }) as unknown as typeof fetch;

    const r = await auditX402Endpoint({ url: "https://good.example.com" }, mockFetch);
    expect(r.score).toBe(100);
    expect(r.grade).toBe("A");
    expect(r.x402_version).toBe(2);
    expect(r.checks).toHaveLength(4);
    expect(r.checks.every((c) => c.status === "pass")).toBe(true);
    expect(r.issues).toEqual([]);
    expect(r.recommendations).toEqual([]);
  });

  it("falls back from POST 405 to GET when auditing GET-based paid routes", async () => {
    const challenge = { x402Version: 2, accepts: [{ scheme: "exact" }] };
    const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const u = new URL(String(input));
      const method = (init?.method || "GET").toUpperCase();
      if (u.pathname === "/.well-known/x402") {
        return Response.json({ x402Version: 2, network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", payTo: "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin" });
      }
      if (u.pathname === "/openapi.json") {
        return Response.json({
          openapi: "3.1.0",
          paths: {
            "/analyze": {
              get: {
                "x-payment-info": { price: { mode: "fixed", currency: "USD", amount: "0.01" }, protocols: [{ x402: {} }] },
                parameters: [{ name: "q", in: "query", schema: { type: "string" } }],
                responses: { "200": { content: { "application/json": { schema: { type: "object" } } } }, "402": { description: "Pay" } },
              },
            },
          },
        });
      }
      if (u.pathname === "/llms.txt") return new Response("# Solana x402\n\nUse https://sol.example.com/analyze via x402.", { status: 200 });
      if (u.pathname === "/analyze") {
        if (method === "POST") return new Response("method not allowed", { status: 405 });
        return new Response(JSON.stringify(challenge), {
          status: 402,
          headers: {
            "PAYMENT-REQUIRED": btoa(JSON.stringify(challenge)),
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Expose-Headers": "PAYMENT-REQUIRED",
          },
        });
      }
      return new Response("not found", { status: 404 });
    }) as unknown as typeof fetch;

    const r = await auditX402Endpoint({ url: "https://sol.example.com", paid_path: "/analyze" }, mockFetch);
    expect(r.score).toBe(100);
    expect(r.grade).toBe("A");
    expect(r.checks.find((c) => c.id === "payment_402_challenge")?.details.method).toBe("GET");
  });

  it("scores missing manifest and ungated/failing 402 target as F with actionable issues", async () => {
    const mockFetch = (async (input: string | URL | Request) => {
      const u = new URL(String(input));
      if (u.pathname === "/api/paid") return Response.json({ leaked: true }, { status: 200 });
      return new Response("not found", { status: 404 });
    }) as unknown as typeof fetch;

    const r = await auditX402Endpoint({ url: "https://broken.example.com", paid_path: "/api/paid" }, mockFetch);
    expect(r.score).toBe(0);
    expect(r.grade).toBe("F");
    expect(r.x402_version).toBeNull();
    expect(r.issues.map((i) => i.code)).toEqual(expect.arrayContaining([
      "well_known_missing",
      "openapi_missing",
      "llms_txt_missing",
      "unpaid_request_not_gated",
      "missing_payment_required_header",
      "cors_missing_expose_payment_required",
    ]));
    expect(r.recommendations.length).toBeGreaterThanOrEqual(4);
  });

  it("blocks redirect-based SSRF to private hosts without contacting redirect target", async () => {
    const called: string[] = [];
    const mockFetch = (async (input: string | URL | Request) => {
      const urlStr = String(input);
      called.push(urlStr);
      if (urlStr.includes("169.254.169.254") || urlStr.includes("127.0.0.1")) {
        throw new Error("SSRF LEAK: private host was fetched!");
      }
      return new Response(null, { status: 302, headers: { location: "https://169.254.169.254/latest/meta-data" } });
    }) as unknown as typeof fetch;

    const r = await auditX402Endpoint({ url: "https://redir.example.com", paid_path: "/api/x" }, mockFetch);
    expect(r.score).toBe(0);
    expect(r.grade).toBe("F");
    expect(called.every((u) => u.startsWith("https://redir.example.com"))).toBe(true);
  });

  it("discovers paid path from /.well-known/x402 resources when /openapi.json is absent", async () => {
    const challenge = { x402Version: 2, accepts: [{ scheme: "exact" }] };
    const mockFetch = (async (input: string | URL | Request) => {
      const u = new URL(String(input));
      if (u.pathname === "/.well-known/x402") {
        return Response.json({
          x402Version: 2,
          network: "eip155:8453",
          asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
          payTo: "0x" + "b".repeat(40),
          resources: ["POST /api/from-manifest"],
        });
      }
      if (u.pathname === "/api/from-manifest") {
        return new Response(JSON.stringify(challenge), {
          status: 402,
          headers: {
            "PAYMENT-REQUIRED": btoa(JSON.stringify(challenge)),
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Expose-Headers": "PAYMENT-REQUIRED",
          },
        });
      }
      return new Response("not found", { status: 404 });
    }) as unknown as typeof fetch;

    const r = await auditX402Endpoint({ url: "https://manifest-only.example.com" }, mockFetch);
    expect(r.score).toBe(60);
    expect(r.grade).toBe("D");
    expect(r.checks.find((c) => c.id === "payment_402_challenge")?.status).toBe("pass");
    expect(r.checks.find((c) => c.id === "payment_402_challenge")?.url).toBe("https://manifest-only.example.com/api/from-manifest");
  });

  it("returns deterministic offline sample without network requests", () => {
    const a = auditX402Sample();
    const b = auditX402Sample();
    expect(a).toEqual(b);
    expect(a.score).toBeGreaterThanOrEqual(90);
    expect(a.grade).toBe("A");
    expect(a.x402_version).toBe(2);
    expect(a.checks).toHaveLength(4);
    expect(Array.isArray(a.issues)).toBe(true);
    expect(Array.isArray(a.recommendations)).toBe(true);
  });
});

describe("aiFloorRedlineAudit", () => {
  const verdictOf = (sku: string, q: number, w?: number) => (auditAiFloorRedline({ sku, quoted_price_usd: q, warranty_days: w }) as { verdict?: string }).verdict;

  it("covers 6 SKUs with 949/123/759 baseline, 6-item checklist and disclaimer when sku=all", () => {
    expect(SKU_IDS).toHaveLength(6);
    const r = auditAiFloorRedline({});
    expect(r.audits.map((a) => a.sku)).toEqual(["ultra20x", "claude_api", "gemini_pro", "chatgpt_plus", "veo_flow", "cursor_codex"]);
    expect(r.baseline).toMatchObject({ audited_listings: 949, direct_supply_sources: 123, price_points: 759, snapshot_date: "2026-12-06" });
    expect(r.compliance_checklist).toHaveLength(6);
    expect(COMPLIANCE_CHECKLIST).toHaveLength(6);
    expect(r.disclaimer).toMatch(/0 account buying\/selling/);
    expect(SKU_PROFILES.ultra20x.official_usd).toEqual({ low: 199.99, high: 249.99 });
    expect(SKU_PROFILES.ultra20x.floor_usd).toEqual({ low: 66.65, high: 67.96 });
    expect(SKU_PROFILES.chatgpt_plus.floor_usd).toEqual({ low: 3.15, high: 7.0 });
    expect(SKU_PROFILES.veo_flow.floor_usd).toEqual({ low: 4.43, high: 5.0 });
    expect(SKU_PROFILES.gemini_pro.tiers.map((t) => [t.low, t.high])).toEqual([[0.85, 1.42], [0.3, 1.37]]);
  });

  it("ultra20x: legal floor, fair, redline <$55 and exploit <=$3 without warranty", () => {
    expect(verdictOf("ultra20x", 67, 30)).toBe("SAFE_LEGAL_FLOOR");
    expect(verdictOf("ultra20x", 90, 30)).toBe("FAIR_MARKET");
    expect(verdictOf("ultra20x", 54.99, 30)).toBe("REDLINE_HIGH_RISK");
    expect(verdictOf("ultra20x", 49, 30)).toBe("REDLINE_HIGH_RISK");
    expect(verdictOf("ultra20x", 3)).toBe("EXPLOIT_ROLLBACK_RISK");
    expect(verdictOf("ultra20x", 3, 0)).toBe("EXPLOIT_ROLLBACK_RISK");
    expect(verdictOf("ultra20x", 3, 30)).toBe("REDLINE_HIGH_RISK");
    expect(verdictOf("ultra20x", 200, 30)).toBe("OVERPAYING");
  });

  it("detects overpaying and abnormal-low quotes on the other SKUs", () => {
    expect(verdictOf("chatgpt_plus", 5)).toBe("SAFE_LEGAL_FLOOR");
    expect(verdictOf("chatgpt_plus", 9)).toBe("FAIR_MARKET");
    expect(verdictOf("chatgpt_plus", 20)).toBe("OVERPAYING");
    expect(verdictOf("claude_api", 0.98)).toBe("REDLINE_HIGH_RISK");
    expect(verdictOf("claude_api", 1.4)).toBe("SAFE_LEGAL_FLOOR");
    expect(verdictOf("claude_api", 60)).toBe("OVERPAYING");
    expect(verdictOf("gemini_pro", 1.0)).toBe("SAFE_LEGAL_FLOOR");
    expect(verdictOf("gemini_pro", 50)).toBe("OVERPAYING");
    expect(verdictOf("veo_flow", 4.5)).toBe("SAFE_LEGAL_FLOOR");
    expect(verdictOf("veo_flow", 45)).toBe("FAIR_MARKET");
    expect(verdictOf("veo_flow", 100)).toBe("OVERPAYING");
    expect(verdictOf("cursor_codex", 7.83)).toBe("FAIR_MARKET");
    expect(verdictOf("cursor_codex", 0.1)).toBe("REDLINE_HIGH_RISK");
    expect(verdictOf("cursor_codex", 50)).toBe("OVERPAYING");
  });

  it("reports gaps vs official and median, and per-SKU screen for sku=all", () => {
    const one = auditAiFloorRedline({ sku: "chatgpt_plus", quoted_price_usd: 10 });
    expect(one.audits[0].quote_analysis).toMatchObject({ quoted_price_usd: 10, vs_official_pct: -50, vs_median_usd: 4.92 });
    const all = auditAiFloorRedline({ quoted_price_usd: 1.2 }) as { quote_screen?: Record<string, string>; flagged_skus?: string[] };
    expect(all.quote_screen?.ultra20x).toBe("EXPLOIT_ROLLBACK_RISK");
    expect(all.quote_screen?.claude_api).toBe("SAFE_LEGAL_FLOOR");
    expect(all.flagged_skus).toContain("ultra20x");
  });

  it("sanitizes bad and non-numeric inputs without throwing", () => {
    const r = auditAiFloorRedline({ sku: "bogus", quoted_price_usd: Number.NaN, warranty_days: -5 });
    expect(r.request).toEqual({ sku: "all", quoted_price_usd: null, warranty_days: null });
    expect(r.input_warnings).toHaveLength(3);
    expect(r.audits).toHaveLength(6);

    const nonNum = auditAiFloorRedline({ sku: "ultra20x", quoted_price_usd: "49", warranty_days: "30" });
    expect(nonNum.request).toEqual({ sku: "ultra20x", quoted_price_usd: null, warranty_days: null });
    expect(nonNum.input_warnings).toEqual([
      "quoted_price_usd must be a finite number >= 0; ignored",
      "warranty_days must be a finite number >= 0; ignored",
    ]);
  });

  it("leaks no @handles, bot names, links, domains or local paths (0 leaks)", () => {
    const raw = JSON.stringify([auditAiFloorRedline({}), auditAiFloorRedline({ quoted_price_usd: 49, warranty_days: 30 }), ...SKU_IDS.map((s) => auditAiFloorRedline({ sku: s, quoted_price_usd: 1 }))]);
    expect(raw).not.toMatch(/@[A-Za-z0-9_]{3,}/);
    expect(raw).not.toMatch(/bot\b/i);
    expect(raw).not.toMatch(/https?:\/\//i);
    expect(raw).not.toMatch(/t\.me\//i);
    expect(raw).not.toMatch(/\b[a-z0-9-]+\.(com|to|id|ai|io|vn|net|org|dev|app|me|xyz|cc)\b/i);
    expect(raw).not.toMatch(/[A-Za-z]:\\|\/Users\/|0x[0-9a-fA-F]{40}/);
  });
});

describe("x402 helpers", () => {
  it("converts USD to atomic USDC", () => {
    expect(usdToAtomic("0.01")).toBe("10000");
    expect(usdToAtomic("0.02")).toBe("20000");
    expect(usdToAtomic("$1.5")).toBe("1500000");
    expect(usdToAtomic("1")).toBe("1000000");
  });
  it("uses placeholder payTo when unset/invalid", () => {
    expect(buildRequirements({}, "0.01", "r", "d").payTo).toBe(PLACEHOLDER_PAY_TO);
    expect(buildRequirements({ PAY_TO: "nope" }, "0.01", "r", "d").payTo).toBe(PLACEHOLDER_PAY_TO);
    const a = "0x" + "1".repeat(40);
    expect(isValidAddress(a)).toBe(true);
    expect(buildRequirements({ PAY_TO: a, NETWORK: "eip155:84532" }, "0.01", "r", "d")).toMatchObject({ payTo: a, network: "eip155:84532" });
  });
});


