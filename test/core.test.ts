import { describe, it, expect } from "vitest";
import { sieveCiLog } from "../src/core/ciLogSieve";
import { triageSnippet } from "../src/core/repoSecTriage";
import { loadSignals, queryEdge, normalizeSignals, DEMO_SIGNALS } from "../src/core/marketEdge";
import { assertSafePublicHttpsUrl, distillHtmlToMarkdown, distillTarget } from "../src/core/webDistill";
import { routeLlmCost, OFFICIAL_MODELS, FREE_CREDITS_PROGRAMS } from "../src/core/llmCostRouter";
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
  it("preserves stats, disclaimer, and derives generated_at from signal ts", () => {
    const f = normalizeSignals({ disclaimer: "sim", stats: { open_trades: 25 }, signals: [{ market: "Paris 4C", side: "YES", edge: 0.12, ts: "2026-12-05T15:32:33" }] }, "binding")!;
    expect(f.disclaimer).toBe("sim");
    expect(f.stats).toEqual({ open_trades: 25 });
    expect(f.generated_at).toBe("2026-12-05T15:32:33");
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
  it("blocks private, loopback, and non-https URLs (SSRF guard)", () => {
    expect(() => assertSafePublicHttpsUrl("http://example.com")).toThrow(/https/);
    expect(() => assertSafePublicHttpsUrl("https://127.0.0.1/x")).toThrow(/private/);
    expect(() => assertSafePublicHttpsUrl("https://169.254.169.254/latest")).toThrow(/private/);
    expect(() => assertSafePublicHttpsUrl("https://localhost:8787")).toThrow(/private/);
    expect(assertSafePublicHttpsUrl("https://docs.example.com/api").hostname).toBe("docs.example.com");
  });
  it("fetches public https url via fetcher", async () => {
    const f = (async () => new Response("<main><h2>Hi</h2><p>Body</p></main>", { status: 200 })) as unknown as typeof fetch;
    const r = await distillTarget({ url: "https://docs.example.com" }, f);
    expect(r.markdown).toContain("## Hi");
    expect(r.estimated_tokens).toBeGreaterThan(0);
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


