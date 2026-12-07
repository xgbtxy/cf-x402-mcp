import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { buildServer, isPaidTool, PRICES, runPaidTool, SERVICE_VERSION, TOOL_DESCRIPTIONS, type PaidTool } from "./tools.js";
import { buildRequirements, isFreeDryRun, usdToAtomic, USDC_BASE, PLACEHOLDER_PAY_TO, isValidAddress, paymentRequiredResponse, verifyPayment, type X402Env } from "./x402.js";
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

const reqPathPreview = (p: string) => p === "/api/poly-signals/preview";

const PAID_REST_ROUTES: Record<PaidTool, string> = {
  ci_log_sieve: "/api/ci-log-sieve",
  repo_sec_triage: "/api/repo-sec-triage",
  market_edge_feed: "/api/market-edge-feed",
  web_md_distill: "/api/web-md-distill",
  llm_cost_router: "/api/llm-cost-router",
  x402_endpoint_audit: "/api/x402-endpoint-audit",
};

const API_ROUTES: Record<string, PaidTool> = {
  "/api/ci-log-sieve": "ci_log_sieve",
  "/api/repo-sec-triage": "repo_sec_triage",
  "/api/market-edge-feed": "market_edge_feed",
  "/api/poly-signals": "market_edge_feed",
  "/api/web-md-distill": "web_md_distill",
  "/api/llm-cost-router": "llm_cost_router",
  "/api/x402-endpoint-audit": "x402_endpoint_audit",
};

export type Env = X402Env & MarketEnv & { CONTACT_EMAIL?: string };

interface RpcCall { id?: unknown; method?: string; params?: { name?: string; arguments?: { sample?: unknown } } }

const hasRpcRequestId = (id: unknown): boolean =>
  typeof id === "string" || (typeof id === "number" && Number.isInteger(id));

/** Returns the paid tool name a request would invoke, or null if free. */
function paidToolOf(body: unknown): keyof typeof PRICES | null {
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
      return c.params!.name as keyof typeof PRICES;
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

const API_SCHEMAS: Record<PaidTool, { req: unknown; res: unknown }> = {
  ci_log_sieve: {
    req: {
      type: "object",
      properties: {
        log: { type: "string", minLength: 1, description: "Raw CI, GitHub Actions, or build log text to compress" },
        max_errors: { type: "integer", minimum: 1, maximum: 50, description: "Max distinct errors to return" },
      },
      required: ["log"],
    },
    res: {
      type: "object",
      properties: {
        total_lines: { type: "integer" },
        kept_lines: { type: "integer" },
        root_cause: { type: ["string", "null"] },
        errors: { type: "array", items: { type: "object" } },
        remediation: { type: "array", items: { type: "string" } },
      },
      required: ["total_lines", "root_cause", "errors"],
    },
  },
  repo_sec_triage: {
    req: {
      type: "object",
      properties: {
        code: { type: "string", minLength: 1, description: "Source code, diff, or manifest snippet to triage" },
      },
      required: ["code"],
    },
    res: {
      type: "object",
      properties: {
        total_findings: { type: "integer", minimum: 0 },
        by_severity: {
          type: "object",
          properties: {
            critical: { type: "integer", minimum: 0 },
            high: { type: "integer", minimum: 0 },
            medium: { type: "integer", minimum: 0 },
            low: { type: "integer", minimum: 0 },
          },
          required: ["critical", "high", "medium", "low"],
        },
        findings: { type: "array", items: { type: "object" } },
        verdict: { type: "string", enum: ["block", "review", "pass"] },
      },
      required: ["total_findings", "by_severity", "findings", "verdict"],
    },
  },
  market_edge_feed: {
    req: {
      type: "object",
      properties: {
        min_edge: { type: "number", minimum: 0, maximum: 1, description: "Minimum estimated edge threshold (0..1)" },
        limit: { type: "integer", minimum: 1, maximum: 100, description: "Max signals to return" },
        side: { type: "string", description: "Optional side filter, e.g. YES or NO (case-insensitive)" },
        city: { type: "string", minLength: 1, description: "Optional case-insensitive substring match on market name" },
        date: { type: "string", description: "Optional exact match on signal date (e.g. 2026-12-06)" },
      },
    },
    res: {
      type: "object",
      properties: {
        generated_at: { type: "string" },
        source: { type: "string" },
        signals: { type: "array", items: { type: "object" } },
      },
      required: ["generated_at", "signals"],
    },
  },
  web_md_distill: {
    req: {
      type: "object",
      properties: {
        url: { type: "string", format: "uri", maxLength: 2048, description: "Public HTTPS URL to fetch and distill" },
        html: { type: "string", description: "Raw HTML string to distill (alternative to url)" },
        max_chars: { type: "integer", minimum: 500, maximum: 32000, description: "Max Markdown characters to return" },
      },
    },
    res: {
      type: "object",
      properties: {
        title: { type: "string" },
        markdown: { type: "string" },
        estimated_tokens: { type: "integer" },
        headings: { type: "array", items: { type: "object" } },
        links: { type: "array", items: { type: "object" } },
      },
      required: ["markdown", "estimated_tokens"],
    },
  },
  llm_cost_router: {
    req: {
      type: "object",
      properties: {
        input_tokens_m: { type: "number", minimum: 0.1, maximum: 100000, description: "Monthly input volume in millions of tokens (default 50)" },
        output_tokens_m: { type: "number", minimum: 0, maximum: 50000, description: "Monthly output volume in millions of tokens (default 10)" },
        cache_hit_pct: { type: "number", minimum: 0, maximum: 95, description: "Prompt cache hit rate percentage (default 40)" },
        compression_pct: { type: "number", minimum: 0, maximum: 90, description: "Context compression percentage before API call (default 50)" },
        use_batch: { type: "boolean", description: "Apply official Batch API -50% discount where supported" },
        capability: { type: "string", enum: ["all", "coding", "reasoning", "general", "tool_use", "long_context"], description: "Filter capability: all, coding, reasoning, general, tool_use, long_context" },
        provider: { type: "string", description: "Optional provider filter: OpenAI, Anthropic, Google, DeepSeek, xAI, Groq, OpenRouter" },
        limit: { type: "integer", minimum: 1, maximum: 12, description: "Max ranked models to return (default 5)" },
        include_free_credits: { type: "boolean", description: "Include 5 official white-hat free-credits/off-peak programs (default true)" },
        include_market_benchmark: { type: "boolean", description: "Include anonymized AI channel floor-price & anti-scam cutoff benchmark" },
      },
    },
    res: {
      type: "object",
      properties: {
        schema_version: { type: "string" },
        snapshot_date: { type: "string" },
        ranked_models: { type: "array", items: { type: "object" } },
        hybrid_80_20: { type: "object" },
        free_credits_matches: { type: "array", items: { type: "object" } },
      },
      required: ["ranked_models", "hybrid_80_20"],
    },
  },
  x402_endpoint_audit: {
    req: {
      type: "object",
      properties: {
        url: { type: "string", format: "uri", maxLength: 2048, description: "Public HTTPS origin or endpoint URL of the x402 server to audit" },
        paid_path: { type: "string", minLength: 1, maxLength: 256, description: "Optional paid route path (e.g. /api/ci-log-sieve) to probe for HTTP 402 challenge and CORS headers" },
      },
      required: ["url"],
    },
    res: {
      type: "object",
      properties: {
        url: { type: "string" },
        score: { type: "integer", minimum: 0, maximum: 100 },
        grade: { type: "string", enum: ["A", "B", "C", "D", "F"] },
        x402_version: { type: ["integer", "null"], description: "Detected x402 protocol version when present" },
        checks: { type: "array", items: { type: "object" } },
        issues: { type: "array", items: { type: "object" } },
        recommendations: { type: "array", items: { type: "string" } },
      },
      required: ["url", "score", "grade", "checks", "issues", "recommendations"],
    },
  },
};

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
      description: "x402 Base-USDC Paid MCP & REST developer tools (CI log compression, security triage, market edge feed, web distill, LLM API cost router, x402 endpoint compliance auditor).",
      "x-guidance": "Call POST /api/ci-log-sieve ($0.01), POST /api/repo-sec-triage ($0.02), POST /api/market-edge-feed ($0.01), POST /api/web-md-distill ($0.01), POST /api/llm-cost-router ($0.01), or POST /api/x402-endpoint-audit ($0.02) using x402 Base USDC, or append ?sample=true for a free sample response. MCP clients can connect directly to POST /mcp.",
      contact: { email: env.CONTACT_EMAIL || "xgbtxy@users.noreply.github.com" },
    },
    servers: [{ url: origin }],
    paths,
  };
}

async function gatePayment(request: Request, env: Env, tool: PaidTool, fetcher: typeof fetch): Promise<
  { blocked: Response } | { settle: (() => Promise<Record<string, unknown> | null>) | null }
> {
  if (isFreeDryRun(env)) return { settle: null };
  const req = buildRequirements(env, PRICES[tool], request.url, `cf-x402-mcp tool ${tool}`);
  const builderCode = resolveBuilderCode(env.BASE_BUILDER_CODE).code;
  if (!request.headers.get("PAYMENT-SIGNATURE") && !request.headers.get("X-PAYMENT")) return { blocked: paymentRequiredResponse(req, "payment required", builderCode) };
  const v = await verifyPayment(env, request.headers, req, fetcher);
  if (!v.ok) return { blocked: paymentRequiredResponse(req, v.error, builderCode) };
  return { settle: v.settle };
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

async function attachSettlement(res: Response, settle: (() => Promise<Record<string, unknown> | null>) | null): Promise<Response> {
  if (!settle) return res;
  const r = await settle();
  if (!r) return res;
  const h = new Headers(res.headers);
  h.set("PAYMENT-RESPONSE", btoa(JSON.stringify(r)));
  return new Response(res.body, { status: res.status, headers: h });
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
  if (url.pathname === "/openapi.json") return Response.json(openApiSpec(url.origin, env));
  if (url.pathname === "/llms.txt") {
    const lines = [
      `# cf-x402-mcp (v${SERVICE_VERSION})`,
      "",
      "> Pay-per-call MCP and REST developer tools settled in USDC on Base (eip155:8453) via x402 v2.",
      "",
      `- Interactive Playground (HTML via Accept: text/html): ${url.origin}/`,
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
    let settle: (() => Promise<Record<string, unknown> | null>) | null = null;
    if (!sampleQuery) {
      const gate = await gatePayment(request, env, apiTool, fetcher);
      if ("blocked" in gate) return gate.blocked;
      settle = gate.settle;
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
    return attachSettlement(Response.json(out), settle);
  }

  if (url.pathname !== "/mcp") return new Response("not found", { status: 404 });
  if (request.method !== "POST") return new Response("method not allowed", { status: 405, headers: { allow: "POST, OPTIONS" } });

  let parsed: unknown;
  try { parsed = await request.clone().json(); } catch {
    return Response.json({ jsonrpc: "2.0", error: { code: -32700, message: "Parse error" }, id: null }, { status: 400 });
  }

  let settle: (() => Promise<Record<string, unknown> | null>) | null = null;
  const tool = paidToolOf(parsed);
  if (tool) {
    const gate = await gatePayment(request, env, tool, fetcher);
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
    settle = gate.settle;
  }

  const server = buildServer(env, fetcher);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  const res = await transport.handleRequest(request);
  const shouldSettle = settle && (await mcpResponseSucceeded(res)) ? settle : null;
  return attachSettlement(res, shouldSettle);
}

export default { fetch: (req: Request, env: Env) => handle(req, env) };
