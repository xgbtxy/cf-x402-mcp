import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { buildServer, isPaidTool, PRICES, runPaidTool, SERVICE_VERSION, TOOL_DESCRIPTIONS, type PaidTool } from "./tools.js";
import { buildRequirements, encodeUtf8Base64, isFreeDryRun, usdToAtomic, USDC_BASE, PLACEHOLDER_PAY_TO, isValidAddress, paymentRequiredResponse, verifyPayment, type PaymentRequirements, type ResourceServiceMetadata, type SettleOutcome, type X402Env } from "./x402.js";
import { BAZAAR_EXTENSION_KEY, buildResourceServiceMetadata, declareBazaarExtension } from "./bazaar.js";
import { API_SCHEMAS } from "./schemas.js";
import {
  BUILDER_CODE_EXTENSION_KEY,
  buildBuilderCodeDiagnostics,
  declareBuilderCodeExtension,
  encodeSchema0DataSuffix,
  encodeSchema2DataSuffix,
  resolveBuilderCode,
} from "./erc8021.js";
import { loadSignals, queryEdge, type MarketEnv } from "./core/marketEdge.js";
import { prefersHtml, renderPlaygroundHtml } from "./playground.js";
import {
  actionBridgeHtml,
  agentManifest,
  agentMcpMetadata,
  agentNetwork,
  bridgeManifest,
  nsDeployLinkMetadata,
  peerLinks,
  renderAgenticWebHtml,
  siteActionsModule,
  WWAW_NETWORK_NAME,
  WWAW_PROFILE,
} from "./wwaw.js";

const reqPathPreview = (p: string) => p === "/api/poly-signals/preview";

const PAID_REST_ROUTES: Record<PaidTool, string> = {
  ci_log_sieve: "/api/ci-log-sieve",
  repo_sec_triage: "/api/repo-sec-triage",
  market_edge_feed: "/api/market-edge-feed",
  web_md_distill: "/api/web-md-distill",
  llm_cost_router: "/api/llm-cost-router",
  x402_endpoint_audit: "/api/x402-endpoint-audit",
  ai_floor_redline_audit: "/api/ai-floor-redline-audit",
};

const API_ROUTES: Record<string, PaidTool> = {
  "/api/ci-log-sieve": "ci_log_sieve",
  "/api/repo-sec-triage": "repo_sec_triage",
  "/api/market-edge-feed": "market_edge_feed",
  "/api/poly-signals": "market_edge_feed",
  "/api/web-md-distill": "web_md_distill",
  "/api/llm-cost-router": "llm_cost_router",
  "/api/x402-endpoint-audit": "x402_endpoint_audit",
  "/api/ai-floor-redline-audit": "ai_floor_redline_audit",
};

export type Env = X402Env & MarketEnv & { CONTACT_EMAIL?: string };

interface RpcCall {
  id?: unknown;
  method?: string;
  params?: { name?: string; arguments?: { sample?: unknown }; _meta?: Record<string, unknown> };
}

const hasRpcRequestId = (id: unknown): boolean =>
  typeof id === "string" || (typeof id === "number" && Number.isInteger(id));

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Returns the paid tool name, JSON-RPC id, and optional MCP `_meta["x402/payment"]` for a request, or null if free. */
function paidCallOf(body: unknown): { id: string | number; tool: keyof typeof PRICES; mcpPaymentMeta?: unknown } | null {
  const calls: RpcCall[] = Array.isArray(body) ? body : [body as RpcCall];
  for (const c of calls) {
    if (
      c &&
      typeof c === "object" &&
      hasRpcRequestId(c.id) &&
      c.method === "tools/call" &&
      isPaidTool(c.params?.name) &&
      c.params?.arguments?.sample !== true
    ) {
      const meta = isPlainRecord(c.params?._meta) ? c.params._meta : undefined;
      const hasMcpPayment = meta !== undefined && Object.prototype.hasOwnProperty.call(meta, "x402/payment");
      return {
        id: c.id as string | number,
        tool: c.params!.name as keyof typeof PRICES,
        ...(hasMcpPayment ? { mcpPaymentMeta: meta["x402/payment"] } : {}),
      };
    }
  }
  return null;
}

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Mcp-Session-Id, PAYMENT-SIGNATURE, X-PAYMENT",
  "Access-Control-Expose-Headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE, Mcp-Session-Id",
};

function withCors(res: Response): Response {
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) h.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

export function discoveryManifest(env: Env, origin?: string) {
  const base = origin ? origin.replace(/\/$/, "") : "";
  const full = (p: string) => (base ? `${base}${p}` : p);
  const paidEntries = Object.entries(PAID_REST_ROUTES) as Array<[PaidTool, string]>;
  const resources = paidEntries.map(([, path]) => full(path));
  const paidEndpoints = Object.fromEntries(paidEntries.map(([name, path]) => [name, full(path)])) as Record<PaidTool, string>;
  const builder = resolveBuilderCode(env.BASE_BUILDER_CODE);

  return {
    x402Version: 2,
    service: "cf-x402-mcp",
    network: env.NETWORK || "eip155:8453",
    asset: USDC_BASE,
    payTo: isValidAddress(env.PAY_TO) ? env.PAY_TO : PLACEHOLDER_PAY_TO,
    mcpEndpoint: "/mcp",
    facilitator: (env.FACILITATOR_URL || "https://x402.org/facilitator").replace(/\/$/, ""),
    freeDryRun: isFreeDryRun(env),
    ...(builder.configured && builder.code
      ? {
          extensions: {
            [BUILDER_CODE_EXTENSION_KEY]: declareBuilderCodeExtension(builder.code),
          },
          builderCode: {
            standard: "ERC-8021" as const,
            code: builder.code,
            dataSuffixSchema0: encodeSchema0DataSuffix([builder.code]),
            dataSuffixSchema2: encodeSchema2DataSuffix({ a: builder.code }),
          },
        }
      : {}),
    resources,
    endpoints: {
      free: {
        mcp: full("/mcp"),
        manifest: full("/.well-known/x402"),
        openapi: full("/openapi.json"),
        llms: full("/llms.txt"),
        health: full("/health"),
        preview: full("/api/poly-signals/preview"),
      },
      paid: paidEndpoints,
    },
    tools: (Object.keys(PRICES) as PaidTool[]).map((name) => ({
      name,
      description: TOOL_DESCRIPTIONS[name],
      priceUsd: PRICES[name],
      priceAtomic: usdToAtomic(PRICES[name]),
      endpoint: full(PAID_REST_ROUTES[name]),
      sampleArguments: { sample: true },
    })),
    agenticWeb: {
      profile: WWAW_PROFILE,
      runtime: full("/agentic-web"),
      agentManifest: full("/agent-manifest.json"),
      agentNetwork: full(`/${WWAW_NETWORK_NAME}.network.json`),
      links: full("/links.json"),
      actionBridge: full("/bridge/action-bridge.html"),
    },
    apifyMcpActors: {
      apifyMcpGateway: "https://mcp.apify.com?tools=xgbtxy/agent-docs-distiller,xgbtxy/x402-endpoint-auditor",
      x402PrepaidTokenEndpoint: "https://agi.apify.com/protocols/x402/prepaid-tokens",
      actors: [
        {
          id: "xgbtxy/agent-docs-distiller",
          standbyMcpUrl: "https://xgbtxy--agent-docs-distiller.apify.actor/mcp",
          pricingModel: "PAY_PER_EVENT",
          eventsUsd: { "actor-start": 0.002, "page-distilled": 0.005, "spec-discovered": 0.01 },
        },
        {
          id: "xgbtxy/x402-endpoint-auditor",
          standbyMcpUrl: "https://xgbtxy--x402-endpoint-auditor.apify.actor/mcp",
          pricingModel: "PAY_PER_EVENT",
          eventsUsd: { "actor-start": 0.002, "manifest-checked": 0.005, "endpoint-audited": 0.02 },
        },
      ],
    },
  };
}

export function openApiSpec(origin: string, env: Env) {
  const paths: Record<string, unknown> = {};
  for (const [path, tool] of Object.entries(API_ROUTES)) {
    const amount = Number(PRICES[tool]).toFixed(6);
    paths[path] = {
      post: {
        operationId: path === "/api/poly-signals" ? "poly_signals" : tool,
        summary: TOOL_DESCRIPTIONS[tool],
        tags: ["Developer Tools", "MCP"],
        "x-payment-info": {
          price: { mode: "fixed", currency: "USD", amount },
          protocols: [{ x402: {} }],
        },
        requestBody: {
          required: true,
          content: { "application/json": { schema: API_SCHEMAS[tool].req } },
        },
        responses: {
          "200": {
            description: "Successful tool JSON response",
            content: { "application/json": { schema: API_SCHEMAS[tool].res } },
          },
          "402": { description: "Payment Required" },
        },
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "cf-x402-mcp",
      version: SERVICE_VERSION,
      description: "x402 Base-USDC Paid MCP & REST developer tools (CI log compression, security triage, market edge feed, web distill, LLM API cost router, x402 endpoint compliance auditor, AI floor-price redline audit).",
      "x-guidance": "Call POST /api/ci-log-sieve ($0.01), POST /api/repo-sec-triage ($0.02), POST /api/market-edge-feed ($0.01), POST /api/web-md-distill ($0.01), POST /api/llm-cost-router ($0.01), POST /api/x402-endpoint-audit ($0.02), or POST /api/ai-floor-redline-audit ($0.01) using x402 Base USDC, or append ?sample=true for a free sample response. MCP clients can connect directly to POST /mcp.",
      contact: { email: env.CONTACT_EMAIL || "xgbtxy@users.noreply.github.com" },
    },
    servers: [{ url: origin }],
    paths,
  };
}

interface PendingSettlement {
  run: () => Promise<SettleOutcome>;
  req: PaymentRequirements;
  builderCode?: string;
  extraExtensions?: Record<string, unknown>;
  resourceMetadata?: ResourceServiceMetadata;
  mcpCallId?: string | number;
}

async function gatePayment(
  request: Request,
  env: Env,
  tool: PaidTool,
  fetcher: typeof fetch,
  transport: "http" | "mcp",
  hasMcpPayment = false,
  mcpPaymentMeta?: unknown,
): Promise<{ blocked: Response } | { settlement: PendingSettlement | null }> {
  if (isFreeDryRun(env)) return { settlement: null };
  const req = buildRequirements(env, PRICES[tool], request.url, `cf-x402-mcp tool ${tool}`);
  const builderCode = resolveBuilderCode(env.BASE_BUILDER_CODE).code;
  const bazaar = { [BAZAAR_EXTENSION_KEY]: declareBazaarExtension(tool, transport) };
  const resourceMeta = buildResourceServiceMetadata(request.url);
  if (!request.headers.get("PAYMENT-SIGNATURE") && !request.headers.get("X-PAYMENT") && !hasMcpPayment) {
    return { blocked: paymentRequiredResponse(req, "payment required", builderCode, bazaar, resourceMeta) };
  }
  const v = await verifyPayment(env, request.headers, req, fetcher, mcpPaymentMeta);
  if (!v.ok) return { blocked: paymentRequiredResponse(req, v.error, builderCode, bazaar, resourceMeta) };
  return { settlement: { run: v.settle, req, builderCode, extraExtensions: bazaar, resourceMetadata: resourceMeta } };
}

async function mcpResponseSucceeded(res: Response): Promise<boolean> {
  if (res.status !== 200) return false;
  const ct = res.headers.get("content-type") || "";
  if (!ct.includes("application/json")) return false;
  try {
    const body = (await res.clone().json()) as unknown;
    const items = Array.isArray(body) ? body : [body];
    return (
      items.length > 0 &&
      items.every(
        (item) =>
          !!item &&
          typeof item === "object" &&
          "result" in item &&
          !("error" in item && (item as { error?: unknown }).error) &&
          !((item as { result?: { isError?: boolean } }).result?.isError === true),
      )
    );
  } catch {
    return false;
  }
}

function injectMcpPaymentReceipt(
  item: unknown,
  receipt: Record<string, unknown>,
  targetCallId?: string | number,
): unknown {
  if (!isPlainRecord(item) || ("error" in item && item.error) || !isPlainRecord(item.result)) {
    return item;
  }
  if (targetCallId !== undefined && item.id !== targetCallId) {
    return item;
  }
  const existingMeta = isPlainRecord(item.result._meta) ? item.result._meta : {};
  return {
    ...item,
    result: {
      ...item.result,
      _meta: {
        ...existingMeta,
        "x402/payment-response": receipt,
      },
    },
  };
}

async function attachSettlement(
  res: Response,
  settlement: PendingSettlement | null,
  isMcp = false,
): Promise<Response> {
  if (!settlement) return res;
  const settled = await settlement.run();
  if (!settled.ok) {
    return paymentRequiredResponse(
      settlement.req,
      settled.error,
      settlement.builderCode,
      settlement.extraExtensions,
      settlement.resourceMetadata,
    );
  }
  const h = new Headers(res.headers);
  h.set("PAYMENT-RESPONSE", encodeUtf8Base64(JSON.stringify(settled.receipt)));
  if (isMcp && (h.get("content-type") || "").includes("application/json")) {
    const rawBody = await res.text();
    try {
      const parsed: unknown = JSON.parse(rawBody);
      const updated = Array.isArray(parsed)
        ? parsed.map((item) => injectMcpPaymentReceipt(item, settled.receipt, settlement.mcpCallId))
        : injectMcpPaymentReceipt(parsed, settled.receipt, settlement.mcpCallId);
      h.delete("content-length");
      return new Response(JSON.stringify(updated), { status: res.status, statusText: res.statusText, headers: h });
    } catch {
      return new Response(rawBody, { status: res.status, statusText: res.statusText, headers: h });
    }
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

export async function handle(request: Request, env: Env, fetcher: typeof fetch = fetch): Promise<Response> {
  return withCors(await route(request, env, fetcher));
}

async function route(request: Request, env: Env, fetcher: typeof fetch): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  if (url.pathname === "/favicon.ico") {
    return new Response(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#0b0f14"/><text x="32" y="42" font-size="28" text-anchor="middle" fill="#7cf0b0" font-family="monospace">x4</text></svg>`,
      { status: 200, headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" } },
    );
  }
  if (url.pathname === "/.well-known/x402") return Response.json(discoveryManifest(env, url.origin));
  if (url.pathname === "/agent-manifest.json" || url.pathname === "/.well-known/agent-manifest.json") {
    return Response.json(agentManifest(url.origin));
  }
  if (url.pathname === `/${WWAW_NETWORK_NAME}.network.json`) {
    return Response.json(agentNetwork(url.origin));
  }
  if (url.pathname === "/links.json") return Response.json(peerLinks(url.origin));
  if (url.pathname === "/agent-mcp.json" || url.pathname === "/.well-known/nsdeploy-agent.json") {
    return Response.json(agentMcpMetadata(url.origin));
  }
  if (url.pathname === "/.well-known/nsdeploy.json") return Response.json(nsDeployLinkMetadata());
  if (url.pathname === "/bridge/agent-manifest.json") return Response.json(bridgeManifest());
  if (url.pathname === "/site-actions.js" || url.pathname === "/bridge/bridge-actions.js") {
    return new Response(siteActionsModule(url.origin), {
      status: 200,
      headers: { "content-type": "application/javascript; charset=utf-8" },
    });
  }
  if (url.pathname === "/bridge/action-bridge.html") {
    return new Response(actionBridgeHtml(), {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
  if (url.pathname === "/agentic-web") {
    return new Response(renderAgenticWebHtml(url.origin), {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
  if (url.pathname === "/openapi.json") return Response.json(openApiSpec(url.origin, env));
  if (url.pathname === "/llms.txt") {
    const lines = [
      `# cf-x402-mcp (v${SERVICE_VERSION})`,
      "",
      "> Pay-per-call MCP and REST developer tools settled in USDC on Base (eip155:8453) via x402 v2.",
      "",
      `- Interactive Playground (HTML via Accept: text/html): ${url.origin}/`,
      `- Open Agentic Web Runtime (MVP Profile 0.3): ${url.origin}/agentic-web`,
      `- Agent-Site Manifest (Profile 0.3): ${url.origin}/agent-manifest.json`,
      `- Portable Network Definition: ${url.origin}/${WWAW_NETWORK_NAME}.network.json`,
      `- MCP Endpoint (Streamable HTTP): ${url.origin}/mcp`,
      `- Discovery Manifest: ${url.origin}/.well-known/x402`,
      `- OpenAPI 3.1 Spec: ${url.origin}/openapi.json`,
      `- Free 1-Signal Preview: ${url.origin}/api/poly-signals/preview`,
      "",
      "## Tools",
      ...(Object.keys(PRICES) as PaidTool[]).map((t) => `- \`${t}\` ($${PRICES[t]} USDC): ${TOOL_DESCRIPTIONS[t]}`),
      "",
      "## REST Routes (POST)",
      ...Object.entries(API_ROUTES).map(([route, tool]) => `- \`POST ${route}\` -> \`${tool}\` ($${PRICES[tool]} USDC)`),
      "",
      "## Apify Store PPE & Standby MCP Actors (x402 Prepaid via agi.apify.com)",
      "- Apify MCP Server Bundle: https://mcp.apify.com?tools=xgbtxy/agent-docs-distiller,xgbtxy/x402-endpoint-auditor",
      "- Autonomous x402 Prepaid Token Mint: https://agi.apify.com/protocols/x402/prepaid-tokens?amount=1&currency=usd",
      "- `xgbtxy/agent-docs-distiller` (Standby MCP: https://xgbtxy--agent-docs-distiller.apify.actor/mcp) — Multi-page docs/sitemap to LLM Markdown, structured tables, llms.txt & OpenAPI RAG bundler ($0.002 start + $0.005/page + $0.01/spec).",
      "- `xgbtxy/x402-endpoint-auditor` (Standby MCP: https://xgbtxy--x402-endpoint-auditor.apify.actor/mcp) — Batch 1-50 URL x402 v2, ERC-8021 & Streamable HTTP MCP compliance auditor ($0.002 start + $0.005/manifest + $0.02/endpoint).",
      "",
      "Pass `{\"sample\": true}` in MCP `tools/call` or `?sample=true` on POST `/api/*` routes for free sample output.",
    ];
    return new Response(lines.join("\n"), { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  if (url.pathname === "/" && prefersHtml(request)) {
    return new Response(renderPlaygroundHtml(url.origin, env), {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8", vary: "Accept" },
    });
  }
  if (url.pathname === "/" || url.pathname === "/health") {
    const hasBuilderCode = typeof env.BASE_BUILDER_CODE === "string" && env.BASE_BUILDER_CODE.trim().length > 0;
    return Response.json(
      {
        name: "cf-x402-mcp",
        version: SERVICE_VERSION,
        mcp: "/mcp",
        openapi: "/openapi.json",
        preview: "/api/poly-signals/preview",
        prices_usdc: PRICES,
        free_dry_run: isFreeDryRun(env),
        ...(hasBuilderCode ? { builder_code: buildBuilderCodeDiagnostics(env.BASE_BUILDER_CODE) } : {}),
      },
      url.pathname === "/" ? { headers: { vary: "Accept" } } : undefined,
    );
  }
  if (reqPathPreview(url.pathname) && request.method === "GET") {
    const file = await loadSignals(env, fetcher);
    const top1 = queryEdge(file, 0, 1);
    return Response.json({
      ...top1,
      preview: true,
      total_available: file.signals.length,
      upgrade: "POST /api/market-edge-feed ($0.01 Base USDC via x402) or MCP tool market_edge_feed for full feed",
    });
  }

  const apiTool = API_ROUTES[url.pathname];
  if (apiTool) {
    if (request.method !== "POST") return new Response("method not allowed", { status: 405, headers: { allow: "POST, OPTIONS" } });
    const sampleQuery = url.searchParams.get("sample") === "true";
    let settlement: PendingSettlement | null = null;
    if (!sampleQuery) {
      const gate = await gatePayment(request, env, apiTool, fetcher, "http");
      if ("blocked" in gate) return gate.blocked;
      settlement = gate.settlement;
    }
    let body: Record<string, unknown> = {};
    try { const raw = await request.text(); if (raw.trim()) body = JSON.parse(raw) as Record<string, unknown>; } catch {
      return Response.json({ error: "invalid JSON body" }, { status: 400 });
    }
    let out: unknown;
    try {
      out = await runPaidTool(apiTool, sampleQuery ? { ...body, sample: true } : body, env, fetcher);
    } catch (err) {
      return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
    }
    if (out && typeof out === "object" && "error" in out && (out as { error?: unknown }).error) {
      return Response.json(out, { status: 400 });
    }
    return attachSettlement(Response.json(out), settlement);
  }

  if (url.pathname !== "/mcp") return new Response("not found", { status: 404 });
  if (request.method !== "POST") return new Response("method not allowed", { status: 405, headers: { allow: "POST, OPTIONS" } });

  let parsed: unknown;
  try { parsed = await request.clone().json(); } catch {
    return Response.json({ jsonrpc: "2.0", error: { code: -32700, message: "Parse error" }, id: null }, { status: 400 });
  }

  let settlement: PendingSettlement | null = null;
  const paidCall = paidCallOf(parsed);
  if (paidCall) {
    const hasMcpPayment = Object.prototype.hasOwnProperty.call(paidCall, "mcpPaymentMeta");
    const gate = await gatePayment(
      request,
      env,
      paidCall.tool,
      fetcher,
      "mcp",
      hasMcpPayment,
      paidCall.mcpPaymentMeta,
    );
    if ("blocked" in gate) return gate.blocked;
    if (Array.isArray(parsed) && parsed.length > 1) {
      return Response.json(
        {
          jsonrpc: "2.0",
          error: { code: -32600, message: "Paid tools/call cannot be batched; send one request per payment" },
          id: null,
        },
        { status: 400 },
      );
    }
    settlement = gate.settlement ? { ...gate.settlement, mcpCallId: paidCall.id } : null;
  }

  const server = buildServer(env, fetcher);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  const res = await transport.handleRequest(request);
  const shouldSettle = settlement && (await mcpResponseSucceeded(res)) ? settlement : null;
  return attachSettlement(res, shouldSettle, true);
}

export default { fetch: (req: Request, env: Env) => handle(req, env) };
