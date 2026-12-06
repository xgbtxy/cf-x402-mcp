import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sieveCiLog } from "./core/ciLogSieve.js";
import { triageSnippet } from "./core/repoSecTriage.js";
import { loadSignals, queryEdge, type MarketEnv } from "./core/marketEdge.js";
import { distillTarget } from "./core/webDistill.js";
import { routeLlmCost } from "./core/llmCostRouter.js";
import { auditX402Endpoint, auditX402Sample } from "./core/x402Audit.js";
import { auditAiFloorRedline, SKU_IDS } from "./core/aiFloorRedlineAudit.js";

export const SERVICE_VERSION = "0.4.2";

export const PRICES = {
  ci_log_sieve: "0.01",
  repo_sec_triage: "0.02",
  market_edge_feed: "0.01",
  web_md_distill: "0.01",
  llm_cost_router: "0.01",
  x402_endpoint_audit: "0.02",
  ai_floor_redline_audit: "0.01",
} as const;
export type PaidTool = keyof typeof PRICES;
export const TOOL_DESCRIPTIONS: Record<PaidTool, string> = {
  ci_log_sieve:
    "Compress raw CI, GitHub Actions, or build logs into root_cause, failing_steps, failing_tests, deduped stack_traces, and remediation hints, capping unique errors via max_errors or falling back to a sample log when log is omitted. Costs $0.01 Base USDC via x402 settled only after successful execution, or pass sample=true for a free offline preview.",
  repo_sec_triage:
    "Scan pasted source code, diffs, or manifests statically without execution, redacting secret literals and returning total_findings, by_severity, severity-ranked findings with fix hints, and a block, review, or pass verdict, or falling back to sample code when code is omitted. Costs $0.02 Base USDC via x402 settled only after successful execution, or pass sample=true for a free offline preview.",
  market_edge_feed:
    "Query quantitative prediction-market edge signals filtered by min_edge, side, city substring, date, and limit, returning generated_at, source, stats, and edge-sorted signals with automatic demo fallback when unconfigured. Costs $0.01 Base USDC via x402 settled only after successful execution, or pass sample=true for a free demo preview.",
  web_md_distill:
    "Convert raw html or a public HTTPS url into clean title, markdown, estimated_tokens, headings, and links truncated to max_chars, prioritizing html over url and blocking non-HTTPS, private-host, or unsafe-redirect targets with an error. Costs $0.01 Base USDC via x402 settled only after successful execution, or pass sample=true for a free offline preview.",
  llm_cost_router:
    "Rank 12 official LLM APIs by monthly token workload with cache, compression, batch, capability, and provider filters while clamping out-of-range numeric inputs, returning ranked_models, hybrid_80_20 savings, free_credits_matches, and optional market_benchmark. Costs $0.01 Base USDC via x402 settled only after successful execution, or pass sample=true for a free offline preview.",
  x402_endpoint_audit:
    "Audit a public HTTPS x402 server across well-known discovery, OpenAPI spec, llms.txt, and same-origin paid_path HTTP 402 plus CORS headers while rejecting non-HTTPS, private-host, or cross-origin targets, returning score, grade, x402_version, checks, issues, and recommendations. Costs $0.02 Base USDC via x402 settled only after successful execution, or pass sample=true for a free offline preview.",
  ai_floor_redline_audit:
    "Evaluate anonymized AI subscription and API quotes across 6 SKU categories against sanitized market floor bands, flagging below-redline risk, exploit rollback signals, and overpaying while returning vs-official gaps and a 6-point compliance checklist with zero account trading. Costs $0.01 Base USDC via x402 settled only after successful execution, or pass sample=true for a free offline preview.",
};
export const isPaidTool = (n: unknown): n is PaidTool => typeof n === "string" && n in PRICES;

export const SAMPLE_LOG = `##[group]Run npm test
FAIL src/a.test.ts
Error: expected 1 to equal 2
    at Object.<anonymous> (src/a.test.ts:3:9)
##[error]Process completed with exit code 1.`;
export const SAMPLE_CODE = `const q = "SELECT * FROM users WHERE id=" + id;\nel.innerHTML = input;`;
export const SAMPLE_HTML = `<main><h1>Example Docs</h1><p>Use <a href="/api">API</a> for <strong>fast</strong> queries.</p></main>`;

const text = (o: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(o, null, 2) }] });

export async function runPaidTool(
  tool: PaidTool,
  args: Record<string, unknown>,
  env: MarketEnv,
  fetcher: typeof fetch = fetch,
): Promise<unknown> {
  const isSample = args.sample === true;
  if (tool === "ci_log_sieve") {
    const log = typeof args.log === "string" && args.log ? args.log : SAMPLE_LOG;
    const maxErr = typeof args.max_errors === "number" ? args.max_errors : undefined;
    return sieveCiLog(isSample ? SAMPLE_LOG : log, maxErr);
  }
  if (tool === "repo_sec_triage") {
    const code = typeof args.code === "string" && args.code ? args.code : SAMPLE_CODE;
    return triageSnippet(isSample ? SAMPLE_CODE : code);
  }
  if (tool === "web_md_distill") {
    if (isSample) return distillTarget({ html: SAMPLE_HTML, url: "https://example.com/docs" }, fetcher);
    return distillTarget({
      url: typeof args.url === "string" ? args.url : undefined,
      html: typeof args.html === "string" ? args.html : undefined,
      max_chars: typeof args.max_chars === "number" ? args.max_chars : undefined,
    }, fetcher);
  }
  if (tool === "llm_cost_router") {
    if (isSample) {
      return routeLlmCost({ input_tokens_m: 50, output_tokens_m: 10, cache_hit_pct: 40, compression_pct: 50, capability: "coding", limit: 3 });
    }
    return routeLlmCost({
      input_tokens_m: typeof args.input_tokens_m === "number" ? args.input_tokens_m : undefined,
      output_tokens_m: typeof args.output_tokens_m === "number" ? args.output_tokens_m : undefined,
      cache_hit_pct: typeof args.cache_hit_pct === "number" ? args.cache_hit_pct : undefined,
      compression_pct: typeof args.compression_pct === "number" ? args.compression_pct : undefined,
      use_batch: typeof args.use_batch === "boolean" ? args.use_batch : undefined,
      capability: typeof args.capability === "string" ? args.capability : undefined,
      provider: typeof args.provider === "string" ? args.provider : undefined,
      limit: typeof args.limit === "number" ? args.limit : undefined,
      include_free_credits: typeof args.include_free_credits === "boolean" ? args.include_free_credits : undefined,
      include_market_benchmark: typeof args.include_market_benchmark === "boolean" ? args.include_market_benchmark : undefined,
    });
  }
  if (tool === "x402_endpoint_audit") {
    if (isSample) return auditX402Sample();
    return auditX402Endpoint(
      {
        url: typeof args.url === "string" ? args.url : "",
        paid_path: typeof args.paid_path === "string" && args.paid_path.trim() ? args.paid_path.trim() : undefined,
      },
      fetcher,
    );
  }
  if (tool === "ai_floor_redline_audit") {
    if (isSample) return auditAiFloorRedline({ sku: "ultra20x", quoted_price_usd: 49, warranty_days: 30 });
    return auditAiFloorRedline({
      sku: typeof args.sku === "string" ? args.sku : undefined,
      quoted_price_usd: typeof args.quoted_price_usd === "number" ? args.quoted_price_usd : undefined,
      warranty_days: typeof args.warranty_days === "number" ? args.warranty_days : undefined,
    });
  }
  const minEdge = typeof args.min_edge === "number" ? args.min_edge : 0;
  const limit = typeof args.limit === "number" ? args.limit : 10;
  const file = await loadSignals(isSample ? {} : env, fetcher);
  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  return queryEdge(file, minEdge, limit, { side: str(args.side), city: str(args.city), date: str(args.date) });
}

const PAID_TOOL_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

const LOCAL_DISCOVERY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

export function buildServer(env: MarketEnv, fetcher: typeof fetch = fetch): McpServer {
  const s = new McpServer({ name: "cf-x402-mcp", version: SERVICE_VERSION });
  const sample = z.boolean().optional().describe("true = free sample output on built-in input (no payment)");

  s.registerTool("ci_log_sieve", {
    title: "CI Log Sieve",
    description: TOOL_DESCRIPTIONS.ci_log_sieve,
    inputSchema: {
      log: z.string().min(1).max(2_000_000).optional().describe("Raw CI, GitHub Actions, or build log text to compress"),
      max_errors: z.number().int().min(1).max(50).optional().describe("Max distinct error signatures to return (1-50)"),
      sample,
    },
    annotations: PAID_TOOL_ANNOTATIONS,
  }, async (args) => text(await runPaidTool("ci_log_sieve", args, env, fetcher)));

  s.registerTool("repo_sec_triage", {
    title: "Repo Security Triage",
    description: TOOL_DESCRIPTIONS.repo_sec_triage,
    inputSchema: {
      code: z.string().min(1).max(1_000_000).optional().describe("Source code, diff, or manifest snippet to triage statically"),
      sample,
    },
    annotations: PAID_TOOL_ANNOTATIONS,
  }, async (args) => text(await runPaidTool("repo_sec_triage", args, env, fetcher)));

  s.registerTool("market_edge_feed", {
    title: "Market Edge Feed",
    description: TOOL_DESCRIPTIONS.market_edge_feed,
    inputSchema: {
      min_edge: z.number().min(0).max(1).optional().describe("Minimum estimated edge threshold (0..1)"),
      limit: z.number().int().min(1).max(100).optional().describe("Max signals to return (1-100)"),
      side: z.string().max(10).optional().describe("Optional side filter such as YES or NO (case-insensitive)"),
      city: z.string().min(1).max(100).optional().describe("Optional case-insensitive substring match on market name"),
      date: z.string().max(32).optional().describe("Optional exact date filter (YYYY-MM-DD)"),
      sample,
    },
    annotations: PAID_TOOL_ANNOTATIONS,
  }, async (args) => text(await runPaidTool("market_edge_feed", args, env, fetcher)));

  s.registerTool("web_md_distill", {
    title: "Web to Markdown Distiller",
    description: TOOL_DESCRIPTIONS.web_md_distill,
    inputSchema: {
      url: z.string().url().max(2048).optional().describe("Public HTTPS URL to fetch and distill (SSRF-guarded)"),
      html: z.string().max(500_000).optional().describe("Raw HTML string to distill as an offline alternative to url"),
      max_chars: z.number().int().min(500).max(32_000).optional().describe("Max Markdown characters to return (500-32000)"),
      sample,
    },
    annotations: PAID_TOOL_ANNOTATIONS,
  }, async (args) => text(await runPaidTool("web_md_distill", args, env, fetcher)));

  s.registerTool("llm_cost_router", {
    title: "LLM API Cost Router",
    description: TOOL_DESCRIPTIONS.llm_cost_router,
    inputSchema: {
      input_tokens_m: z.number().min(0.1).max(100_000).optional().describe("Monthly input volume in millions of tokens (default 50)"),
      output_tokens_m: z.number().min(0).max(50_000).optional().describe("Monthly output volume in millions of tokens (default 10)"),
      cache_hit_pct: z.number().min(0).max(95).optional().describe("Prompt cache hit rate percentage (0-95, default 40)"),
      compression_pct: z.number().min(0).max(90).optional().describe("Context compression percentage before API call (0-90, default 50)"),
      use_batch: z.boolean().optional().describe("Apply official Batch API -50% discount where supported"),
      capability: z.enum(["all", "coding", "reasoning", "general", "tool_use", "long_context"]).optional().describe("Capability filter: all, coding, reasoning, general, tool_use, or long_context"),
      provider: z.string().max(32).optional().describe("Optional provider filter (OpenAI, Anthropic, Google, DeepSeek, xAI, Groq, OpenRouter)"),
      limit: z.number().int().min(1).max(12).optional().describe("Max ranked models to return (1-12, default 5)"),
      include_free_credits: z.boolean().optional().describe("Include 5 official white-hat free-credits/off-peak programs (default true)"),
      include_market_benchmark: z.boolean().optional().describe("Include anonymized AI channel floor-price and anti-scam cutoff benchmark"),
      sample,
    },
    annotations: PAID_TOOL_ANNOTATIONS,
  }, async (args) => text(await runPaidTool("llm_cost_router", args, env, fetcher)));

  s.registerTool("x402_endpoint_audit", {
    title: "x402 Endpoint Compliance Auditor",
    description: TOOL_DESCRIPTIONS.x402_endpoint_audit,
    inputSchema: {
      url: z.string().url().max(2048).optional().describe("Public HTTPS origin or endpoint URL to audit"),
      paid_path: z.string().min(1).max(256).optional().describe("Optional paid route path to probe for HTTP 402 + CORS"),
      sample,
    },
    annotations: PAID_TOOL_ANNOTATIONS,
  }, async (args) => text(await runPaidTool("x402_endpoint_audit", args, env, fetcher)));

  s.registerTool("ai_floor_redline_audit", {
    title: "AI Floor-Price Redline Audit",
    description: TOOL_DESCRIPTIONS.ai_floor_redline_audit,
    inputSchema: {
      sku: z.enum([...SKU_IDS, "all"]).optional().describe("AI SKU category to audit (default all)").meta({ examples: ["ultra20x", "claude_api", "all"] }),
      quoted_price_usd: z.number().min(0).max(1_000_000).optional().describe("Seller quote in USD for the SKU's quote unit").meta({ examples: [49, 67.5, 1.2] }),
      warranty_days: z.number().int().min(0).max(3650).optional().describe("Warranty length offered, in days (0 = none)").meta({ examples: [30, 0] }),
      sample,
    },
    annotations: PAID_TOOL_ANNOTATIONS,
  }, async (args) => text(await runPaidTool("ai_floor_redline_audit", args, env, fetcher)));

  s.registerTool("sample_tools", {
    title: "List Paid Tools & Free Samples",
    description:
      "List all 7 paid tools with their Base USDC prices, free sample=true preview payloads, and x402 payment header instructions without making external network calls. Always free with no payment required and zero side effects.",
    inputSchema: {},
    annotations: LOCAL_DISCOVERY_ANNOTATIONS,
  }, async () => text({
    tools: Object.entries(PRICES).map(([name, usd]) => ({ name, price_usdc: usd, free_preview: { name, arguments: { sample: true } } })),
    payment: "x402, USDC on Base; unpaid calls receive HTTP 402 with PAYMENT-REQUIRED header",
  }));
  return s;
}
