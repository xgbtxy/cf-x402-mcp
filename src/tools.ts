import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { sieveCiLog } from "./core/ciLogSieve.js";
import { triageSnippet } from "./core/repoSecTriage.js";
import { loadSignals, queryEdge, type MarketEnv } from "./core/marketEdge.js";
import { distillTarget } from "./core/webDistill.js";
import { routeLlmCost } from "./core/llmCostRouter.js";
import { auditX402Endpoint, auditX402Sample } from "./core/x402Audit.js";
import { auditAiFloorRedline, SKU_IDS } from "./core/aiFloorRedlineAudit.js";

export const SERVICE_VERSION = "0.4.0";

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
  ci_log_sieve: "Compress CI/build logs into root cause, failing steps/tests, deduped stack traces and fixes.",
  repo_sec_triage: "Static security triage of pasted code/diff/manifest; severity-ranked findings with fix hints.",
  market_edge_feed: "Quant edge signals (signals_public.json schema); demo data if unconfigured.",
  web_md_distill: "Convert a public HTTPS URL or raw HTML into clean LLM-ready Markdown, headings, and links.",
  llm_cost_router: "Rank 12 official LLM APIs, compute 80/20 hybrid routing savings, and match 5 official free-credit/off-peak programs.",
  x402_endpoint_audit: "Audit a public HTTPS x402 server (/.well-known/x402, /openapi.json, /llms.txt, HTTP 402 + CORS) with 0-100 score and fixes.",
  ai_floor_redline_audit: "Anonymized AI floor-price redline audit: 6 SKU categories, risk verdict, vs-official/median gap, 6-point compliance checklist.",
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

export function buildServer(env: MarketEnv, fetcher: typeof fetch = fetch): McpServer {
  const s = new McpServer({ name: "cf-x402-mcp", version: SERVICE_VERSION });
  const sample = z.boolean().optional().describe("true = free sample output on built-in input (no payment)");

  s.registerTool("ci_log_sieve", {
    description: "Paid $0.01. Compress CI/build logs into root cause, failing steps/tests, deduped stack traces and fixes.",
    inputSchema: { log: z.string().max(2_000_000).optional(), max_errors: z.number().int().min(1).max(50).optional(), sample },
  }, async (args) => text(await runPaidTool("ci_log_sieve", args, env, fetcher)));

  s.registerTool("repo_sec_triage", {
    description: "Paid $0.02. Static security triage of pasted code/diff/manifest; severity-ranked findings with fix hints.",
    inputSchema: { code: z.string().max(1_000_000).optional(), sample },
  }, async (args) => text(await runPaidTool("repo_sec_triage", args, env, fetcher)));

  s.registerTool("market_edge_feed", {
    description: "Paid $0.01. Quant edge signals (signals_public.json schema); demo data if unconfigured.",
    inputSchema: { min_edge: z.number().min(0).max(1).optional(), limit: z.number().int().min(1).max(100).optional(), side: z.string().max(10).optional(), city: z.string().max(100).optional(), date: z.string().max(32).optional(), sample },
  }, async (args) => text(await runPaidTool("market_edge_feed", args, env, fetcher)));

  s.registerTool("web_md_distill", {
    description: "Paid $0.01. Convert a public HTTPS URL or raw HTML into clean LLM-ready Markdown, headings, and links.",
    inputSchema: { url: z.string().url().optional(), html: z.string().max(500_000).optional(), max_chars: z.number().int().min(500).max(32_000).optional(), sample },
  }, async (args) => text(await runPaidTool("web_md_distill", args, env, fetcher)));

  s.registerTool("llm_cost_router", {
    description: "Paid $0.01. Rank 12 official LLM APIs, compute 80/20 hybrid routing savings, and match 5 official free-credit/off-peak programs.",
    inputSchema: {
      input_tokens_m: z.number().min(0.1).max(100_000).optional(),
      output_tokens_m: z.number().min(0).max(50_000).optional(),
      cache_hit_pct: z.number().min(0).max(95).optional(),
      compression_pct: z.number().min(0).max(90).optional(),
      use_batch: z.boolean().optional(),
      capability: z.string().max(32).optional(),
      provider: z.string().max(32).optional(),
      limit: z.number().int().min(1).max(12).optional(),
      include_free_credits: z.boolean().optional(),
      include_market_benchmark: z.boolean().optional(),
      sample,
    },
  }, async (args) => text(await runPaidTool("llm_cost_router", args, env, fetcher)));

  s.registerTool("x402_endpoint_audit", {
    description: "Paid $0.02. Audit a public HTTPS x402 server (/.well-known/x402, /openapi.json, /llms.txt, HTTP 402 + CORS) with 0-100 score and fixes.",
    inputSchema: {
      url: z.string().url().optional().describe("Public HTTPS origin or endpoint URL to audit"),
      paid_path: z.string().max(256).optional().describe("Optional paid route path to probe for HTTP 402 + CORS"),
      sample,
    },
  }, async (args) => text(await runPaidTool("x402_endpoint_audit", args, env, fetcher)));

  s.registerTool("ai_floor_redline_audit", {
    description: "Paid $0.01. Anonymized AI floor-price redline audit: 6 SKU categories, risk verdict, vs-official/median gap, 6-point compliance checklist.",
    inputSchema: {
      sku: z.enum([...SKU_IDS, "all"]).optional().describe("AI SKU category to audit (default all)").meta({ examples: ["ultra20x", "claude_api", "all"] }),
      quoted_price_usd: z.number().min(0).max(1_000_000).optional().describe("Seller quote in USD for the SKU's quote unit").meta({ examples: [49, 67.5, 1.2] }),
      warranty_days: z.number().int().min(0).max(3650).optional().describe("Warranty length offered, in days (0 = none)").meta({ examples: [30, 0] }),
      sample,
    },
  }, async (args) => text(await runPaidTool("ai_floor_redline_audit", args, env, fetcher)));

  s.registerTool("sample_tools", {
    description: "Free. Lists paid tools, prices and a free sample call for each.",
    inputSchema: {},
  }, async () => text({
    tools: Object.entries(PRICES).map(([name, usd]) => ({ name, price_usdc: usd, free_preview: { name, arguments: { sample: true } } })),
    payment: "x402, USDC on Base; unpaid calls receive HTTP 402 with PAYMENT-REQUIRED header",
  }));
  return s;
}
