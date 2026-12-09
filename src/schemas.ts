import type { PaidTool } from "./tools.js";

export interface ToolSchemaPair {
  req: Record<string, unknown>;
  res: Record<string, unknown>;
}

export interface ToolBazaarExample {
  input: Record<string, unknown>;
  output: Record<string, unknown>;
}

export const API_SCHEMAS: Record<PaidTool, ToolSchemaPair> = {
  ci_log_sieve: {
    req: {
      type: "object",
      properties: {
        log: { type: "string", minLength: 1, maxLength: 2000000, description: "Raw CI, GitHub Actions, or build log text to compress" },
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
        code: { type: "string", minLength: 1, maxLength: 1000000, description: "Source code, diff, or manifest snippet to triage" },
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
        side: { type: "string", maxLength: 10, description: "Optional side filter, e.g. YES or NO (case-insensitive)" },
        city: { type: "string", minLength: 1, maxLength: 100, description: "Optional case-insensitive substring match on market name" },
        date: { type: "string", maxLength: 32, description: "Optional exact match on signal date (e.g. 2026-12-06)" },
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
        html: { type: "string", maxLength: 500000, description: "Raw HTML string to distill (alternative to url)" },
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
        provider: { type: "string", maxLength: 32, description: "Optional provider filter: OpenAI, Anthropic, Google, DeepSeek, xAI, Groq, OpenRouter" },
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
  ai_floor_redline_audit: {
    req: {
      type: "object",
      properties: {
        sku: { type: "string", enum: ["ultra20x", "claude_api", "gemini_pro", "chatgpt_plus", "veo_flow", "cursor_codex", "all"], examples: ["ultra20x", "claude_api", "all"], description: "AI SKU category to audit (default all)" },
        quoted_price_usd: { type: "number", minimum: 0, maximum: 1000000, examples: [49, 67.5, 1.2], description: "Seller quote in USD for the SKU's quote unit" },
        warranty_days: { type: "integer", minimum: 0, maximum: 3650, examples: [30, 0], description: "Warranty length offered, in days (0 = none)" },
      },
      examples: [{ sku: "ultra20x", quoted_price_usd: 49, warranty_days: 30 }],
    },
    res: {
      type: "object",
      properties: {
        schema_version: { type: "string" },
        anonymized: { type: "boolean" },
        baseline: { type: "object" },
        request: { type: "object" },
        input_warnings: { type: "array", items: { type: "string" } },
        audits: { type: "array", items: { type: "object" } },
        verdict: { type: "string", enum: ["SAFE_LEGAL_FLOOR", "FAIR_MARKET", "OVERPAYING", "REDLINE_HIGH_RISK", "EXPLOIT_ROLLBACK_RISK"] },
        verdict_set: { type: "array", items: { type: "string" } },
        compliance_checklist: { type: "array", items: { type: "string" } },
        disclaimer: { type: "string" },
      },
      required: ["schema_version", "anonymized", "baseline", "audits", "compliance_checklist", "disclaimer"],
    },
  },
};

export const TOOL_BAZAAR_EXAMPLES: Record<PaidTool, ToolBazaarExample> = {
  ci_log_sieve: {
    input: {
      log: "##[group]Run npm test\nFAIL src/a.test.ts\nError: expected 1 to equal 2\n##[error]Process completed with exit code 1.",
      max_errors: 5,
    },
    output: {
      total_lines: 4,
      kept_lines: 3,
      root_cause: "Error: expected 1 to equal 2",
      errors: [{ line: 3, text: "Error: expected 1 to equal 2", count: 1 }],
      remediation: ["Inspect the failing assertion in src/a.test.ts"],
    },
  },
  repo_sec_triage: {
    input: {
      code: "const q = \"SELECT * FROM users WHERE id=\" + id;\nel.innerHTML = input;",
    },
    output: {
      total_findings: 2,
      by_severity: { critical: 0, high: 1, medium: 1, low: 0 },
      findings: [{ rule: "sql-injection", severity: "high", line: 1 }],
      verdict: "block",
    },
  },
  market_edge_feed: {
    input: { min_edge: 0.05, limit: 5 },
    output: {
      generated_at: "2026-12-09T00:00:00Z",
      source: "binding",
      signals: [{ market: "NYC High Temp > 50F", side: "YES", edge: 0.12 }],
    },
  },
  web_md_distill: {
    input: { url: "https://example.com/docs", max_chars: 8000 },
    output: {
      title: "Example Docs",
      markdown: "# Example Docs\n\nAPI reference.",
      estimated_tokens: 8,
      headings: [{ level: 1, text: "Example Docs" }],
      links: [{ text: "API", href: "https://example.com/api" }],
    },
  },
  llm_cost_router: {
    input: { input_tokens_m: 50, output_tokens_m: 10, capability: "coding", limit: 3 },
    output: {
      schema_version: "2.1",
      snapshot_date: "2026-12-02",
      ranked_models: [{ id: "deepseek/deepseek-chat", provider: "DeepSeek", effective_monthly_usd: 15.2 }],
      hybrid_80_20: { monthly_usd: 22.4, savings_usd: 118.6 },
      free_credits_matches: [],
    },
  },
  x402_endpoint_audit: {
    input: { url: "https://cf-x402-mcp.yan8925298.workers.dev" },
    output: {
      url: "https://cf-x402-mcp.yan8925298.workers.dev",
      score: 100,
      grade: "A",
      x402_version: 2,
      checks: [{ id: "well_known_x402", status: "pass", points: 30 }],
      issues: [],
      recommendations: [],
    },
  },
  ai_floor_redline_audit: {
    input: { sku: "ultra20x", quoted_price_usd: 49, warranty_days: 30 },
    output: {
      schema_version: "1",
      anonymized: true,
      baseline: { snapshot_date: "2026-12-06", audited_listings: 949, direct_supply_sources: 123, price_points: 759, anonymized: true },
      audits: [{ sku: "ultra20x", verdict: "REDLINE_HIGH_RISK" }],
      verdict: "REDLINE_HIGH_RISK",
      compliance_checklist: ["1. Price sanity: compare the quote with public list price."],
      disclaimer: "Statistical price intelligence only.",
    },
  },
};
