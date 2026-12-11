import { describe, it, expect } from "vitest";
import pkg from "../package.json";
import serverManifest from "../server.json";
import { discoveryManifest, handle, type Env } from "../src/index";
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
  it("health lists prices and version", async () => {
    const r = await handle(new Request("https://w.test/health"), ENV);
    expect((await r.json()) as any).toMatchObject({
      name: "cf-x402-mcp",
      version: SERVICE_VERSION,
      prices_usdc: { ci_log_sieve: "0.01", repo_sec_triage: "0.02", market_edge_feed: "0.01", web_md_distill: "0.01", llm_cost_router: "0.01", x402_endpoint_audit: "0.02", ai_floor_redline_audit: "0.01" },
    });
  });
  it("404 and 405 paths", async () => {
    expect((await handle(new Request("https://w.test/x"), ENV)).status).toBe(404);
    expect((await handle(new Request("https://w.test/mcp"), ENV)).status).toBe(405);
  });
  it("400 on bad JSON", async () => {
    const r = await handle(new Request("https://w.test/mcp", { method: "POST", headers: HDR, body: "{" }), ENV);
    expect(r.status).toBe(400);
  });
  it("initialize and tools/list are free and expose 7 paid tools + sample_tools with annotations (v0.4.2)", async () => {
    expect(pkg.version).toBe("0.4.2");
    expect(serverManifest.version).toBe("0.4.2");
    expect(serverManifest.description.length).toBeLessThanOrEqual(100);
    expect(SERVICE_VERSION).toBe("0.4.2");
    const i = await handle(post(rpc("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "1" } })), ENV);
    expect(i.status).toBe(200);
    const initJson: any = await i.json();
    expect(initJson.result.serverInfo).toMatchObject({ name: "cf-x402-mcp", version: "0.4.2" });
    const l = await handle(post(rpc("tools/list", {}, 2)), ENV);
    const j: any = await l.json();
    const paidNames = ["ai_floor_redline_audit", "ci_log_sieve", "llm_cost_router", "market_edge_feed", "repo_sec_triage", "web_md_distill", "x402_endpoint_audit"];
    expect(j.result.tools.map((t: any) => t.name).sort()).toEqual([...paidNames, "sample_tools"].sort());
    for (const tool of j.result.tools) {
      expect(typeof tool.title).toBe("string");
      expect(tool.title.length).toBeGreaterThan(2);
      if (tool.name === "sample_tools") {
        expect(tool.annotations).toEqual({
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        });
      } else {
        expect(tool.annotations, tool.name).toEqual({
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: true,
        });
      }
    }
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
  it("batch containing a paid call is gated when unpaid, and rejected with 400 -32600 + zero settle when paid", async () => {
    const r = await handle(post([call("sample_tools", {}), call("ci_log_sieve", { log: "x" })]), ENV);
    expect(r.status).toBe(402);

    // (a1) Paid tool + bogus method in one batch must NEVER execute or bypass settle
    const { f: f1, calls: calls1 } = facilitator(true);
    const paidMixed = await handle(
      post(
        [
          { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "ci_log_sieve", arguments: { log: "error x" } } },
          { jsonrpc: "2.0", id: 2, method: "bogus/method" },
        ],
        { "PAYMENT-SIGNATURE": payHeader },
      ),
      ENV,
      f1,
    );
    expect(paidMixed.status).toBe(400);
    expect(paidMixed.headers.get("PAYMENT-RESPONSE")).toBeNull();
    expect(((await paidMixed.json()) as any)).toMatchObject({
      jsonrpc: "2.0",
      error: { code: -32600, message: "Paid tools/call cannot be batched; send one request per payment" },
      id: null,
    });
    expect(calls1.map((c) => c.split("/").pop())).toEqual(["verify"]);

    // (a2) Multiple paid tools in one batch must also be rejected with 400 -32600 and zero settle
    const { f: f2, calls: calls2 } = facilitator(true);
    const multiPaid = await handle(
      post(
        [
          { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "ci_log_sieve", arguments: { log: "error a" } } },
          { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "x402_endpoint_audit", arguments: { url: "https://w.test" } } },
        ],
        { "PAYMENT-SIGNATURE": payHeader },
      ),
      ENV,
      f2,
    );
    expect(multiPaid.status).toBe(400);
    expect(multiPaid.headers.get("PAYMENT-RESPONSE")).toBeNull();
    expect(((await multiPaid.json()) as any).error.code).toBe(-32600);
    expect(calls2.map((c) => c.split("/").pop())).toEqual(["verify"]);
  });
  it("paid tools/call notification without valid request id returns 202 and never settles", async () => {
    const { f, calls } = facilitator(true);
    const notifRes = await handle(
      post(
        { jsonrpc: "2.0", method: "tools/call", params: { name: "ci_log_sieve", arguments: { log: "error x" } } },
        { "PAYMENT-SIGNATURE": payHeader },
      ),
      ENV,
      f,
    );
    expect(notifRes.status).toBe(202);
    expect(notifRes.headers.get("PAYMENT-RESPONSE")).toBeNull();
    expect(calls).toEqual([]);

    // Non-integer or null id is also never treated as a chargeable JSON-RPC request
    for (const badId of [null, 1.5]) {
      const { f: fBad, calls: callsBad } = facilitator(true);
      const resBad = await handle(
        post(
          { jsonrpc: "2.0", id: badId, method: "tools/call", params: { name: "ci_log_sieve", arguments: { log: "error x" } } },
          { "PAYMENT-SIGNATURE": payHeader },
        ),
        ENV,
        fBad,
      );
      expect(resBad.headers.get("PAYMENT-RESPONSE")).toBeNull();
      expect(callsBad).toEqual([]);
    }
  });
  it("all 8 MCP tools pass TDQS imperative-verb, zero-parenthesis, and tightened Zod schema checks", async () => {
    const l = await handle(post(rpc("tools/list", {}, 9)), ENV);
    expect(l.status).toBe(200);
    const j: any = await l.json();
    const expectedStarts: Record<string, string> = {
      ci_log_sieve: "Compress",
      repo_sec_triage: "Scan",
      market_edge_feed: "Query",
      web_md_distill: "Convert",
      llm_cost_router: "Rank",
      x402_endpoint_audit: "Audit",
      ai_floor_redline_audit: "Evaluate",
      sample_tools: "List",
    };
    const byName = Object.fromEntries(j.result.tools.map((t: any) => [t.name, t]));
    expect(Object.keys(byName).sort()).toEqual(Object.keys(expectedStarts).sort());
    for (const [name, verb] of Object.entries(expectedStarts)) {
      const desc: string = byName[name].description;
      expect(desc, name).toMatch(new RegExp(`^${verb}\\b`));
      expect(desc, name).not.toMatch(/^(Paid|Free)\b/i);
      expect(desc, name).not.toMatch(/[()]/);
      if (name !== "sample_tools") {
        expect(desc, name).toContain("x402");
        expect(desc, name).toContain("sample=true");
      }
    }
    expect(byName.llm_cost_router.inputSchema.properties.capability.enum).toEqual([
      "all",
      "coding",
      "reasoning",
      "general",
      "tool_use",
      "long_context",
    ]);
    expect(byName.ci_log_sieve.inputSchema.properties.log.minLength).toBe(1);
    expect(byName.repo_sec_triage.inputSchema.properties.code.minLength).toBe(1);
    expect(byName.market_edge_feed.inputSchema.properties.city.minLength).toBe(1);
    expect(byName.x402_endpoint_audit.inputSchema.properties.paid_path.minLength).toBe(1);
    expect(byName.web_md_distill.inputSchema.properties.url.maxLength).toBe(2048);
    expect(byName.x402_endpoint_audit.inputSchema.properties.url.maxLength).toBe(2048);
    expect(byName.ai_floor_redline_audit.inputSchema.properties.sku.enum).toContain("ultra20x");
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
  it("GET /.well-known/x402 returns accurate manifest with resources, endpoints, and backward-compatible tools", async () => {
    const r = await handle(new Request("https://w.test/.well-known/x402"), { ...ENV, FACILITATOR_URL: "https://fac.test/x/" });
    expect(r.status).toBe(200);
    expect(r.headers.get("Access-Control-Allow-Origin")).toBe("*");
    const m: any = await r.json();
    expect(m).toMatchObject({ x402Version: 2, service: "cf-x402-mcp", network: "eip155:8453", asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", payTo: ENV.PAY_TO, mcpEndpoint: "/mcp", facilitator: "https://fac.test/x", freeDryRun: false });
    expect(m.resources).toEqual([
      "https://w.test/api/ci-log-sieve",
      "https://w.test/api/repo-sec-triage",
      "https://w.test/api/market-edge-feed",
      "https://w.test/api/web-md-distill",
      "https://w.test/api/llm-cost-router",
      "https://w.test/api/x402-endpoint-audit",
      "https://w.test/api/ai-floor-redline-audit",
    ]);
    expect(m.endpoints).toEqual({
      free: {
        mcp: "https://w.test/mcp",
        manifest: "https://w.test/.well-known/x402",
        openapi: "https://w.test/openapi.json",
        llms: "https://w.test/llms.txt",
        health: "https://w.test/health",
        preview: "https://w.test/api/poly-signals/preview",
      },
      paid: {
        ci_log_sieve: "https://w.test/api/ci-log-sieve",
        repo_sec_triage: "https://w.test/api/repo-sec-triage",
        market_edge_feed: "https://w.test/api/market-edge-feed",
        web_md_distill: "https://w.test/api/web-md-distill",
        llm_cost_router: "https://w.test/api/llm-cost-router",
        x402_endpoint_audit: "https://w.test/api/x402-endpoint-audit",
        ai_floor_redline_audit: "https://w.test/api/ai-floor-redline-audit",
      },
    });
    expect(m.tools.map((t: any) => [t.name, t.priceUsd, t.priceAtomic])).toEqual([["ci_log_sieve", "0.01", "10000"], ["repo_sec_triage", "0.02", "20000"], ["market_edge_feed", "0.01", "10000"], ["web_md_distill", "0.01", "10000"], ["llm_cost_router", "0.01", "10000"], ["x402_endpoint_audit", "0.02", "20000"], ["ai_floor_redline_audit", "0.01", "10000"]]);
    for (const t of m.tools) {
      expect(t.description.length).toBeGreaterThan(10);
      expect(t.sampleArguments).toEqual({ sample: true });
      expect(t.endpoint).toMatch(/^https:\/\/w\.test\/api\//);
    }

    // Every declared resource must answer HTTP 402 before JSON body validation (gold-402 + x402 v2)
    for (const resourceUrl of m.resources as string[]) {
      const probe = await handle(new Request(resourceUrl, { method: "POST", body: "not-json" }), ENV);
      expect(probe.status, resourceUrl).toBe(402);
      expect(probe.headers.get("PAYMENT-REQUIRED"), resourceUrl).toBeTruthy();
      expect(probe.headers.get("Access-Control-Expose-Headers"), resourceUrl).toContain("PAYMENT-REQUIRED");
    }

    // Calling discoveryManifest(env) without origin preserves relative paths
    const rel = discoveryManifest(ENV);
    expect(rel.resources).toEqual([
      "/api/ci-log-sieve",
      "/api/repo-sec-triage",
      "/api/market-edge-feed",
      "/api/web-md-distill",
      "/api/llm-cost-router",
      "/api/x402-endpoint-audit",
      "/api/ai-floor-redline-audit",
    ]);
    expect(rel.endpoints.free.mcp).toBe("/mcp");
    expect(rel.endpoints.paid.x402_endpoint_audit).toBe("/api/x402-endpoint-audit");
    expect(rel.endpoints.paid.ai_floor_redline_audit).toBe("/api/ai-floor-redline-audit");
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
      paths: Record<string, { post: { operationId: string; "x-payment-info": { price: { mode: string; currency: string; amount: string }; protocols: Array<Record<string, unknown>> }; requestBody: { content: Record<string, { schema: { properties: Record<string, unknown> } }> }; responses: Record<string, unknown> } }>;
    };
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.info["x-guidance"]).toContain("/api/ci-log-sieve");
    const expectedRoutes: Array<[string, string]> = [
      ["/api/ci-log-sieve", "0.010000"],
      ["/api/repo-sec-triage", "0.020000"],
      ["/api/market-edge-feed", "0.010000"],
      ["/api/poly-signals", "0.010000"],
      ["/api/web-md-distill", "0.010000"],
      ["/api/llm-cost-router", "0.010000"],
      ["/api/x402-endpoint-audit", "0.020000"],
      ["/api/ai-floor-redline-audit", "0.010000"],
    ];
    const opIds = new Set<string>();
    for (const [routePath, expectedAmount] of expectedRoutes) {
      const routeOp = spec.paths[routePath]?.post;
      expect(routeOp, routePath).toBeTruthy();
      expect(routeOp["x-payment-info"]).toEqual({
        price: { mode: "fixed", currency: "USD", amount: expectedAmount },
        protocols: [{ x402: {} }],
      });
      expect(routeOp.requestBody.content["application/json"].schema.properties, routePath).toBeTruthy();
      expect(routeOp.responses["200"], routePath).toBeTruthy();
      expect(routeOp.responses["402"], routePath).toBeTruthy();
      opIds.add(routeOp.operationId);
    }
    expect(opIds.size).toBe(expectedRoutes.length);
    const op = spec.paths["/api/ci-log-sieve"].post;
    expect(op.requestBody.content["application/json"].schema.properties.log).toBeTruthy();

    // OpenAPI response schemas match live runtime output (including nullable types and repo_sec_triage fields)
    const ciResSchema = (op.responses["200"] as any).content["application/json"].schema;
    expect(ciResSchema.properties.root_cause.type).toEqual(["string", "null"]);

    const secResSchema = (spec.paths["/api/repo-sec-triage"].post.responses["200"] as any).content["application/json"].schema;
    expect(secResSchema.required).toEqual(["total_findings", "by_severity", "findings", "verdict"]);
    expect(secResSchema.properties).toHaveProperty("total_findings");
    expect(secResSchema.properties).toHaveProperty("by_severity");
    expect(secResSchema.properties).toHaveProperty("findings");
    expect(secResSchema.properties).toHaveProperty("verdict");
    expect(secResSchema.properties).not.toHaveProperty("finding_count");

    const auditResSchema = (spec.paths["/api/x402-endpoint-audit"].post.responses["200"] as any).content["application/json"].schema;
    expect(auditResSchema.properties.x402_version.type).toEqual(["integer", "null"]);

    const secSample = await handle(new Request("https://w.test/api/repo-sec-triage?sample=true", { method: "POST" }), ENV);
    expect(secSample.status).toBe(200);
    const secSampleJson = (await secSample.json()) as Record<string, unknown>;
    for (const reqKey of secResSchema.required as string[]) {
      expect(secSampleJson).toHaveProperty(reqKey);
    }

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
    expect(llmsText).toContain("0.4.2");
    expect(llmsText).toContain("/mcp");
    expect(llmsText).toContain("web_md_distill");
    expect(llmsText).toContain("x402_endpoint_audit");
    expect(llmsText).toContain("/api/x402-endpoint-audit");
    expect(llmsText).toContain("ai_floor_redline_audit");
    expect(llmsText).toContain("/api/ai-floor-redline-audit");
  });

  it("x402_endpoint_audit enforces $0.02 402 gate, serves offline sample, validates OpenAPI schema, self-audits to 100/A, and blocks SSRF", async () => {
    const spec: any = await (await handle(new Request("https://w.test/openapi.json"), ENV)).json();
    expect(spec.info.version).toBe("0.4.2");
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

    // SSRF attempt on MCP endpoint must also NOT settle payment
    const mcpSsrfCalls: string[] = [];
    const mcpSsrfFac = (async (input: string | URL | Request) => {
      const urlStr = String(input);
      mcpSsrfCalls.push(urlStr);
      if (urlStr.endsWith("/verify")) return Response.json({ isValid: true });
      return Response.json({ success: true });
    }) as unknown as typeof fetch;
    const mcpSsrfRes = await handle(
      post(call("x402_endpoint_audit", { url: "https://169.254.169.254/latest/meta-data" }), { "X-PAYMENT": payHeader }),
      ENV,
      mcpSsrfFac,
    );
    expect(mcpSsrfRes.headers.get("PAYMENT-RESPONSE")).toBeNull();
    expect(mcpSsrfCalls.some((u) => u.endsWith("/settle"))).toBe(false);
  });

  it("GET / negotiates Interactive HTML Playground vs backward-compatible JSON, while GET /health always returns JSON", async () => {
    const expectedJson = {
      name: "cf-x402-mcp",
      version: "0.4.2",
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
    expect(html).toContain("v0.4.2");
    expect(html).toContain("7 Paid Tools");
    expect(html).toContain("x402_endpoint_audit");
    expect(html).toContain("ai_floor_redline_audit");
    expect(html).toContain('data-sample-route="/api/ai-floor-redline-audit"');
    expect(html).toContain(">Glama Connector<");
    expect(html.match(/<article class="card">/g)).toHaveLength(7);
    expect(html).toContain("ci_log_sieve");
    expect(html).toContain("?sample=true");
    expect(html).toContain("/api/poly-signals/preview");
    expect(html).toContain("mcpServers");
    expect(html).toContain("curl ");
    expect(html).toContain("https://glama.ai/mcp/connectors/io.github.xgbtxy/cf-x402-mcp");
    // Zero external CDN script/stylesheet links
    expect(html).not.toMatch(/<script[^>]+src=/i);
    expect(html).not.toMatch(/<link[^>]+href=["']https?:/i);

    // GET /health ALWAYS returns JSON even if Accept: text/html
    const healthHtmlReq = await handle(new Request("https://w.test/health", { headers: { accept: "text/html" } }), ENV);
    expect(healthHtmlReq.status).toBe(200);
    expect(healthHtmlReq.headers.get("content-type")).toContain("application/json");
    expect(await healthHtmlReq.json()).toEqual(expectedJson);
  });

  it("web_md_distill blocks redirect SSRF and IPv4-mapped IPv6 on REST/MCP without settling payment", async () => {
    const called: string[] = [];
    const redirectFac = (async (input: string | URL | Request) => {
      const urlStr = String(input);
      called.push(urlStr);
      if (urlStr.endsWith("/verify")) return Response.json({ isValid: true });
      if (urlStr.endsWith("/settle")) return Response.json({ success: true });
      if (urlStr.includes("169.254.169.254") || urlStr.includes("127.0.0.1")) {
        throw new Error("SSRF LEAK: private redirect target contacted!");
      }
      return new Response(null, { status: 302, headers: { location: "https://169.254.169.254/latest/meta-data" } });
    }) as unknown as typeof fetch;

    const restRes = await handle(
      new Request("https://w.test/api/web-md-distill", {
        method: "POST",
        headers: { "X-PAYMENT": payHeader, "content-type": "application/json" },
        body: JSON.stringify({ url: "https://redir.example.com/start" }),
      }),
      ENV,
      redirectFac,
    );
    expect(restRes.status).toBe(400);
    expect(((await restRes.json()) as any).error).toMatch(/private/i);
    expect(restRes.headers.get("PAYMENT-RESPONSE")).toBeNull();
    expect(called.some((u) => u.endsWith("/settle"))).toBe(false);
    expect(called.some((u) => u.includes("169.254.169.254"))).toBe(false);
  });

  it("fails closed with 402 on REST and MCP if facilitator /settle fails", async () => {
    const settleFailFac = (async (input: string | URL | Request) => {
      const urlStr = String(input);
      if (urlStr.endsWith("/verify")) return Response.json({ isValid: true });
      return Response.json({ success: false, errorReason: "insufficient_balance" });
    }) as unknown as typeof fetch;

    const restRes = await handle(
      new Request("https://w.test/api/ci-log-sieve", {
        method: "POST",
        headers: { "PAYMENT-SIGNATURE": payHeader, "content-type": "application/json" },
        body: JSON.stringify({ log: "error TS2304: x" }),
      }),
      ENV,
      settleFailFac,
    );
    expect(restRes.status).toBe(402);
    expect(restRes.headers.get("PAYMENT-RESPONSE")).toBeNull();
    expect(restRes.headers.get("PAYMENT-REQUIRED")).toBeTruthy();
    expect(((await restRes.json()) as any).error).toBe("insufficient_balance");

    const settle502Fac = (async (input: string | URL | Request) => {
      const urlStr = String(input);
      if (urlStr.endsWith("/verify")) return Response.json({ isValid: true });
      return new Response("bad gateway", { status: 502 });
    }) as unknown as typeof fetch;

    const mcpRes = await handle(
      post(call("ci_log_sieve", { log: "error TS2304: x" }), { "PAYMENT-SIGNATURE": payHeader }),
      ENV,
      settle502Fac,
    );
    expect(mcpRes.status).toBe(402);
    expect(mcpRes.headers.get("PAYMENT-RESPONSE")).toBeNull();
    expect(mcpRes.headers.get("PAYMENT-REQUIRED")).toBeTruthy();
    expect(((await mcpRes.json()) as any).error).toContain("HTTP 502");
  });

  it("MCP & REST ai_floor_redline_audit: fails closed on /settle, warns on non-numeric inputs, and exposes Glama schema + examples", async () => {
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

    // Non-numeric REST inputs emit explicit input_warnings instead of being silently swallowed
    const nonNumRes = await handle(
      new Request("https://w.test/api/ai-floor-redline-audit", {
        method: "POST",
        headers: { "PAYMENT-SIGNATURE": payHeader, "content-type": "application/json" },
        body: JSON.stringify({ sku: "ultra20x", quoted_price_usd: "49", warranty_days: "30" }),
      }),
      ENV,
      facilitator(true).f,
    );
    expect(nonNumRes.status).toBe(200);
    const nonNumJson = (await nonNumRes.json()) as { input_warnings: string[]; request: { quoted_price_usd: unknown } };
    expect(nonNumJson.request.quoted_price_usd).toBeNull();
    expect(nonNumJson.input_warnings).toHaveLength(2);

    // Fail-closed /settle on /api/ai-floor-redline-audit
    const settleFailFac = (async (input: string | URL | Request) => {
      const urlStr = String(input);
      if (urlStr.endsWith("/verify")) return Response.json({ isValid: true });
      return Response.json({ success: false, errorReason: "settle_rejected" });
    }) as unknown as typeof fetch;
    const failRes = await handle(
      new Request("https://w.test/api/ai-floor-redline-audit", {
        method: "POST",
        headers: { "PAYMENT-SIGNATURE": payHeader, "content-type": "application/json" },
        body: JSON.stringify({ sku: "ultra20x", quoted_price_usd: 67, warranty_days: 30 }),
      }),
      ENV,
      settleFailFac,
    );
    expect(failRes.status).toBe(402);
    expect(failRes.headers.get("PAYMENT-RESPONSE")).toBeNull();
    expect(failRes.headers.get("PAYMENT-REQUIRED")).toBeTruthy();
    expect(((await failRes.json()) as any).error).toBe("settle_rejected");

    const l: any = await (await handle(post(rpc("tools/list", {}, 3)), ENV)).json();
    const tool = l.result.tools.find((t: any) => t.name === "ai_floor_redline_audit");
    expect(tool.title).toBe("AI Floor-Price Redline Audit");
    expect(tool.annotations).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    });
    expect(tool.inputSchema.properties.sku.enum).toContain("ultra20x");
    expect(tool.inputSchema.properties.sku.examples).toBeTruthy();
    expect(tool.inputSchema.properties.quoted_price_usd.examples).toBeTruthy();
    expect(tool.inputSchema.properties.warranty_days.examples).toBeTruthy();
  });

  it("supports @x402/mcp _meta['x402/payment'] (object & base64) and emits result._meta['x402/payment-response']", async () => {
    const paymentObj = { x402Version: 2, payload: { sig: "0xmcp" } };

    // 1) Object _meta["x402/payment"] without HTTP payment header
    const { f: f1, calls: c1 } = facilitator(true);
    const resObj = await handle(
      post({
        jsonrpc: "2.0",
        id: 41,
        method: "tools/call",
        params: {
          name: "ci_log_sieve",
          arguments: { log: "##[group]Build\nerror TS2304: x\n##[error]Process completed with exit code 2." },
          _meta: { "x402/payment": paymentObj },
        },
      }),
      ENV,
      f1,
    );
    expect(resObj.status).toBe(200);
    expect(c1.map((u) => u.split("/").pop())).toEqual(["verify", "settle"]);
    expect(JSON.parse(atob(resObj.headers.get("PAYMENT-RESPONSE")!)).transaction).toBe("0xabc");
    const jsonObj: any = await resObj.json();
    expect(jsonObj.result._meta["x402/payment-response"]).toEqual({ success: true, transaction: "0xabc" });
    expect(JSON.parse(jsonObj.result.content[0].text).failing_steps).toEqual(["Build"]);

    // 2) Base64 _meta["x402/payment"] without HTTP payment header
    const { f: f2, calls: c2 } = facilitator(true);
    const resB64 = await handle(
      post({
        jsonrpc: "2.0",
        id: 42,
        method: "tools/call",
        params: {
          name: "ci_log_sieve",
          arguments: { log: "error x" },
          _meta: { "x402/payment": payHeader },
        },
      }),
      ENV,
      f2,
    );
    expect(resB64.status).toBe(200);
    expect(c2.map((u) => u.split("/").pop())).toEqual(["verify", "settle"]);
    expect(((await resB64.json()) as any).result._meta["x402/payment-response"]).toEqual({ success: true, transaction: "0xabc" });

    // 3) HTTP header PAYMENT-SIGNATURE also injects result._meta["x402/payment-response"]
    const { f: f3 } = facilitator(true);
    const resHdr = await handle(post(call("ci_log_sieve", { log: "error y" }), { "PAYMENT-SIGNATURE": payHeader }), ENV, f3);
    expect(resHdr.status).toBe(200);
    expect(((await resHdr.json()) as any).result._meta["x402/payment-response"]).toEqual({ success: true, transaction: "0xabc" });

    // 4) Malformed _meta["x402/payment"] fails closed with 402 and never calls facilitator
    const { f: fBad, calls: cBad } = facilitator(true);
    const badMeta = await handle(
      post({
        jsonrpc: "2.0",
        id: 43,
        method: "tools/call",
        params: {
          name: "ci_log_sieve",
          arguments: { log: "error z" },
          _meta: { "x402/payment": "%%%not-base64%%%" },
        },
      }),
      ENV,
      fBad,
    );
    expect(badMeta.status).toBe(402);
    expect(cBad).toEqual([]);

    // 5) SSRF / tool error with _meta["x402/payment"] never settles
    const { f: fSsrf, calls: cSsrf } = facilitator(true);
    const ssrfMeta = await handle(
      post({
        jsonrpc: "2.0",
        id: 44,
        method: "tools/call",
        params: {
          name: "x402_endpoint_audit",
          arguments: { url: "https://169.254.169.254/latest/meta-data" },
          _meta: { "x402/payment": paymentObj },
        },
      }),
      ENV,
      fSsrf,
    );
    expect(ssrfMeta.headers.get("PAYMENT-RESPONSE")).toBeNull();
    expect(cSsrf.map((u) => u.split("/").pop())).toEqual(["verify"]);
  });
});
