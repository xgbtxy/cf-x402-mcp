import { describe, expect, it } from "vitest";
import glamaManifest from "../glama.json";
import { BAZAAR_EXTENSION_KEY, buildResourceServiceMetadata, declareBazaarExtension } from "../src/bazaar";
import { BUILDER_CODE_EXTENSION_KEY } from "../src/erc8021";
import { handle, type Env } from "../src/index";
import { API_SCHEMAS, TOOL_BAZAAR_EXAMPLES } from "../src/schemas";
import { PRICES, runPaidTool, type PaidTool } from "../src/tools";
import { buildRequirements, decodeUtf8Base64, paymentRequiredResponse } from "../src/x402";

const ENV: Env = { PAY_TO: "0x" + "2".repeat(40) };
const HDR = { "content-type": "application/json", accept: "application/json, text/event-stream" };

function hasExternalSchemaRef(node: unknown): boolean {
  if (!node || typeof node !== "object") return false;
  if (Array.isArray(node)) return node.some(hasExternalSchemaRef);
  for (const [key, val] of Object.entries(node as Record<string, unknown>)) {
    if ((key === "$ref" || key === "$id") && typeof val === "string" && !val.startsWith("#")) {
      return true;
    }
    if (hasExternalSchemaRef(val)) return true;
  }
  return false;
}

describe("x402 Bazaar v2 extension & Glama manifest", () => {
  it("ships a valid glama.json matching Glama maintainer schema", () => {
    expect(glamaManifest.$schema).toBe("https://glama.ai/mcp/schemas/server.json");
    expect(glamaManifest.maintainers).toEqual(["xgbtxy"]);
  });

  it("emits spec-compliant HTTP bazaar metadata & serviceName/tags/iconUrl on all paid REST 402 routes", async () => {
    const restRoutes: Array<[string, PaidTool]> = [
      ["/api/ci-log-sieve", "ci_log_sieve"],
      ["/api/repo-sec-triage", "repo_sec_triage"],
      ["/api/market-edge-feed", "market_edge_feed"],
      ["/api/poly-signals", "market_edge_feed"],
      ["/api/web-md-distill", "web_md_distill"],
      ["/api/llm-cost-router", "llm_cost_router"],
      ["/api/x402-endpoint-audit", "x402_endpoint_audit"],
      ["/api/ai-floor-redline-audit", "ai_floor_redline_audit"],
    ];

    for (const [routePath, tool] of restRoutes) {
      const res = await handle(new Request(`https://w.test${routePath}`, { method: "POST" }), ENV);
      expect(res.status, routePath).toBe(402);

      const headerVal = res.headers.get("PAYMENT-REQUIRED")!;
      expect(headerVal.length, `${routePath} header size`).toBeLessThan(6144);

      const body = (await res.json()) as any;
      expect(JSON.parse(atob(headerVal))).toEqual(body);

      expect(body.resource).toMatchObject({
        url: `https://w.test${routePath}`,
        mimeType: "application/json",
        serviceName: "cf-x402-mcp",
        tags: ["mcp", "developer-tools", "ci", "security", "x402"],
        iconUrl: "https://w.test/favicon.ico",
      });

      const bazaar = body.extensions?.[BAZAAR_EXTENSION_KEY];
      expect(bazaar, routePath).toBeDefined();
      expect(bazaar.info.input).toMatchObject({
        type: "http",
        method: "POST",
        bodyType: "json",
        body: TOOL_BAZAAR_EXAMPLES[tool].input,
      });
      expect(bazaar.info.output).toEqual({
        type: "json",
        example: TOOL_BAZAAR_EXAMPLES[tool].output,
      });
      expect(bazaar.schema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
      expect(bazaar.schema.properties.input.required).toEqual(["type", "method", "bodyType", "body"]);
      expect(hasExternalSchemaRef(bazaar.schema)).toBe(false);

      const reqRequired = (API_SCHEMAS[tool].req.required as string[] | undefined) || [];
      for (const reqKey of reqRequired) {
        expect(bazaar.info.input.body).toHaveProperty(reqKey);
      }
      const resRequired = (API_SCHEMAS[tool].res.required as string[] | undefined) || [];
      for (const resKey of resRequired) {
        expect(bazaar.info.output.example).toHaveProperty(resKey);
      }
    }
  });

  it("emits spec-compliant MCP bazaar metadata on all paid MCP tools/call 402 responses", async () => {
    for (const tool of Object.keys(PRICES) as PaidTool[]) {
      const res = await handle(
        new Request("https://w.test/mcp", {
          method: "POST",
          headers: HDR,
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: {} } }),
        }),
        ENV,
      );
      expect(res.status, tool).toBe(402);
      const headerVal = res.headers.get("PAYMENT-REQUIRED")!;
      expect(headerVal.length, `${tool} mcp header size`).toBeLessThan(6144);
      const body = (await res.json()) as any;
      const bazaar = body.extensions?.[BAZAAR_EXTENSION_KEY];
      expect(bazaar, tool).toBeDefined();
      expect(bazaar.info.input).toMatchObject({
        type: "mcp",
        toolName: tool,
        transport: "streamable-http",
        inputSchema: API_SCHEMAS[tool].req,
        example: TOOL_BAZAAR_EXAMPLES[tool].input,
      });
      expect(bazaar.schema.properties.input.required).toEqual(["type", "toolName", "inputSchema"]);
      expect(hasExternalSchemaRef(bazaar.schema)).toBe(false);
    }
  });

  it("coexists cleanly with BASE_BUILDER_CODE on 402 and echoed payment payloads", async () => {
    const env: Env = { ...ENV, BASE_BUILDER_CODE: "bc_cf_x402" };
    const r402 = await handle(new Request("https://w.test/api/ci-log-sieve", { method: "POST" }), env);
    expect(r402.status).toBe(402);
    const body = (await r402.json()) as any;
    expect(body.extensions[BAZAAR_EXTENSION_KEY]).toEqual(declareBazaarExtension("ci_log_sieve", "http"));
    expect(body.extensions[BUILDER_CODE_EXTENSION_KEY].info).toEqual({ a: "bc_cf_x402" });

    const facCalls: string[] = [];
    const fac = (async (input: string | URL | Request) => {
      const u = String(input);
      facCalls.push(u);
      if (u.endsWith("/verify")) return Response.json({ isValid: true });
      return Response.json({ success: true, transaction: "0xbazaar_tx" });
    }) as unknown as typeof fetch;

    const paymentHeader = btoa(
      JSON.stringify({
        x402Version: 2,
        payload: { sig: "0xok" },
        extensions: {
          [BAZAAR_EXTENSION_KEY]: body.extensions[BAZAAR_EXTENSION_KEY],
          [BUILDER_CODE_EXTENSION_KEY]: { info: { a: "bc_cf_x402" } },
        },
      }),
    );

    const paid = await handle(
      new Request("https://w.test/api/ci-log-sieve", {
        method: "POST",
        headers: { "content-type": "application/json", "PAYMENT-SIGNATURE": paymentHeader },
        body: JSON.stringify(TOOL_BAZAAR_EXAMPLES.ci_log_sieve.input),
      }),
      env,
      fac,
    );
    expect(paid.status).toBe(200);
    expect(facCalls.map((u) => u.split("/").pop())).toEqual(["verify", "settle"]);
  });

  it("keeps worst-case production PAYMENT-REQUIRED headers (< 6144 B) across all 7 tools on http & mcp with max BASE_BUILDER_CODE", async () => {
    const prodOrigin = "https://cf-x402-mcp.yan8925298.workers.dev";
    const prodEnv: Env = { ...ENV, BASE_BUILDER_CODE: "bc_" + "a".repeat(29) };
    const restMap: Record<PaidTool, string> = {
      ci_log_sieve: "/api/ci-log-sieve",
      repo_sec_triage: "/api/repo-sec-triage",
      market_edge_feed: "/api/market-edge-feed",
      web_md_distill: "/api/web-md-distill",
      llm_cost_router: "/api/llm-cost-router",
      x402_endpoint_audit: "/api/x402-endpoint-audit",
      ai_floor_redline_audit: "/api/ai-floor-redline-audit",
    };

    for (const tool of Object.keys(PRICES) as PaidTool[]) {
      const httpRes = await handle(new Request(`${prodOrigin}${restMap[tool]}`, { method: "POST" }), prodEnv);
      expect(httpRes.status, `${tool} http`).toBe(402);
      const httpHdr = httpRes.headers.get("PAYMENT-REQUIRED")!;
      expect(httpHdr.length, `${tool} prod http header`).toBeLessThan(6144);
      const httpBody = (await httpRes.json()) as any;
      expect(httpBody.extensions[BAZAAR_EXTENSION_KEY]).toBeDefined();
      expect(httpBody.extensions[BUILDER_CODE_EXTENSION_KEY].info.a).toBe(prodEnv.BASE_BUILDER_CODE);

      const mcpRes = await handle(
        new Request(`${prodOrigin}/mcp`, {
          method: "POST",
          headers: HDR,
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: {} } }),
        }),
        prodEnv,
      );
      expect(mcpRes.status, `${tool} mcp`).toBe(402);
      const mcpHdr = mcpRes.headers.get("PAYMENT-REQUIRED")!;
      expect(mcpHdr.length, `${tool} prod mcp header`).toBeLessThan(6144);
      const mcpBody = (await mcpRes.json()) as any;
      expect(mcpBody.extensions[BAZAAR_EXTENSION_KEY]).toBeDefined();
      expect(mcpBody.extensions[BUILDER_CODE_EXTENSION_KEY].info.a).toBe(prodEnv.BASE_BUILDER_CODE);
    }
  });

  it("handles UTF-8 non-ASCII characters safely in PAYMENT-REQUIRED base64 encoding", async () => {
    const req = buildRequirements(
      ENV,
      "0.01",
      "https://cf-x402-mcp.yan8925298.workers.dev/api/ci-log-sieve?q=中文测试",
      "cf-x402-mcp tool ci_log_sieve",
    );
    const res = paymentRequiredResponse(req, "需要付款 (payment required) — €0.01");
    expect(res.status).toBe(402);
    const decoded = JSON.parse(decodeUtf8Base64(res.headers.get("PAYMENT-REQUIRED")!));
    expect(decoded).toEqual(await res.json());
    expect(decoded.error).toBe("需要付款 (payment required) — €0.01");
    expect(decoded.resource.url).toContain("?q=中文测试");
  });

  it("rejects internal TLDs, IPv4, IPv6, integer/hex IPs for iconUrl and keeps sample outputs aligned with schemas", async () => {
    for (const blocked of [
      "http://127.0.0.1:8787/api/ci-log-sieve",
      "http://localhost:8787/mcp",
      "https://api.localhost/mcp",
      "https://svc.local/mcp",
      "https://metadata.internal/mcp",
      "https://nas.lan/mcp",
      "https://printer.home/mcp",
      "https://0x7f.0.0.1/mcp",
      "https://0x7f000001/mcp",
      "https://2130706433/mcp",
      "https://[::1]/mcp",
      "https://169.254.169.254/mcp",
      "https://singlelabel/mcp",
    ]) {
      expect(buildResourceServiceMetadata(blocked).iconUrl, blocked).toBeUndefined();
    }
    expect(buildResourceServiceMetadata("https://cf-x402-mcp.yan8925298.workers.dev./mcp").iconUrl).toBe(
      "https://cf-x402-mcp.yan8925298.workers.dev/favicon.ico",
    );

    for (const tool of Object.keys(PRICES) as PaidTool[]) {
      const out = (await runPaidTool(tool, { sample: true }, ENV)) as Record<string, unknown>;
      for (const reqKey of (API_SCHEMAS[tool].res.required as string[] | undefined) || []) {
        expect(out, `${tool}.${reqKey}`).toHaveProperty(reqKey);
      }
    }
  });
});
