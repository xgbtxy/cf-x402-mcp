import { describe, it, expect } from "vitest";
import { handle, type Env } from "../src/index";
import { loadSignals, queryEdge, type SignalsFile } from "../src/core/marketEdge";
import { buildSignalsPayload, compactSignal, compactStats, MAX_SECRET_BYTES } from "../scripts/sync-signals.mjs";

const ENV: Env = { PAY_TO: "0x" + "2".repeat(40) };
const file: SignalsFile = {
  generated_at: "x", source: "demo",
  signals: [
    { market: "Highest temp in Austin", side: "YES", edge: 0.1, date: "2026-12-06" },
    { market: "Highest temp in Boston", side: "NO", edge: 0.2, date: "2026-12-06" },
    { market: "Rain in austin", side: "NO", edge: 0.05, date: "2026-12-07" },
  ],
};
const post = (path: string) => new Request("https://w.test" + path, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });

describe("/api/poly-signals", () => {
  it("402 when unpaid", async () => {
    const r = await handle(post("/api/poly-signals"), ENV);
    expect(r.status).toBe(402);
  });
  it("sample=true is free 200", async () => {
    const r = await handle(post("/api/poly-signals?sample=true"), ENV);
    expect(r.status).toBe(200);
    expect(((await r.json()) as any).signals.length).toBeGreaterThan(0);
  });
  it("in openapi with filter fields", async () => {
    const j: any = await (await handle(new Request("https://w.test/openapi.json"), ENV)).json();
    const props = j.paths["/api/poly-signals"].post.requestBody.content["application/json"].schema.properties;
    expect(Object.keys(props)).toEqual(expect.arrayContaining(["side", "city", "date"]));
  });
});

describe("queryEdge filters", () => {
  it("city case-insensitive substring", () => {
    expect(queryEdge(file, 0, 10, { city: "AUSTIN" }).signals).toHaveLength(2);
  });
  it("side case-insensitive", () => {
    expect(queryEdge(file, 0, 10, { side: "no" }).signals.map((s) => s.edge)).toEqual([0.2, 0.05]);
  });
  it("date exact + combined", () => {
    expect(queryEdge(file, 0, 10, { date: "2026-12-06" }).signals).toHaveLength(2);
    expect(queryEdge(file, 0, 10, { date: "2026-12-06", city: "austin", side: "yes" }).signals).toHaveLength(1);
  });
  it("backward compatible", () => {
    expect(queryEdge(file, 0.1, 10).signals).toHaveLength(2);
  });
});

describe("sync-signals compaction & marketEdge compatibility", () => {
  const verboseStats = {
    settled_trades: 0,
    settled_markets: 0,
    settled_events: 0,
    open_trades: 30,
    open_events: 15,
    pnl_usd: 0,
    roi: null,
    max_drawdown_usd: 0.0,
    open_model_ev_usd: 598.77,
    brier_model: null,
    brier_market: null,
    by_strategy: {
      track1_nwp: { open_trades: 30, open_events: 15, open_cost_usd: 600.0, open_model_ev_usd: 598.77 },
      track3_metar: { open_trades: 0, open_events: 0, open_cost_usd: 0.0, open_model_ev_usd: 0.0 },
    },
    gate_need_markets: 50,
    gate_need_events: 50,
    paper: true,
    calibrated_at: "2026-12-06T12:10:26Z",
    calibration_status: {
      loaded: true,
      mode: "verified_isomorphic_bridge",
      bridge_verified: true,
      default_sigma_c: 0.9,
      generated_at: "2026-12-06T05:18:50+00:00",
      brier_model_test: 0.06856,
      brier_market_test: 0.07347,
    },
    track2_arb_count: 0,
    track3_lag_stats: {
      settled_with_closed_ts: 736,
      converged_samples: 600,
      lag_min_p25: 156.03,
      lag_min_median: 328.32,
      lag_min_p75: 584.0,
      lag_min_p90: 947.15,
      lag_min_max: 1161.22,
      lag_hr_median: 5.47,
      pending_converged_open: 1102,
      note: "Verbose localized lag note that bloats ASCII-escaped Cloudflare secrets",
    },
    track3_metar_summary: {
      ts: "2026-12-06T12:09:19Z",
      markets_scanned: 848,
      events_scanned: 78,
      events_with_obs: 78,
      total_locked_buckets: 330,
      exec_985_buckets: 0,
      exec_985_profit_usd: 0.0,
      best_985_profit_usd: 0.0,
      bands: {
        "<=0.995": { buckets: 0, depth_usd: 0, shares: 0, avg_px: null, profit_usd: 0 },
        "<=0.990": { buckets: 0, depth_usd: 0, shares: 0, avg_px: null, profit_usd: 0 },
        "<=0.985": { buckets: 0, depth_usd: 0, shares: 0, avg_px: null, profit_usd: 0 },
        "<=0.950": { buckets: 0, depth_usd: 0, shares: 0, avg_px: null, profit_usd: 0 },
      },
      suspect_spikes_count: 1,
    },
  };

  it("compactStats strips zero bands and duplicate subobjects while keeping high-value metrics", () => {
    const c = compactStats(verboseStats)!;
    expect(c).toMatchObject({
      calibrated_at: "2026-12-06T12:10:26Z",
      open_trades: 30,
      open_events: 15,
      open_model_ev_usd: 598.77,
      settled_trades: 0,
      pnl_usd: 0,
      paper: true,
      gate_need_markets: 50,
      calibration_status: {
        loaded: true,
        mode: "verified_isomorphic_bridge",
        bridge_verified: true,
        default_sigma_c: 0.9,
        brier_model_test: 0.06856,
        brier_market_test: 0.07347,
      },
      track3_lag_stats: {
        converged_samples: 600,
        lag_min_median: 328.32,
        lag_hr_median: 5.47,
        pending_converged_open: 1102,
      },
      track3_metar_summary: {
        ts: "2026-12-06T12:09:19Z",
        markets_scanned: 848,
        events_scanned: 78,
        total_locked_buckets: 330,
        exec_985_buckets: 0,
        suspect_spikes_count: 1,
      },
    });
    expect(c.by_strategy).toBeUndefined();
    expect((c.track3_lag_stats as Record<string, unknown>).note).toBeUndefined();
    expect((c.track3_metar_summary as Record<string, unknown>).bands).toBeUndefined();

    // Retains non-zero bands and populated settled metrics when present
    const populated = compactStats({
      ...verboseStats,
      roi: 0.14,
      brier_model: 0.062,
      track3_metar_summary: {
        ...verboseStats.track3_metar_summary,
        exec_985_buckets: 2,
        exec_985_profit_usd: 14.5,
        bands: {
          "<=0.995": { buckets: 0, depth_usd: 0, profit_usd: 0 },
          "<=0.985": { buckets: 2, depth_usd: 250, profit_usd: 14.5 },
        },
      },
    })!;
    expect(populated.roi).toBe(0.14);
    expect(populated.brier_model).toBe(0.062);
    expect((populated.track3_metar_summary as Record<string, any>).bands).toEqual({
      "<=0.985": { buckets: 2, depth_usd: 250, profit_usd: 14.5 },
    });
  });

  it("buildSignalsPayload fits >= 20 signals under 4800 B and stays 100% compatible with marketEdge + preview", async () => {
    const cities = ["Austin", "Wuhan", "Miami", "Munich", "Paris", "Busan", "Singapore", "Tokyo", "Beijing", "Madrid", "Warsaw", "London", "Lucknow", "Shanghai", "Seoul"];
    const rawSignals = Array.from({ length: 30 }, (_, idx) => {
      const city = cities[idx % cities.length];
      const edge = Number((0.45 - idx * 0.011).toFixed(3));
      const slip = idx % 3 === 0 ? 0.008 : 0;
      return {
        market: `Will the highest temperature in ${city} be ${10 + idx}°C on December ${idx < 6 ? 7 : 6}?`,
        date: idx < 6 ? "2026-12-07" : "2026-12-06",
        city: city.toLowerCase(),
        side: idx % 4 === 0 ? "YES" : "NO",
        strategy: idx === 1 ? "track3_metar" : "track1_nwp",
        model_prob: 0.85,
        ask: 0.4,
        avg_px: 0.4 + slip,
        slippage: slip,
        edge,
        net_edge: Number((edge - slip).toFixed(3)),
        ts: "2026-12-06T06:02:52",
      };
    });

    const built = buildSignalsPayload({ disclaimer: "sim", stats: verboseStats, signals: rawSignals }, MAX_SECRET_BYTES);
    expect(built.bytes).toBeLessThanOrEqual(MAX_SECRET_BYTES);
    expect(built.count).toBeGreaterThanOrEqual(20);
    expect(built.total).toBe(30);
    expect(built.parsed.generated_at).toBe("2026-12-06T12:10:26Z");
    expect((built.parsed.stats as Record<string, unknown>).default_strategy).toBe("track1_nwp");
    // Pure ASCII-escaped JSON
    expect(/[\u007f-\uffff]/.test(built.payload)).toBe(false);
    // Distinct non-default strategy is preserved on its row while default strategy is deduplicated
    const parsedSignals = built.parsed.signals as Array<Record<string, unknown>>;
    expect(parsedSignals[0].strategy).toBeUndefined();
    expect(parsedSignals[1].strategy).toBe("track3_metar");
    expect(compactSignal({ market: "M", edge: 0.2, slippage: 0 })).toEqual({ market: "M", edge: 0.2 });

    // Round-trips cleanly through marketEdge loadSignals + queryEdge filters
    const loaded = await loadSignals({ SIGNALS_JSON: built.payload });
    expect(loaded.source).toBe("binding");
    expect(loaded.generated_at).toBe("2026-12-06T12:10:26Z");
    expect(loaded.disclaimer).toBe("sim");
    expect(loaded.stats).toMatchObject({ open_trades: 30, paper: true, default_strategy: "track1_nwp" });
    expect(loaded.signals).toHaveLength(built.count);
    expect(loaded.signals[0].edge).toBeGreaterThanOrEqual(loaded.signals[1].edge);
    // default_strategy is backfilled onto rows that omitted strategy, while explicit strategy is preserved
    expect(loaded.signals[0].strategy).toBe("track1_nwp");
    expect(loaded.signals[1].strategy).toBe("track3_metar");

    const dec7Austin = queryEdge(loaded, 0.1, 10, { date: "2026-12-07", city: "austin", side: "yes" });
    expect(dec7Austin.signals).toHaveLength(1);
    expect(dec7Austin.signals[0].market).toContain("Austin");

    // Works seamlessly through HTTP preview endpoint
    const prevRes = await handle(new Request("https://w.test/api/poly-signals/preview"), { ...ENV, SIGNALS_JSON: built.payload });
    expect(prevRes.status).toBe(200);
    const prevJson = (await prevRes.json()) as { preview: boolean; total_available: number; stats: Record<string, unknown>; signals: Array<{ edge: number; strategy?: string }> };
    expect(prevJson.preview).toBe(true);
    expect(prevJson.total_available).toBe(built.count);
    expect(prevJson.stats.open_trades).toBe(30);
    expect(prevJson.signals).toHaveLength(1);
    expect(prevJson.signals[0].edge).toBe(0.45);
    expect(prevJson.signals[0].strategy).toBe("track1_nwp");
  });

  it("caps disclaimer at 160 chars, degrades oversized stats under maxBytes, and drops non-finite edges", async () => {
    const longDisclaimer = "D".repeat(400);
    const hugeStats = {
      ...verboseStats,
      calibrated_at: "2026-12-06T12:10:26Z",
      track3_metar_summary: {
        ...verboseStats.track3_metar_summary,
        bands: Object.fromEntries(
          Array.from({ length: 40 }, (_, i) => [
            `band_${i}_${"x".repeat(30)}`,
            { buckets: i + 1, depth_usd: 1000, profit_usd: 25 },
          ]),
        ),
      },
    };
    const built = buildSignalsPayload(
      {
        disclaimer: longDisclaimer,
        stats: hugeStats,
        signals: [
          { market: "Valid A", side: "YES", edge: 0.25, strategy: "track1_nwp" },
          { market: "Valid B", side: "NO", edge: 0.15, strategy: "track1_nwp" },
        ],
      },
      300,
    );
    expect(built.bytes).toBeLessThanOrEqual(300);

    // Disclaimer truncation to <= 160 chars under normal maxBytes
    const normal = buildSignalsPayload(
      {
        disclaimer: longDisclaimer,
        signals: [{ market: "M", side: "YES", edge: 0.2 }],
      },
      MAX_SECRET_BYTES,
    );
    expect((normal.parsed.disclaimer as string).length).toBe(160);

    // Non-finite edges are filtered out by marketEdge normalizeSignals
    const loaded = await loadSignals({
      SIGNALS_JSON: JSON.stringify({
        stats: { default_strategy: "track1_nwp" },
        signals: [
          { market: "Good", side: "YES", edge: 0.2 },
          { market: "BadNull", side: "YES", edge: null },
        ],
      }),
    });
    expect(loaded.signals).toHaveLength(1);
    expect(loaded.signals[0]).toMatchObject({ market: "Good", strategy: "track1_nwp" });
  });
});
