export interface LlmModelRate {
  id: string;
  provider: string;
  model_name: string;
  tier: "economy" | "balanced" | "frontier";
  capabilities: readonly string[];
  context_window: number;
  input_per_1m: number;
  output_per_1m: number;
  cached_input_per_1m: number;
  batch_discount_pct: number;
  official_docs_url: string;
}

export interface FreeCreditProgram {
  id: string;
  provider: string;
  program_name: string;
  credit_type: "free_daily_tokens" | "monthly_usd_credit" | "startup_grant_usd" | "off_peak_discount";
  monthly_credit_usd: number;
  daily_free_tokens_m: number;
  discount_pct: number;
  max_discount_pct: number;
  eligible_model_ids: readonly string[];
  requirements: string;
  official_docs_url: string;
}

export interface LlmCostRouterInput {
  input_tokens_m?: number;
  output_tokens_m?: number;
  cache_hit_pct?: number;
  compression_pct?: number;
  use_batch?: boolean;
  capability?: string;
  provider?: string;
  limit?: number;
  include_free_credits?: boolean;
  include_market_benchmark?: boolean;
}

export const SNAPSHOT_DATE = "2026-12-02";

export const OFFICIAL_MODELS: readonly LlmModelRate[] = [
  {
    id: "openai/gpt-4.1",
    provider: "OpenAI",
    model_name: "GPT-4.1",
    tier: "frontier",
    capabilities: ["coding", "reasoning", "general", "tool_use", "long_context"],
    context_window: 1_000_000,
    input_per_1m: 2.0,
    output_per_1m: 8.0,
    cached_input_per_1m: 0.5,
    batch_discount_pct: 50,
    official_docs_url: "https://openai.com/api/pricing/",
  },
  {
    id: "openai/gpt-4.1-mini",
    provider: "OpenAI",
    model_name: "GPT-4.1 Mini",
    tier: "balanced",
    capabilities: ["coding", "general", "tool_use", "long_context"],
    context_window: 1_000_000,
    input_per_1m: 0.4,
    output_per_1m: 1.6,
    cached_input_per_1m: 0.1,
    batch_discount_pct: 50,
    official_docs_url: "https://openai.com/api/pricing/",
  },
  {
    id: "openai/gpt-4.1-nano",
    provider: "OpenAI",
    model_name: "GPT-4.1 Nano",
    tier: "economy",
    capabilities: ["general", "tool_use", "long_context"],
    context_window: 1_000_000,
    input_per_1m: 0.1,
    output_per_1m: 0.4,
    cached_input_per_1m: 0.025,
    batch_discount_pct: 50,
    official_docs_url: "https://openai.com/api/pricing/",
  },
  {
    id: "anthropic/claude-sonnet-4",
    provider: "Anthropic",
    model_name: "Claude Sonnet 4",
    tier: "frontier",
    capabilities: ["coding", "reasoning", "general", "tool_use"],
    context_window: 200_000,
    input_per_1m: 3.0,
    output_per_1m: 15.0,
    cached_input_per_1m: 0.3,
    batch_discount_pct: 50,
    official_docs_url: "https://www.anthropic.com/pricing",
  },
  {
    id: "anthropic/claude-haiku-3.5",
    provider: "Anthropic",
    model_name: "Claude 3.5 Haiku",
    tier: "balanced",
    capabilities: ["coding", "general", "tool_use"],
    context_window: 200_000,
    input_per_1m: 0.8,
    output_per_1m: 4.0,
    cached_input_per_1m: 0.08,
    batch_discount_pct: 50,
    official_docs_url: "https://www.anthropic.com/pricing",
  },
  {
    id: "google/gemini-2.5-pro",
    provider: "Google",
    model_name: "Gemini 2.5 Pro",
    tier: "frontier",
    capabilities: ["coding", "reasoning", "general", "tool_use", "long_context"],
    context_window: 1_000_000,
    input_per_1m: 1.25,
    output_per_1m: 10.0,
    cached_input_per_1m: 0.3125,
    batch_discount_pct: 50,
    official_docs_url: "https://ai.google.dev/gemini-api/docs/pricing",
  },
  {
    id: "google/gemini-2.5-flash",
    provider: "Google",
    model_name: "Gemini 2.5 Flash",
    tier: "economy",
    capabilities: ["coding", "reasoning", "general", "tool_use", "long_context"],
    context_window: 1_000_000,
    input_per_1m: 0.15,
    output_per_1m: 0.6,
    cached_input_per_1m: 0.0375,
    batch_discount_pct: 50,
    official_docs_url: "https://ai.google.dev/gemini-api/docs/pricing",
  },
  {
    id: "deepseek/deepseek-chat",
    provider: "DeepSeek",
    model_name: "DeepSeek V3 (Chat)",
    tier: "economy",
    capabilities: ["coding", "general", "tool_use"],
    context_window: 128_000,
    input_per_1m: 0.27,
    output_per_1m: 1.1,
    cached_input_per_1m: 0.07,
    batch_discount_pct: 0,
    official_docs_url: "https://api-docs.deepseek.com/quick_start/pricing",
  },
  {
    id: "deepseek/deepseek-reasoner",
    provider: "DeepSeek",
    model_name: "DeepSeek R1 (Reasoner)",
    tier: "balanced",
    capabilities: ["coding", "reasoning"],
    context_window: 128_000,
    input_per_1m: 0.55,
    output_per_1m: 2.19,
    cached_input_per_1m: 0.14,
    batch_discount_pct: 0,
    official_docs_url: "https://api-docs.deepseek.com/quick_start/pricing",
  },
  {
    id: "xai/grok-3-mini",
    provider: "xAI",
    model_name: "Grok 3 Mini",
    tier: "balanced",
    capabilities: ["coding", "reasoning", "general", "tool_use"],
    context_window: 131_072,
    input_per_1m: 0.3,
    output_per_1m: 0.5,
    cached_input_per_1m: 0.075,
    batch_discount_pct: 0,
    official_docs_url: "https://docs.x.ai/docs/models",
  },
  {
    id: "groq/llama-3.3-70b-versatile",
    provider: "Groq",
    model_name: "Llama 3.3 70B Versatile",
    tier: "balanced",
    capabilities: ["general", "coding", "tool_use"],
    context_window: 128_000,
    input_per_1m: 0.59,
    output_per_1m: 0.79,
    cached_input_per_1m: 0.59,
    batch_discount_pct: 50,
    official_docs_url: "https://groq.com/pricing/",
  },
  {
    id: "openrouter/qwen3-coder-480b",
    provider: "OpenRouter",
    model_name: "Qwen3 Coder 480B (Routed)",
    tier: "balanced",
    capabilities: ["coding", "tool_use", "long_context"],
    context_window: 262_144,
    input_per_1m: 0.3,
    output_per_1m: 1.2,
    cached_input_per_1m: 0.15,
    batch_discount_pct: 0,
    official_docs_url: "https://openrouter.ai/models",
  },
];

export const FREE_CREDITS_PROGRAMS: readonly FreeCreditProgram[] = [
  {
    id: "openai/data-sharing-free-tokens",
    provider: "OpenAI",
    program_name: "OpenAI API Data Sharing (10M Tokens/Day)",
    credit_type: "free_daily_tokens",
    monthly_credit_usd: 0,
    daily_free_tokens_m: 10,
    discount_pct: 100,
    max_discount_pct: 100,
    eligible_model_ids: ["openai/gpt-4.1-mini", "openai/gpt-4.1-nano", "openai/gpt-4.1"],
    requirements: "Opt into official OpenAI API evaluation data-sharing (Tier 1-5; non-sensitive dev/eval traffic only).",
    official_docs_url: "https://help.openai.com/en/articles/10306912-sharing-feedback-evaluation-and-fine-tuning-data-and-api-inputs-and-outputs-with-openai",
  },
  {
    id: "xai/data-sharing-monthly-credit",
    provider: "xAI",
    program_name: "xAI API Data Sharing ($150/mo Credit)",
    credit_type: "monthly_usd_credit",
    monthly_credit_usd: 150,
    daily_free_tokens_m: 0,
    discount_pct: 0,
    max_discount_pct: 0,
    eligible_model_ids: ["xai/grok-3-mini"],
    requirements: "Enable official xAI API data-sharing toggle after minimum $5 historical billing spend.",
    official_docs_url: "https://docs.x.ai/docs/data-sharing",
  },
  {
    id: "google/ai-studio-free-tier",
    provider: "Google",
    program_name: "Google AI Studio Free Tier",
    credit_type: "free_daily_tokens",
    monthly_credit_usd: 0,
    daily_free_tokens_m: 1.5,
    discount_pct: 100,
    max_discount_pct: 100,
    eligible_model_ids: ["google/gemini-2.5-flash", "google/gemini-2.5-pro"],
    requirements: "Official Google AI Studio API key under free-tier RPM/RPD quotas.",
    official_docs_url: "https://ai.google.dev/gemini-api/docs/pricing",
  },
  {
    id: "aws/activate-bedrock-claude-credits",
    provider: "Anthropic",
    program_name: "AWS Activate Startup Credits (Bedrock Claude)",
    credit_type: "startup_grant_usd",
    monthly_credit_usd: 1000,
    daily_free_tokens_m: 0,
    discount_pct: 0,
    max_discount_pct: 0,
    eligible_model_ids: ["anthropic/claude-sonnet-4", "anthropic/claude-haiku-3.5"],
    requirements: "Eligible startup approved for official AWS Activate credits ($1K-$100K) redeemable on Amazon Bedrock.",
    official_docs_url: "https://aws.amazon.com/activate/",
  },
  {
    id: "deepseek/off-peak-discount",
    provider: "DeepSeek",
    program_name: "DeepSeek Off-Peak API Window (50-75% Off)",
    credit_type: "off_peak_discount",
    monthly_credit_usd: 0,
    daily_free_tokens_m: 0,
    discount_pct: 50,
    max_discount_pct: 75,
    eligible_model_ids: ["deepseek/deepseek-chat", "deepseek/deepseek-reasoner"],
    requirements: "Schedule batch/async workloads during official UTC 16:30-00:30 off-peak window.",
    official_docs_url: "https://api-docs.deepseek.com/quick_start/pricing",
  },
];

export const ANONYMIZED_MARKET_BENCHMARK = {
  anonymized: true,
  snapshot_date: "2026-12-06",
  compliance_note: "Pure research & verification consulting only — zero account sales, zero escrow, strict anti-black-card redline.",
  sample_scope: { audited_shops: 949, direct_sources: 123, verified_quotes: 759 },
  redline_usd_floor: 55.0,
  redline_rule: "Reject any <$55 30-day full-warranty 6-seat Admin Ultra 20X offer (breaches legal 50%-intro floor).",
  interactive_calculator_url: "https://xgbtxy.github.io/tokenradar/",
  bep20_checkout_url: "https://xgbtxy.github.io/tip.html",
} as const;

function clamp(v: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function calcModelCost(
  m: LlmModelRate,
  inM: number,
  outM: number,
  cachePct: number,
  compPct: number,
  useBatch: boolean,
) {
  const base = inM * m.input_per_1m + outM * m.output_per_1m;
  const effIn = inM * (1 - compPct / 100);
  const cachedIn = effIn * (cachePct / 100);
  const optRaw = (effIn - cachedIn) * m.input_per_1m + cachedIn * m.cached_input_per_1m + outM * m.output_per_1m;
  const mult = useBatch ? 1 - m.batch_discount_pct / 100 : 1;
  const opt = optRaw * mult;
  const saved = Math.max(0, base - opt);
  const pct = base > 0 ? (saved / base) * 100 : 0;
  return {
    base_cost_usd: round2(base),
    optimized_cost_usd: round2(opt),
    savings_usd: round2(saved),
    savings_pct: round2(pct),
  };
}

export function routeLlmCost(input: LlmCostRouterInput = {}) {
  const inputM = clamp(input.input_tokens_m, 50, 0.1, 100_000);
  const outputM = clamp(input.output_tokens_m, 10, 0, 50_000);
  const cachePct = clamp(input.cache_hit_pct, 40, 0, 95);
  const compPct = clamp(input.compression_pct, 50, 0, 90);
  const useBatch = Boolean(input.use_batch);
  const cap = typeof input.capability === "string" && input.capability.trim() ? input.capability.trim().toLowerCase() : "all";
  const prov = typeof input.provider === "string" && input.provider.trim() ? input.provider.trim().toLowerCase() : "all";
  const limit = Math.trunc(clamp(input.limit, 5, 1, 12));
  const includeFreeCredits = input.include_free_credits !== false;
  const includeBenchmark = input.include_market_benchmark === true;

  const filtered = OFFICIAL_MODELS.filter((m) => {
    const capOk = cap === "all" || m.capabilities.includes(cap);
    const provOk = prov === "all" || m.provider.toLowerCase() === prov;
    return capOk && provOk;
  });
  const scope = filtered.length > 0 ? filtered : [...OFFICIAL_MODELS];

  const ranked = scope
    .map((m) => ({
      id: m.id,
      provider: m.provider,
      model_name: m.model_name,
      tier: m.tier,
      input_per_1m: m.input_per_1m,
      output_per_1m: m.output_per_1m,
      cached_input_per_1m: m.cached_input_per_1m,
      batch_discount_pct: m.batch_discount_pct,
      official_docs_url: m.official_docs_url,
      ...calcModelCost(m, inputM, outputM, cachePct, compPct, useBatch),
    }))
    .sort((a, b) => a.optimized_cost_usd - b.optimized_cost_usd);

  const frontiers = scope.filter((m) => m.tier === "frontier");
  const routines = scope.filter((m) => m.tier !== "frontier");
  const topFrontier = (frontiers.length ? frontiers : scope)
    .slice()
    .sort((a, b) => (b.input_per_1m * 0.75 + b.output_per_1m * 0.25) - (a.input_per_1m * 0.75 + a.output_per_1m * 0.25))[0];
  const topRoutine = (routines.length ? routines : scope)
    .slice()
    .sort((a, b) => (a.input_per_1m * 0.75 + a.output_per_1m * 0.25) - (b.input_per_1m * 0.75 + b.output_per_1m * 0.25))[0];

  const pureFrontierUsd = calcModelCost(topFrontier, inputM, outputM, 0, 0, false).optimized_cost_usd;
  const hybridMonthlyUsd = round2(
    calcModelCost(topRoutine, inputM * 0.8, outputM * 0.8, cachePct, compPct, useBatch).optimized_cost_usd
      + calcModelCost(topFrontier, inputM * 0.2, outputM * 0.2, cachePct, compPct, useBatch).optimized_cost_usd,
  );
  const hybridSavingsUsd = round2(Math.max(0, pureFrontierUsd - hybridMonthlyUsd));
  const hybridSavingsPct = pureFrontierUsd > 0 ? round2((hybridSavingsUsd / pureFrontierUsd) * 100) : 0;

  const byId = new Map(OFFICIAL_MODELS.map((m) => [m.id, m]));
  const totalM = inputM + outputM;
  const freeCreditsMatches = includeFreeCredits
    ? FREE_CREDITS_PROGRAMS.map((prog) => {
        const model = prog.eligible_model_ids.map((id) => byId.get(id)).find(Boolean);
        if (!model) return null;
        const base = calcModelCost(model, inputM, outputM, cachePct, 0, false).optimized_cost_usd;
        let eff = base;
        if (prog.credit_type === "free_daily_tokens") {
          const freeMonthlyM = prog.daily_free_tokens_m * 30;
          eff = totalM > 0 ? base * Math.max(0, (totalM - freeMonthlyM) / totalM) : 0;
        } else if (prog.credit_type === "monthly_usd_credit" || prog.credit_type === "startup_grant_usd") {
          eff = Math.max(0, base - prog.monthly_credit_usd);
        } else if (prog.credit_type === "off_peak_discount") {
          const disc = model.id.includes("reasoner") ? prog.max_discount_pct : prog.discount_pct;
          eff = base * (1 - 0.5 * (disc / 100));
        }
        return {
          id: prog.id,
          provider: prog.provider,
          program_name: prog.program_name,
          reference_model: model.id,
          baseline_monthly_usd: round2(base),
          effective_monthly_usd: round2(eff),
          estimated_monthly_savings_usd: round2(Math.max(0, base - eff)),
          requirements: prog.requirements,
          official_docs_url: prog.official_docs_url,
        };
      })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort((a, b) => b.estimated_monthly_savings_usd - a.estimated_monthly_savings_usd)
    : [];

  return {
    schema_version: "2.1",
    snapshot_date: SNAPSHOT_DATE,
    source_type: "official_public_docs",
    workload: {
      input_tokens_m: inputM,
      output_tokens_m: outputM,
      cache_hit_pct: cachePct,
      compression_pct: compPct,
      use_batch: useBatch,
      capability: cap,
      provider: prov,
    },
    ranked_models: ranked.slice(0, limit),
    hybrid_80_20: {
      routine_model: topRoutine.id,
      frontier_model: topFrontier.id,
      pure_frontier_usd: pureFrontierUsd,
      hybrid_monthly_usd: hybridMonthlyUsd,
      savings_usd: hybridSavingsUsd,
      savings_pct: hybridSavingsPct,
    },
    ...(includeFreeCredits ? { free_credits_matches: freeCreditsMatches } : {}),
    ...(includeBenchmark ? { market_benchmark: ANONYMIZED_MARKET_BENCHMARK } : {}),
  };
}
