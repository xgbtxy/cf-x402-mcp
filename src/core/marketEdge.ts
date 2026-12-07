export interface Signal {
  market: string;
  side: "YES" | "NO" | string;
  edge: number; // estimated edge, 0..1
  confidence?: number;
  [k: string]: unknown;
}

export interface SignalsFile {
  generated_at: string;
  disclaimer?: string;
  stats?: Record<string, unknown>;
  signals: Signal[];
  source: "remote" | "binding" | "demo";
}

export const DEMO_SIGNALS: SignalsFile = {
  generated_at: "2026-01-01T00:00:00Z",
  source: "demo",
  signals: [
    { market: "demo-market-a", side: "YES", edge: 0.07, confidence: 0.62 },
    { market: "demo-market-b", side: "NO", edge: 0.04, confidence: 0.55 },
    { market: "demo-market-c", side: "YES", edge: 0.02, confidence: 0.5 },
  ],
};

export function normalizeSignals(data: unknown, source: SignalsFile["source"]): SignalsFile | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  const arr = Array.isArray(d) ? d : d.signals;
  if (!Array.isArray(arr)) return null;
  const stats =
    d.stats && typeof d.stats === "object" && !Array.isArray(d.stats)
      ? (d.stats as Record<string, unknown>)
      : undefined;
  const wireDefaults =
    d._d && typeof d._d === "object" && !Array.isArray(d._d)
      ? (d._d as Record<string, unknown>)
      : undefined;
  const pickStr = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  const defaultStrategy = pickStr(stats?.default_strategy) || pickStr(wireDefaults?.strategy);
  const defaultSide = pickStr(wireDefaults?.side);
  const defaultDate = pickStr(wireDefaults?.date);
  const defaultStatus = pickStr(wireDefaults?.status);
  const signals = arr
    .filter(
      (s): s is Signal =>
        !!s &&
        typeof s === "object" &&
        !Array.isArray(s) &&
        typeof (s as Signal).market === "string" &&
        typeof (s as Signal).edge === "number" &&
        Number.isFinite((s as Signal).edge),
    )
    .map((s) => {
      const patch: Record<string, unknown> = {};
      if (defaultSide && !pickStr(s.side)) patch.side = defaultSide;
      if (defaultDate && !pickStr(s.date)) patch.date = defaultDate;
      if (defaultStatus && !pickStr(s.status)) patch.status = defaultStatus;
      if (defaultStrategy && !pickStr(s.strategy)) patch.strategy = defaultStrategy;
      return Object.keys(patch).length > 0 ? ({ ...s, ...patch } as Signal) : s;
    });
  const latestTs = signals.map((s) => (typeof s.ts === "string" ? s.ts : "")).filter(Boolean).sort().pop();
  return {
    generated_at: typeof d.generated_at === "string" ? d.generated_at : (latestTs || new Date(0).toISOString()),
    ...(typeof d.disclaimer === "string" ? { disclaimer: d.disclaimer } : {}),
    ...(stats ? { stats } : {}),
    signals,
    source,
  };
}

export interface MarketEnv { SIGNALS_URL?: string; SIGNALS_JSON?: string; }

export async function loadSignals(env: MarketEnv, fetcher: typeof fetch = fetch): Promise<SignalsFile> {
  if (env.SIGNALS_JSON) {
    try {
      const n = normalizeSignals(JSON.parse(env.SIGNALS_JSON), "binding");
      if (n) return n;
    } catch { /* fall through */ }
  }
  if (env.SIGNALS_URL && /^https:\/\//.test(env.SIGNALS_URL)) {
    try {
      const r = await fetcher(env.SIGNALS_URL);
      if (r.ok) {
        const n = normalizeSignals(await r.json(), "remote");
        if (n) return n;
      }
    } catch { /* fall through */ }
  }
  return DEMO_SIGNALS;
}

export interface EdgeFilter { side?: string; city?: string; date?: string }

export function queryEdge(file: SignalsFile, minEdge = 0, limit = 10, opts: EdgeFilter = {}): SignalsFile {
  const side = opts.side?.trim().toLowerCase();
  const city = opts.city?.trim().toLowerCase();
  const date = opts.date?.trim();
  const signals = file.signals
    .filter((s) => s.edge >= minEdge)
    .filter((s) => !side || String(s.side).toLowerCase() === side)
    .filter((s) => !city || s.market.toLowerCase().includes(city))
    .filter((s) => !date || s.date === date).sort((a, b) => b.edge - a.edge).slice(0, Math.max(1, limit));
  return { ...file, signals };
}
