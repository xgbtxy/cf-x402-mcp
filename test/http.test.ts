import { describe, it, expect } from "vitest";
import pkg from "../package.json";
import serverManifest from "../server.json";
import { handle, type Env } from "../src/index";
import { SERVICE_VERSION } from "../src/tools";

const HDR = { "content-type": "application/json", accept: "application/json, text/event-stream" };
const rpc = (method: string, params?: unknown, id = 1) => ({ jsonrpc: "2.0", id, method, params });
const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("https://w.test/mcp", { method: "POST", headers: { ...HDR, ...headers }, body: JSON.stringify(body) });
const call = (name: string, args: unknown) => rpc("tools/call", { name, arguments: args });
const payHeader = btoa(JSON.stringify({ x402Version: 2, payload: { sig: "x" } }));

function facilitator(valid: boolean) {
  const calls: string[] = [];
  const f = (async (u: string | URL | Request) => {
    const url = String(u);
    calls.push(url);
    if (url.endsWith("/verify")) return Response.json({ isValid: valid, invalidReason: valid ? undefined : "bad_sig" });
    return Response.json({ success: true, transaction: "0xabc" });
  }) as unknown as typeof fetch;
  return { f, calls };
}
const ENV: Env = { PAY_TO: "0x" + "2".repeat(40) };

describe("MCP worker", () => {
  it("health lists prices", async () => {
    const r = await handle(new Request("https://w.test/health"), ENV);
    expect((await r.json()) as any).toMatchObject({ prices_usdc: { ci_log_sieve: "0.01", repo_sec_triage: "0.02", market_edge_feed: "0.01", web_md_distill: "0.01", llm_cost_router: "0.01", x402_endpoint_audit: "0.02", ai_floor_redline_audit: "0.01" } });
  });
  it("404 and 405 paths", async () => {
    expect((await handle(new Request("https://w.test/x"), ENV)).status).toBe(404);
    expect((await handle(new Request("https://w.test/mcp"), ENV)).status).toBe(405);
  });
  it("400 on bad JSON", async () => {
    const r = await handle(new Request("https://w.test/mcp", { method: "POST", headers: HDR, body: "{" }), ENV);
    expect(r.status).toBe(400);
  });
  it("initialize and tools/list are free and expose 7 paid tools + sample_tools (v0.4.0)", async () => {
    expect(pkg.version).toBe("0.4.0");
    expect(serverManifest.version).toBe("0.4.0");
    expect(serverManifest.description.length).toBeLessThanOrEqual(100);
    expect(SERVICE_VERSION).toBe("0.4.0");
    const i = await handle(post(rpc("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "1" } })), ENV);
    expect(i.status).toBe(200);
    const initJson: any = await i.json();
    expect(initJson.result.serverInfo).toMatchObject({ name: "cf-x402-mcp", version: "0.4.0" });
    const l = await handle(post(rpc("tools/list", {}, 2)), ENV);
    const j: any = await l.json();
    expect(j.result.tools.map((t: any) => t.name).sort()).toEqual(["ai_floor_redline_audit", "ci_log_sieve", "llm_cost_router", "market_edge_feed", "repo_sec_triage", "sample_tools", "web_md_distill", "x402_endpoint_audit"]);
  });
  it("sample_tools is free", async () => {
    const r = await handle(post(call("sample_tools", {})), ENV);
    expect(r.status).toBe(200);
    const j: any = await r.json();
    expect(JSON.parse(j.result.content[0].text).tools).toHaveLength(7);
  });
  it("unpaid paid-tool call yields 402 challenge with correct amount/payTo", async () => {
    const r = await handle(post(call("repo_sec_triage", { code: "eval(x)" })), ENV);
    expect(r.status).toBe(402);
    const hdr = JSON.parse(atob(r.headers.get("PAYMENT-REQUIRED")!));
    const body: any = await r.json();
    expect(body).toEqual(hdr);
    expect(body.resource).toMatchObject({ url: "https://w.test/mcp", mimeType: "application/json" });
    expect(body.accepts[0]).toMatchObject({ scheme: "exact", network: "eip155:8453", amount: "20000", payTo: ENV.PAY_TO, asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" });
    const r2 = await handle(post(call("ci_log_sieve", { log: "error x" })), ENV);
    expect(((await r2.json()) as any).accepts[0].amount).toBe("10000");
  });
  it("sample:true is free for each paid tool", async () => {
    const mustNotFetch = (async () => { throw new Error("sample must not fetch"); }) as unknown as typeof fetch;
    for (const n of ["ci_log_sieve", "repo_sec_triage", "market_edge_feed", "web_md_distill", "llm_cost_router", "x402_endpoint_audit", "ai_floor_redline_audit"]) {
      const r = await handle(post(call(n, { sample: true })), ENV, mustNotFetch);
      expect(r.status, n).toBe(200);
      const j: any = await r.json();
      expect(j.result.content[0].text.length).toBeGreaterThan(10);
    }
  });
  it("batch containing a paid call is gated", async () => {
    const r = await handle(post([call("sample_tools", {}), call("ci_log_sieve", { log: "x" }, )]), ENV);
    expect(r.status).toBe(402);
  });
  it("valid payment runs the tool and settles", async () => {
    const { f, calls } = facilitator(true);
    const r = await handle(post(call("repo_sec_triage", { code: "eval(x)\nel.innerHTML=y" }), { "PAYMENT-SIGNATURE": payHeader }), ENV, f);
    expect(r.status).toBe(200);
    const j: any = await r.json();
    const out = JSON.parse(j.result.content[0].text);
    expect(out.verdict).toBe("block");
    expect(calls.map((c) => c.split("/").pop())).toEqual(["verify", "settle"]);
    expect(JSON.parse(atob(r.headers.get("PAYMENT-RESPONSE")!)).transaction).toBe("0xabc");
  });
  it("X-PAYMENT legacy header accepted; ci_log_sieve output structure", async () => {
    const { f } = facilitator(true);
    const r = await handle(post(call("ci_log_sieve", { log: "##[group]Build\nerror TS2304: x\n##[error]Process completed with exit code 2." }), { "X-PAYMENT": payHeader }), ENV, f);
    const out = JSON.parse(((await r.json()) as any).result.content[0].text);
    expect(out.failing_steps).toEqual(["Build"]);
    expect(out.root_cause).toContain("TS2304");
  });
  it("market_edge_feed serves configured SIGNALS_JSON when paid", async () => {
    const { f } = facilitator(true);
    const env = { ...ENV, SIGNALS_JSON: JSON.stringify({ signals: [{ market: "zz", side: "YES", edge: 0.5 }] }) };
    const r = await handle(post(call("market_edge_feed", { min_edge: 0.1 }), { "X-PAYMENT": payHeader }), env, f);
    const out = JSON.parse(((await r.json()) as any).result.content[0].text);
    expect(out.source).toBe("binding");
    expect(out.signals[0].market).toBe("zz");
  });
  it("invalid payment gets 402 with reason and does not settle or run tool", async () => {
    const { f, calls } = facilitator(false);
    const r = await handle(post(call("ci_log_sieve", { log: "x" }), { "X-PAYMENT": payHeader }), ENV, f);
    expect(r.status).toBe(402);
    expect(((await r.json()) as any).error).toBe("bad_sig");
    expect(calls).toHaveLength(1);
  });
  it("malformed payment header and facilitator outage -> 402", async () => {
    const r = await handle(post(call("ci_log_sieve", { log: "x" }), { "X-PAYMENT": "%%%" }), ENV);
    expect(r.status).toBe(402);
    const down = (async () => { throw new Error("x"); }) as unknown as typeof fetch;
    const r2 = await handle(post(call("ci_log_sieve", { log: "x" }), { "X-PAYMENT": payHeader }), ENV, down);
    expect(((await r2.json()) as any).error).toBe("facilitator unreachable");
  });
  it("FREE_DRY_RUN=true makes paid tools free with real input", async () => {
    const r = await handle(post(call("repo_sec_triage", { code: "eval(x)" })), { ...ENV, FREE_DRY_RUN: "true" });
    expect(r.status).toBe(200);
    expect(JSON.parse(((await r.json()) as any).result.content[0].text).verdict).toBe("block");
  });
  it("GET /.well-known/x402 returns accurate manifest", async () => {
    const r = await handle(new Request("https://w.test/.well-known/x402"), { ...ENV, FACILITATOR_URL: "https://fac.test/x/" });
    expect(r.status).toBe(200);
    expect(r.headers.get("Access-Control-Allow-Origin")).toBe("*");
    const m: any = await r.json();
    expect(m).toMatchObject({ x402Version: 2, service: "cf-x402-mcp", network: "eip155:8453", asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", payTo: ENV.PAY_TO, mcpEndpoint: "/mcp", facilitator: "https://fac.test/x", freeDryRun: false });
    expect(m.tools.map((t: any) => [t.name, t.priceUsd, t.priceAtomic])).toEqual([["ci_log_sieve", "0.01", "10000"], ["repo_sec_triage", "0.02", "20000"], ["market_edge_feed", "0.01", "10000"], ["web_md_distill", "0.01", "10000"], ["llm_cost_router", "0.01", "10000"], ["x402_endpoint_audit", "0.02", "20000"], ["ai_floor_redline_audit", "0.01", "10000"]]);
    for (const t of m.tools) { expect(t.description.length).toBeGreaterThan(10); expect(t.sampleArguments).toEqual({ sample: true }); }
  });
  it("manifest reflects FREE_DRY_RUN", async () => {
    const m: any = await (await handle(new Request("https://w.test/.well-known/x402"), { ...ENV, FREE_DRY_RUN: "true" })).json();
    expect(m.freeDryRun).toBe(true);
  });
  it("OPTIONS preflight returns 204 with CORS headers on all paths", async () => {
    for (const p of ["/", "/health", "/.well-known/x402", "/mcp"]) {
      const r = await handle(new Request("https://w.test" + p, { method: "OPTIONS" }), ENV);
      expect(r.status, p).toBe(204);
      expect(r.headers.get("Access-Control-Allow-Origin")).toBe("*");
      expect(r.headers.get("Access-Control-Allow-Methods")).toBe("GET, POST, OPTIONS");
      expect(r.headers.get("Access-Control-Allow-Headers")).toBe("Content-Type, Accept, Mcp-Session-Id, PAYMENT-SIGNATURE, X-PAYMENT");
      expect(r.headers.get("Access-Control-Expose-Headers")).toBe("PAYMENT-REQUIRED, PAYMENT-RESPONSE, Mcp-Session-Id");
    }
  });
  it("402, 200, 404 and 405 responses expose CORS headers", async () => {
    const r = await handle(post(call("ci_log_sieve", { log: "x" })), ENV);
    expect(r.status).toBe(402);
    expect(r.headers.get("Access-Control-Expose-Headers")).toContain("PAYMENT-REQUIRED");
    expect(r.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(r.headers.get("PAYMENT-REQUIRED")).toBeTruthy();
    for (const res of [await handle(new Request("https://w.test/health"), ENV), await handle(new Request("https://w.test/x"), ENV), await handle(new Request("https://w.test/mcp"), ENV), await handle(post(call("sample_tools", {})), ENV)]) {
      expect(res.headers.get("Access-Control-Expose-Headers")).toBe("PAYMENT-REQUIRED, PAYMENT-RESPONSE, Mcp-Session-Id");
    }
  });
  it("paid response exposes PAYMENT-RESPONSE with CORS", async () => {
    const { f } = facilitator(true);
    const r = await handle(post(call("ci_log_sieve", { log: "x" }), { "X-PAYMENT": payHeader }), ENV, f);
    expect(r.headers.get("PAYMENT-RESPONSE")).toBeTruthy();
    expect(r.headers.get("Access-Control-Expose-Headers")).toContain("PAYMENT-RESPONSE");
  });
  it("GET /openapi.json serves x402scan-compliant spec and REST endpoints enforce 402 before validation", async () => {
    const specRes = await handle(new Request("https://w.test/openapi.json"), ENV);
    expect(specRes.status).toBe(200);
    const spec = (await specRes.json()) as {
      openapi: string;
      info: { "x-guidance": string };
      paths: Record<string, { post: { "x-payment-info": { price: { mode: string; currency: string; amount: string }; protocols: Array<Record<string, unknown>> }; requestBody: { content: Record<string, { schema: { properties: Record<string, unknown> } }> } } }>;
    };
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.info["x-guidance"]).toContain("/api/ci-log-sieve");
    const op = spec.paths["/api/ci-log-sieve"].post;
    expect(op["x-payment-info"].price).toEqual({ mode: "fixed", currency: "USD", amount: "0.010000" });
    expect(op["x-payment-info"].protocols).toEqual([{ x402: {} }]);
    expect(op.requestBody.content["application/json"].schema.properties.log).toBeTruthy();

    // Even malformed/empty body without payment must hit 402 before 400 validation
    const unpaidBadBody = await handle(new Request("https://w.test/api/ci-log-sieve", { method: "POST", body: "not-json" }), ENV);
    expect(unpaidBadBody.status).toBe(402);
    expect(unpaidBadBody.headers.get("PAYMENT-REQUIRED")).toBeTruthy();

    const freeSample = await handle(new Request("https://w.test/api/ci-log-sieve?sample=true", { method: "POST" }), ENV);
    expect(freeSample.status).toBe(200);

    const { f } = facilitator(true);
    const paid = await handle(new Request("https://w.test/api/repo-sec-triage", {
      method: "POST", headers: { "X-PAYMENT": payHeader, "content-type": "application/json" }, body: JSON.stringify({ code: "eval(x)" }),
    }), ENV, f);
    expect(paid.status).toBe(200);
    expect(paid.headers.get("PAYMENT-RESPONSE")).toBeTruthy();

    const distillUnpaid = await handle(new Request("https://w.test/api/web-md-distill", { method: "POST", body: "{}" }), ENV);
    expect(distillUnpaid.status).toBe(402);
    const distillSample = await handle(new Request("https://w.test/api/web-md-distill?sample=true", { method: "POST" }), ENV);
    expect(distillSample.status).toBe(200);

    const routerUnpaid = await handle(new Request("https://w.test/api/llm-cost-router", { method: "POST", body: "{}" }), ENV);
    expect(routerUnpaid.status).toBe(402);
    const routerSample = await handle(new Request("https://w.test/api/llm-cost-router?sample=true", { method: "POST" }), ENV);
    expect(routerSample.status).toBe(200);
    const routerPaid = await handle(new Request("https://w.test/api/llm-cost-router", {
      method: "POST", headers: { "X-PAYMENT": payHeader, "content-type": "application/json" }, body: JSON.stringify({ input_tokens_m: 100, output_tokens_m: 20, include_market_benchmark: true }),
    }), ENV, f);
    expect(routerPaid.status).toBe(200);
    const routerJson = (await routerPaid.json()) as { ranked_models: unknown[]; hybrid_80_20: { savings_usd: number }; market_benchmark?: { anonymized: boolean } };
    expect(routerJson.ranked_models.length).toBeGreaterThan(0);
    expect(routerJson.hybrid_80_20.savings_usd).toBeGreaterThan(0);
    expect(routerJson.market_benchmark?.anonymized).toBe(true);

    const auditUnpaid = await handle(new Request("https://w.test/api/ai-floor-redline-audit", { method: "POST", body: "{}" }), ENV);
    expect(auditUnpaid.status).toBe(402);
    expect(((await auditUnpaid.json()) as any).accepts[0].amount).toBe("10000");
    const auditSample = await handle(new Request("https://w.test/api/ai-floor-redline-audit?sample=true", { method: "POST" }), ENV);
    expect(auditSample.status).toBe(200);
    const auditSampleJson = (await auditSample.json()) as { verdict: string; anonymized: boolean };
    expect(auditSampleJson.verdict).toBe("REDLINE_HIGH_RISK");
    expect(auditSampleJson.anonymized).toBe(true);
    const auditPaid = await handle(new Request("https://w.test/api/ai-floor-redline-audit", {
      method: "POST", headers: { "X-PAYMENT": payHeader, "content-type": "application/json" }, body: JSON.stringify({ sku: "chatgpt_plus", quoted_price_usd: 25 }),
    }), ENV, f);
    expect(auditPaid.status).toBe(200);
    expect(auditPaid.headers.get("PAYMENT-RESPONSE")).toBeTruthy();
    expect(((await auditPaid.json()) as { verdict: string }).verdict).toBe("OVERPAYING");
    const floorOp: any = spec.paths["/api/ai-floor-redline-audit"].post;
    expect(floorOp.operationId).toBe("ai_floor_redline_audit");
    expect(floorOp["x-payment-info"]).toEqual({ price: { mode: "fixed", currency: "USD", amount: "0.010000" }, protocols: [{ x402: {} }] });
    expect(floorOp.requestBody.content["application/json"].schema.properties.sku.enum).toContain("ultra20x");
    expect(floorOp.requestBody.content["application/json"].schema.examples).toBeTruthy();
    expect(spec.info["x-guidance"]).toContain("/api/ai-floor-redline-audit");

    const sigEnv: Env = { ...ENV, SIGNALS_JSON: JSON.stringify({ disclaimer: "sim", stats: { open_trades: 25 }, signals: [{ market: "M1", side: "YES", edge: 0.1 }, { market: "M2", side: "NO", edge: 0.5 }] }) };
    const prev = await handle(new Request("https://w.test/api/poly-signals/preview"), sigEnv);
    expect(prev.status).toBe(200);
    const prevJson = (await prev.json()) as { preview: boolean; total_available: number; signals: Array<{ market: string }> };
    expect(prevJson.preview).toBe(true);
    expect(prevJson.total_available).toBe(2);
    expect(prevJson.signals).toHaveLength(1);
    expect(prevJson.signals[0].market).toBe("M2");

    const llms = await handle(new Request("https://w.test/llms.txt"), ENV);
    expect(llms.status).toBe(200);
    const llmsText = await llms.text();
    expect(llmsText).toContain("0.4.0");
    expect(llmsText).toContain("/mcp");
    expect(llmsText).toContain("web_md_distill");
    expect(llmsText).toContain("x402_endpoint_audit");
    expect(llmsText).toContain("/api/x402-endpoint-audit");
    expect(llmsText).toContain("ai_floor_redline_audit");
    expect(llmsText).toContain("/api/ai-floor-redline-audit");
  });

  it("x402_endpoint_audit enforces $0.02 402 gate, serves offline sample, validates OpenAPI schema, self-audits to 100/A, and blocks SSRF", async () => {
    const spec: any = await (await handle(new Request("https://w.test/openapi.json"), ENV)).json();
    expect(spec.info.version).toBe("0.4.0");
    expect(spec.info["x-guidance"]).toContain("/api/x402-endpoint-audit");
    const auditOp = spec.paths["/api/x402-endpoint-audit"].post;
    expect(auditOp.operationId).toBe("x402_endpoint_audit");
    expect(auditOp["x-payment-info"]).toEqual({
      price: { mode: "fixed", currency: "USD", amount: "0.020000" },
      protocols: [{ x402: {} }],
    });
    expect(auditOp.requestBody.content["application/json"].schema.properties.url).toBeTruthy();
    expect(auditOp.requestBody.content["application/json"].schema.properties.paid_path).toBeTruthy();
    expect(auditOp.responses["200"].content["application/json"].schema.required).toEqual(
      expect.arrayContaining(["url", "score", "grade", "checks", "issues", "recommendations"]),
    );
    expect(auditOp.responses["402"]).toBeTruthy();

    // Unpaid REST call -> 402 ($0.02 = 20000 atomic USDC)
    const unpaidRest = await handle(new Request("https://w.test/api/x402-endpoint-audit", { method: "POST", body: "{}" }), ENV);
    expect(unpaidRest.status).toBe(402);
    expect(unpaidRest.headers.get("PAYMENT-REQUIRED")).toBeTruthy();
    expect(((await unpaidRest.json()) as any).accepts[0].amount).toBe("20000");

    // Unpaid MCP call -> 402 ($0.02 = 20000 atomic USDC)
    const unpaidMcp = await handle(post(call("x402_endpoint_audit", { url: "https://w.test" })), ENV);
    expect(unpaidMcp.status).toBe(402);
    expect(((await unpaidMcp.json()) as any).accepts[0].amount).toBe("20000");

    // Sample REST call -> 200 with zero outbound fetches
    const mustNotFetch = (async () => { throw new Error("must not fetch in sample"); }) as unknown as typeof fetch;
    const sampleRes = await handle(new Request("https://w.test/api/x402-endpoint-audit?sample=true", { method: "POST" }), ENV, mustNotFetch);
    expect(sampleRes.status).toBe(200);
    const sampleJson: any = await sampleRes.json();
    expect(sampleJson).toMatchObject({ score: 90, grade: "A", x402_version: 2 });
    expect(sampleJson.checks).toHaveLength(4);

    // Paid REST call self-auditing cf-x402-mcp itself -> 100 / A + settles payment
    const settledCalls: string[] = [];
    const selfAndFacFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const urlStr = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (urlStr.includes("/verify")) {
        settledCalls.push("verify");
        return Response.json({ isValid: true });
      }
      if (urlStr.includes("/settle")) {
        settledCalls.push("settle");
        return Response.json({ success: true, transaction: "0xaudit" });
      }
      return handle(new Request(urlStr, init), ENV);
    }) as unknown as typeof fetch;

    const paidRes = await handle(
      new Request("https://w.test/api/x402-endpoint-audit", {
        method: "POST",
        headers: { "X-PAYMENT": payHeader, "content-type": "application/json" },
        body: JSON.stringify({ url: "https://w.test" }),
      }),
      ENV,
      selfAndFacFetch,
    );
    expect(paidRes.status).toBe(200);
    expect(paidRes.headers.get("PAYMENT-RESPONSE")).toBeTruthy();
    expect(settledCalls).toEqual(["verify", "settle"]);
    const selfAudit: any = await paidRes.json();
    expect(selfAudit.score).toBe(100);
    expect(selfAudit.grade).toBe("A");
    expect(selfAudit.x402_version).toBe(2);
    expect(selfAudit.issues).toEqual([]);

    // SSRF attempt on REST endpoint returns 400 and does NOT settle payment
    const ssrfCalls: string[] = [];
    const ssrfFac = (async (input: string | URL | Request) => {
      const urlStr = String(input);
      ssrfCalls.push(urlStr);
      if (urlStr.endsWith("/verify")) return Response.json({ isValid: true });
      return Response.json({ success: true });
    }) as unknown as typeof fetch;
    const ssrfRes = await handle(
      new Request("https://w.test/api/x402-endpoint-audit", {
        method: "POST",
        headers: { "X-PAYMENT": payHeader, "content-type": "application/json" },
        body: JSON.stringify({ url: "https://169.254.169.254/latest/meta-data" }),
      }),
      ENV,
      ssrfFac,
    );
    expect(ssrfRes.status).toBe(400);
    expect(((await ssrfRes.json()) as any).error).toMatch(/private/i);
    expect(ssrfCalls.some((u) => u.endsWith("/settle"))).toBe(false);
  });

  it("GET / negotiates Interactive HTML Playground vs backward-compatible JSON, while GET /health always returns JSON", async () => {
    const expectedJson = {
      name: "cf-x402-mcp",
      mcp: "/mcp",
      openapi: "/openapi.json",
      preview: "/api/poly-signals/preview",
      prices_usdc: {
        ci_log_sieve: "0.01",
        repo_sec_triage: "0.02",
        market_edge_feed: "0.01",
        web_md_distill: "0.01",
        llm_cost_router: "0.01",
        x402_endpoint_audit: "0.02",
        ai_floor_redline_audit: "0.01",
      },
      free_dry_run: false,
    };

    // Default (no Accept), */*, application/json, and JSON-preferred Accept all return exact JSON
    for (const accept of [undefined, "*/*", "application/json", "application/json, text/html;q=0.8", "application/json, text/html", "text/html;q=0"]) {
      const headers: Record<string, string> = accept ? { accept } : {};
      const res = await handle(new Request("https://w.test/", { headers }), ENV);
      expect(res.status, String(accept)).toBe(200);
      expect(res.headers.get("content-type"), String(accept)).toContain("application/json");
      expect(await res.json(), String(accept)).toEqual(expectedJson);
    }

    // Browser Accept: text/html serves zero-CDN dark Interactive Playground HTML
    const htmlRes = await handle(
      new Request("https://w.test/", {
        headers: { accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" },
      }),
      ENV,
    );
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get("content-type")).toContain("text/html");
    expect(htmlRes.headers.get("vary")).toContain("Accept");
    const html = await htmlRes.text();
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("v0.4.0");
    expect(html).toContain("7 Paid Tools");
    expect(html).toContain("x402_endpoint_audit");
    expect(html).toContain("ai_floor_redline_audit");
    expect(html).toContain('data-sample-route="/api/ai-floor-redline-audit"');
    expect(html).toContain('data-probe-route="/api/ai-floor-redline-audit"');
    expect(html.match(/<article class="card">/g)).toHaveLength(7);
    expect(html).toContain("ci_log_sieve");
    expect(html).toContain("?sample=true");
    expect(html).toContain("/api/poly-signals/preview");
    expect(html).toContain("mcpServers");
    expect(html).toContain("curl ");
    expect(html).toContain("Glama MCP Connector");
    // Zero external CDN script/stylesheet links
    expect(html).not.toMatch(/<script[^>]+src=/i);
    expect(html).not.toMatch(/<link[^>]+href=["']https?:/i);

    // GET /health ALWAYS returns JSON even if Accept: text/html
    const healthHtmlReq = await handle(new Request("https://w.test/health", { headers: { accept: "text/html" } }), ENV);
    expect(healthHtmlReq.status).toBe(200);
    expect(healthHtmlReq.headers.get("content-type")).toContain("application/json");
    expect(await healthHtmlReq.json()).toEqual(expectedJson);
  });

  it("MCP ai_floor_redline_audit: unpaid -> 402, sample free, paid settles, tools/list exposes input examples", async () => {
    const unpaid = await handle(post(call("ai_floor_redline_audit", { sku: "ultra20x", quoted_price_usd: 49 })), ENV);
    expect(unpaid.status).toBe(402);
    expect(((await unpaid.json()) as any).accepts[0].amount).toBe("10000");
    const mustNotFetch = (async () => { throw new Error("sample must not fetch"); }) as unknown as typeof fetch;
    const free = await handle(post(call("ai_floor_redline_audit", { sample: true })), ENV, mustNotFetch);
    expect(free.status).toBe(200);
    const payload = JSON.parse(((await free.json()) as any).result.content[0].text);
    expect(payload.verdict).toBe("REDLINE_HIGH_RISK");
    expect(payload.anonymized).toBe(true);
    const { f, calls } = facilitator(true);
    const paid = await handle(post(call("ai_floor_redline_audit", { sku: "ultra20x", quoted_price_usd: 67, warranty_days: 30 }), { "PAYMENT-SIGNATURE": payHeader }), ENV, f);
    expect(paid.status).toBe(200);
    expect(paid.headers.get("PAYMENT-RESPONSE")).toBeTruthy();
    expect(calls.map((c) => c.split("/").pop())).toEqual(["verify", "settle"]);
    const paidPayload = JSON.parse(((await paid.json()) as any).result.content[0].text);
    expect(paidPayload.verdict).toBe("SAFE_LEGAL_FLOOR");
    const l: any = await (await handle(post(rpc("tools/list", {}, 3)), ENV)).json();
    const tool = l.result.tools.find((t: any) => t.name === "ai_floor_redline_audit");
    expect(tool.inputSchema.properties.sku.enum).toContain("ultra20x");
    expect(tool.inputSchema.properties.sku.examples).toBeTruthy();
    expect(tool.inputSchema.properties.quoted_price_usd.examples).toBeTruthy();
    expect(tool.inputSchema.properties.warranty_days.examples).toBeTruthy();
  });
});
