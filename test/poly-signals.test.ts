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

  it("compacts expanded ~30KB P7 schema with top-level summaries and signal status while restoring full fields via marketEdge", async () => {
    const expandedP7 = {
      generated_at: "2026-12-07T02:10:42Z",
      disclaimer: "simulated signals, not financial advice",
      stats: {
        settled_trades: 25,
        settled_markets: 25,
        settled_events: 11,
        open_trades: 24,
        open_events: 17,
        pnl_usd: 69.7,
        roi: 0.1394,
        max_drawdown_usd: 143.56,
        open_model_ev_usd: 78.09,
        brier_model: 0.20476,
        brier_market: 0.17706,
        by_cohort: { pre_calib_v0: { settled_trades: 25, pnl_usd: 69.7 } },
        gate_need_markets: 50,
        gate_progress_events: 11,
        paper: true,
        calibrated_at: "2026-12-07T02:10:42Z",
        calibration_status: { loaded: true, mode: "verified_isomorphic_bridge", bridge_verified: true, brier_model_test: 0.06856, brier_market_test: 0.07347 },
        track3_lag_stats: { converged_samples: 1121, lag_min_median: 546.73, lag_hr_median: 9.11, pending_converged_open: 1039 },
        track3_metar_summary: { ts: "2026-12-07T02:10:36Z", events_scanned: 78, total_locked_buckets: 320, exec_985_buckets: 0, suspect_spikes_count: 1 },
      },
      by_strategy: { track1_nwp: { open_trades: 10 }, track2_mono: { open_trades: 14 } },
      calibration_status: { loaded: true, mode: "verified_isomorphic_bridge", bridge_verified: true, default_sigma_c: 0.9, brier_model_test: 0.06856, brier_market_test: 0.07347 },
      track2_arb_count: 0,
      track2_arb_summary: { ts: "2026-12-07T02:06:05Z", markets_scanned: 2102, events_scanned: 199, opp_count: 0, closest_overrounds: { verbose: "x".repeat(1200) } },
      track2b_arb_count: 1,
      track2b_mono_summary: {
        ts: "2026-12-07T02:19:53Z",
        markets_scanned: 1596,
        events_scanned: 333,
        pairs_checked: 7784,
        opp_count: 1,
        total_profit_usd: 0.2754,
        best_profit_usd: 0.2754,
        closest: Array.from({ length: 15 }, (_, i) => ({ slug: `event-${i}`, detail: "y".repeat(700) })),
      },
      track3_metar_summary: { ts: "2026-12-07T02:10:36Z", markets_scanned: 848, events_scanned: 78, total_locked_buckets: 320, exec_985_buckets: 0, suspect_spikes_count: 1 },
      signals: [
        {
          market: "Bitcoin dip to $35,000 by December 31, 2026? + NO(Bit...",
          date: "2026-12-31",
          city: "bitcoin",
          side: "YES+NO",
          strategy: "track2_mono",
          status: "arb_live",
          model_prob: 1.0,
          ask: 0.991,
          slippage: 0.0035,
          edge: 0.009,
          net_edge: 0.0055,
          confidence: 1.0,
          ts: "2026-12-07T02:19:53Z",
        },
        ...Array.from({ length: 19 }, (_, i) => ({
          market: `Will the highest temperature in City${i} be between ${50 + i}-${51 + i}°F on December ${i < 6 ? 7 : 8}?`,
          date: i < 6 ? "2026-12-07" : "2026-12-08",
          city: `city${i}`,
          side: "NO",
          strategy: "track1_nwp",
          status: i < 5 ? "open_position" : "watchlist_candidate",
          model_prob: 0.65,
          ask: 0.3,
          avg_px: 0.305,
          entry_avg_px: 0.31,
          slippage: 0.005,
          edge: Number((0.36 - i * 0.012).toFixed(3)),
          net_edge: Number((0.355 - i * 0.012).toFixed(3)),
          ts: "2026-12-07T02:10:16",
        })),
      ],
    };

    const built = buildSignalsPayload(expandedP7, MAX_SECRET_BYTES);
    expect(built.count).toBe(20);
    expect(built.total).toBe(20);
    expect(built.bytes).toBeLessThanOrEqual(MAX_SECRET_BYTES);
    expect(built.parsed._d).toEqual({ side: "NO", date: "2026-12-08", status: "watchlist_candidate" });
    expect(built.parsed.stats).toMatchObject({
      settled_trades: 25,
      settled_events: 11,
      pnl_usd: 69.7,
      roi: 0.1394,
      max_drawdown_usd: 143.56,
      gate_progress_events: 11,
      track2b_arb_count: 1,
      calibration_status: { default_sigma_c: 0.9, bridge_verified: true },
      track3_metar_summary: { markets_scanned: 848, events_scanned: 78, total_locked_buckets: 320 },
      track2b_mono_summary: { markets_scanned: 1596, events_scanned: 333, opp_count: 1, total_profit_usd: 0.2754 },
    });
    expect((built.parsed.stats as Record<string, unknown>).track2_arb_summary).toBeUndefined();

    // Round-trip via loadSignals restores side/date/status/strategy and never exposes wire _d
    const loaded = await loadSignals({ SIGNALS_JSON: built.payload });
    expect((loaded as unknown as Record<string, unknown>)._d).toBeUndefined();
    expect(loaded.signals).toHaveLength(20);
    expect(loaded.signals.filter((s) => s.status === "arb_live")).toHaveLength(1);
    expect(loaded.signals.filter((s) => s.status === "open_position")).toHaveLength(5);
    expect(loaded.signals.filter((s) => s.status === "watchlist_candidate")).toHaveLength(14);
    expect(loaded.signals.find((s) => s.status === "arb_live")).toMatchObject({ side: "YES+NO", strategy: "track2_mono", date: "2026-12-31" });
    expect(queryEdge(loaded, 0, 20, { side: "no", date: "2026-12-08" }).signals).toHaveLength(13);
  });
});
