/**
 * ai_floor_redline_audit — zero-dependency, fully anonymized AI subscription / API floor-price redline audit.
 *
 * Data is statistical only: sanitized price bands aggregated from a 2026-12-06 audit baseline
 * (949 audited listings, 123 direct-supply sources, 759 price points). It carries no seller names,
 * handles, domains, links or wallet data. It is price intelligence, NOT a marketplace:
 * zero account buying/selling, zero escrow, zero intermediation.
 */

export type AiSku = "ultra20x" | "claude_api" | "gemini_pro" | "chatgpt_plus" | "veo_flow" | "cursor_codex";
export type AiSkuSelector = AiSku | "all";
export type RiskVerdict = "SAFE_LEGAL_FLOOR" | "FAIR_MARKET" | "OVERPAYING" | "REDLINE_HIGH_RISK" | "EXPLOIT_ROLLBACK_RISK";

export interface PriceBand { low: number; high: number }
export interface SkuTier { id: string; label: string; low: number; high: number; unit: string }

export interface SkuProfile {
  sku: AiSku;
  label: string;
  /** Unit that `quoted_price_usd` is compared against. */
  quote_unit: string;
  /** Public list price(s) for the same unit (USD). */
  official_usd: PriceBand;
  official_note: string;
  /** Observed sanitized floor band (USD, quote_unit). */
  floor_usd: PriceBand;
  /** Sanitized market median proxy (USD, quote_unit): midpoint of the primary tier. */
  median_usd: number;
  /** Quotes strictly below this are flagged as high-risk (math anti-black-card redline). */
  redline_below_usd: number;
  /** Quotes strictly above this are flagged as overpaying. */
  overpay_above_usd: number;
  tiers: readonly SkuTier[];
  min_warranty_days: number;
  notes: readonly string[];
}

export interface AiFloorRedlineInput {
  sku?: string;
  quoted_price_usd?: number;
  warranty_days?: number;
}

export const AUDIT_BASELINE = {
  snapshot_date: "2026-12-06",
  audited_listings: 949,
  direct_supply_sources: 123,
  price_points: 759,
  anonymized: true,
} as const;

export const SKU_IDS: readonly AiSku[] = ["ultra20x", "claude_api", "gemini_pro", "chatgpt_plus", "veo_flow", "cursor_codex"];

export const SKU_PROFILES: Readonly<Record<AiSku, SkuProfile>> = {
  ultra20x: {
    sku: "ultra20x",
    label: "Ultra 20X-class premium plan (30-day, full-warranty, 6-seat Admin)",
    quote_unit: "USD per 30 days, 6-seat Admin, full warranty",
    official_usd: { low: 199.99, high: 249.99 },
    official_note: "Public monthly list price range for 20X-class premium plans.",
    floor_usd: { low: 66.65, high: 67.96 },
    median_usd: 67.31,
    redline_below_usd: 55,
    overpay_above_usd: 120,
    tiers: [
      { id: "admin6_30d_full", label: "30D full-warranty Admin 6-seat", low: 66.65, high: 67.96, unit: "USD/30d" },
      { id: "dedicated_25k", label: "Dedicated 25K credit pool", low: 30.0, high: 30.0, unit: "USD/pool" },
    ],
    min_warranty_days: 30,
    notes: [
      "Math redline: a 30D full-warranty Admin 6-seat quote below $55 breaches the legal intro-discount floor (REDLINE_HIGH_RISK).",
      "Quote <= $3 with no/short warranty implies exploit or rollback-prone supply (EXPLOIT_ROLLBACK_RISK).",
    ],
  },
  claude_api: {
    sku: "claude_api",
    label: "Claude-class API credit via relay",
    quote_unit: "USD paid per $100 of API credit",
    official_usd: { low: 100, high: 100 },
    official_note: "Official face value of $100 credit; list token prices $3/$15 per 1M (mid-tier) and $15/$75 per 1M (top-tier) input/output.",
    floor_usd: { low: 1.4, high: 1.4 },
    median_usd: 1.4,
    redline_below_usd: 0.99,
    overpay_above_usd: 30,
    tiers: [
      { id: "relay_input_1m", label: "Relay input price band", low: 1.12, high: 1.4, unit: "USD/1M input tokens" },
      { id: "credit_100", label: "$100 credit tier", low: 1.4, high: 1.4, unit: "USD/$100 credit" },
    ],
    min_warranty_days: 0,
    notes: [
      "Quote below $0.99 per $100 credit is flagged as an abnormal-price early warning (REDLINE_HIGH_RISK).",
      "Sanitized relay input band $1.12-$1.40 per 1M vs official $3 per 1M (mid-tier).",
    ],
  },
  gemini_pro: {
    sku: "gemini_pro",
    label: "Gemini Pro-class subscription term (student 12M / no-card 6M)",
    quote_unit: "USD per 6-12 month term",
    official_usd: { low: 119.94, high: 239.88 },
    official_note: "Public $19.99/month list price x 6 to 12 months.",
    floor_usd: { low: 0.3, high: 1.42 },
    median_usd: 0.86,
    redline_below_usd: 0.1,
    overpay_above_usd: 5,
    tiers: [
      { id: "student_12m", label: "Student 12M", low: 0.85, high: 1.42, unit: "USD/12M" },
      { id: "nocard_6m", label: "No-card 6M", low: 0.3, high: 1.37, unit: "USD/6M" },
    ],
    min_warranty_days: 0,
    notes: [
      "Legacy 3-month promo quotes are stale (patched upstream): treat any 3M promo claim as unverified.",
    ],
  },
  chatgpt_plus: {
    sku: "chatgpt_plus",
    label: "ChatGPT Plus-class monthly plan",
    quote_unit: "USD per month",
    official_usd: { low: 20, high: 20 },
    official_note: "Public $20/month list price.",
    floor_usd: { low: 3.15, high: 7.0 },
    median_usd: 5.08,
    redline_below_usd: 2,
    overpay_above_usd: 12,
    tiers: [{ id: "plus_monthly", label: "Plus monthly", low: 3.15, high: 7.0, unit: "USD/month" }],
    min_warranty_days: 0,
    notes: [
      "Local-fiat-only sellers with no crypto/traceable checkout are an elevated-risk channel: no chargeback path, no on-chain proof.",
    ],
  },
  veo_flow: {
    sku: "veo_flow",
    label: "Veo/Flow-class video credit pool",
    quote_unit: "USD per credit pool (45K dev pool; 25K-100K larger pools)",
    official_usd: { low: 249.99, high: 249.99 },
    official_note: "Public $249.99/month top-tier plan that bundles video credits.",
    floor_usd: { low: 4.43, high: 5.0 },
    median_usd: 4.72,
    redline_below_usd: 2,
    overpay_above_usd: 70,
    tiers: [
      { id: "dev_pool_45k", label: "45K dev pool", low: 4.43, high: 5.0, unit: "USD/pool" },
      { id: "pool_25k_100k", label: "25K-100K pools", low: 25, high: 70, unit: "USD/pool" },
    ],
    min_warranty_days: 0,
    notes: ["Larger 25K-100K pools price in the $25-$70 band; above $70 is outside the observed range."],
  },
  cursor_codex: {
    sku: "cursor_codex",
    label: "Codex tokens / Cursor-class & dev-tool bundles",
    quote_unit: "USD per bundle (Codex 10M tokens; Cursor/Grok bundle; Framer/Warp-class tools)",
    official_usd: { low: 20, high: 20 },
    official_note: "Public $20/month list price for a Cursor-class Pro plan.",
    floor_usd: { low: 0.55, high: 1.4 },
    median_usd: 0.98,
    redline_below_usd: 0.25,
    overpay_above_usd: 10,
    tiers: [
      { id: "codex_10m", label: "Codex 10M tokens", low: 0.55, high: 1.4, unit: "USD/10M tokens" },
      { id: "grok_cursor", label: "Grok + Cursor bundle", low: 7.83, high: 7.83, unit: "USD/bundle" },
      { id: "framer_warp", label: "Framer / Warp-class tool", low: 10.0, high: 10.0, unit: "USD/tool" },
    ],
    min_warranty_days: 0,
    notes: ["Bundle prices above $10 exceed the observed band for this category."],
  },
};

export const COMPLIANCE_CHECKLIST: readonly string[] = [
  "1. Price sanity: compare the quote with the public list price; discounts above ~95% need independent proof of legitimate supply.",
  "2. Payment traceability: pay only through traceable/reversible rails; never send irreversible transfers before delivery.",
  "3. Written warranty: require a stated warranty term (>= 30 days for premium seat plans) with a defined replacement SLA.",
  "4. Credential hygiene: never hand over your primary email password, 2FA seed or recovery codes.",
  "5. Provider ToS: confirm the offer is permitted by the provider's terms (no stolen payment methods, no account resale).",
  "6. Evidence retention: keep order ID, chat log and payment proof; use staged payment or neutral escrow for large orders.",
];

export const NO_ACCOUNT_TRADING_DISCLAIMER =
  "Statistical price intelligence only. This tool performs 0 account buying/selling, 0 escrow and 0 intermediation, " +
  "does not endorse any seller, and contains no seller identities, handles, domains or wallet data. Not financial or legal advice.";

const round2 = (n: number) => Math.round(n * 100) / 100;

function sanitizeSku(sku: unknown): { sku: AiSkuSelector; warning?: string } {
  if (sku === undefined || sku === null || sku === "") return { sku: "all" };
  const s = typeof sku === "string" ? sku.trim().toLowerCase() : "";
  if (s === "all" || (SKU_IDS as readonly string[]).includes(s)) return { sku: s as AiSkuSelector };
  return { sku: "all", warning: `unknown sku; expected one of ${SKU_IDS.join(", ")}, all — defaulted to all` };
}

export interface SkuAudit {
  sku: AiSku;
  label: string;
  quote_unit: string;
  official_usd: PriceBand;
  floor_usd: PriceBand;
  median_usd: number;
  thresholds: { redline_below_usd: number; overpay_above_usd: number; min_warranty_days: number };
  tiers: readonly SkuTier[];
  notes: readonly string[];
  verdict?: RiskVerdict;
  verdict_reason?: string;
  flags?: string[];
  quote_analysis?: {
    quoted_price_usd: number;
    vs_official_pct: number;
    vs_median_usd: number;
    vs_median_pct: number;
    below_observed_floor: boolean;
  };
}

/** Core verdict logic — pure and deterministic. */
export function classifyQuote(p: SkuProfile, quoted: number, warrantyDays: number | undefined): { verdict: RiskVerdict; reason: string; flags: string[] } {
  const flags: string[] = [];
  const w = warrantyDays ?? 0;
  if (warrantyDays !== undefined && w < p.min_warranty_days) flags.push(`warranty_below_${p.min_warranty_days}d`);
  if (warrantyDays === undefined && p.min_warranty_days > 0) flags.push("warranty_not_stated");
  if (quoted < p.floor_usd.low) flags.push("below_observed_floor");
  if (p.sku === "chatgpt_plus") flags.push("verify_traceable_checkout");

  if (p.sku === "ultra20x" && quoted <= 3 && w < p.min_warranty_days) {
    return { verdict: "EXPLOIT_ROLLBACK_RISK", reason: `Quote <= $3 with ${w}d warranty (<${p.min_warranty_days}d): consistent with exploit/rollback-prone supply.`, flags };
  }
  if (quoted < p.redline_below_usd) {
    return { verdict: "REDLINE_HIGH_RISK", reason: `Quote $${quoted} is below the $${p.redline_below_usd} anti-black-card redline for this SKU.`, flags };
  }
  if (quoted > p.overpay_above_usd) {
    return { verdict: "OVERPAYING", reason: `Quote $${quoted} exceeds the $${p.overpay_above_usd} upper bound of the observed market band.`, flags };
  }
  if (quoted <= p.floor_usd.high) {
    return { verdict: "SAFE_LEGAL_FLOOR", reason: `Quote $${quoted} sits within the sanitized legal floor band (<= $${p.floor_usd.high}) and above the $${p.redline_below_usd} redline.`, flags };
  }
  return { verdict: "FAIR_MARKET", reason: `Quote $${quoted} is above the floor band but within the observed market range (<= $${p.overpay_above_usd}).`, flags };
}

function auditSku(p: SkuProfile, quoted: number | undefined, warranty: number | undefined): SkuAudit {
  const base: SkuAudit = {
    sku: p.sku,
    label: p.label,
    quote_unit: p.quote_unit,
    official_usd: p.official_usd,
    floor_usd: p.floor_usd,
    median_usd: p.median_usd,
    thresholds: { redline_below_usd: p.redline_below_usd, overpay_above_usd: p.overpay_above_usd, min_warranty_days: p.min_warranty_days },
    tiers: p.tiers,
    notes: [...p.notes, p.official_note],
  };
  if (quoted === undefined) return base;
  const c = classifyQuote(p, quoted, warranty);
  const officialMid = (p.official_usd.low + p.official_usd.high) / 2;
  return {
    ...base,
    verdict: c.verdict,
    verdict_reason: c.reason,
    flags: c.flags,
    quote_analysis: {
      quoted_price_usd: quoted,
      vs_official_pct: round2(((quoted - officialMid) / officialMid) * 100),
      vs_median_usd: round2(quoted - p.median_usd),
      vs_median_pct: round2(((quoted - p.median_usd) / p.median_usd) * 100),
      below_observed_floor: quoted < p.floor_usd.low,
    },
  };
}

export function auditAiFloorRedline(input: AiFloorRedlineInput = {}) {
  const input_warnings: string[] = [];
  const { sku, warning } = sanitizeSku(input.sku);
  if (warning) input_warnings.push(warning);

  let quoted: number | undefined;
  if (input.quoted_price_usd !== undefined) {
    if (typeof input.quoted_price_usd === "number" && Number.isFinite(input.quoted_price_usd) && input.quoted_price_usd >= 0) {
      quoted = round2(Math.min(input.quoted_price_usd, 1_000_000));
    } else input_warnings.push("quoted_price_usd must be a finite number >= 0; ignored");
  }
  let warranty: number | undefined;
  if (input.warranty_days !== undefined) {
    if (typeof input.warranty_days === "number" && Number.isFinite(input.warranty_days) && input.warranty_days >= 0) {
      warranty = Math.min(Math.floor(input.warranty_days), 3650);
    } else input_warnings.push("warranty_days must be a finite number >= 0; ignored");
  }

  const profiles = sku === "all" ? SKU_IDS.map((id) => SKU_PROFILES[id]) : [SKU_PROFILES[sku]];
  const audits = profiles.map((p) => auditSku(p, quoted, warranty));
  const verdicts = audits.map((a) => a.verdict).filter((v): v is RiskVerdict => v !== undefined);
  return {
    schema_version: "1",
    anonymized: true,
    baseline: AUDIT_BASELINE,
    request: { sku, quoted_price_usd: quoted ?? null, warranty_days: warranty ?? null },
    input_warnings,
    audits,
    ...(sku !== "all" && audits[0].verdict ? { verdict: audits[0].verdict } : {}),
    ...(sku === "all" && quoted !== undefined ? { quote_screen: Object.fromEntries(audits.map((a) => [a.sku, a.verdict])), safe_skus: audits.filter((a) => a.verdict === "SAFE_LEGAL_FLOOR").map((a) => a.sku), flagged_skus: audits.filter((a) => a.verdict === "REDLINE_HIGH_RISK" || a.verdict === "EXPLOIT_ROLLBACK_RISK").map((a) => a.sku) } : {}),
    verdict_set: [...new Set(verdicts)],
    compliance_checklist: COMPLIANCE_CHECKLIST,
    disclaimer: NO_ACCOUNT_TRADING_DISCLAIMER,
  };
}
