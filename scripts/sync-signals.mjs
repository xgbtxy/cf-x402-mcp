import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const MAX_SECRET_BYTES = 4800;

const isPlainObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const isFiniteNum = (v) => typeof v === "number" && Number.isFinite(v);

export function escapeAsciiJson(o) {
  return JSON.stringify(o).replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
}

/**
 * Deterministic stats compactor: retains high-value calibration, EV, lag, and METAR
 * summary metrics while stripping verbose zero-value bands, Chinese notes, and duplicate
 * nested strategy tables so Cloudflare Workers' 4,800 B secret cap fits 20+ signals.
 */
export function compactStats(stats) {
  if (!isPlainObject(stats)) return undefined;
  const out = {};

  for (const k of [
    "calibrated_at",
    "open_trades",
    "open_events",
    "open_model_ev_usd",
    "settled_trades",
    "pnl_usd",
    "paper",
    "gate_need_markets",
  ]) {
    if (stats[k] !== undefined) out[k] = stats[k];
  }

  // Keep settled-performance metrics automatically once populated (0 B overhead while null/0).
  for (const k of ["roi", "brier_model", "brier_market"]) {
    if (stats[k] !== undefined && stats[k] !== null) out[k] = stats[k];
  }
  for (const k of ["max_drawdown_usd", "track2_arb_count"]) {
    if (isFiniteNum(stats[k]) && stats[k] > 0) out[k] = stats[k];
  }

  if (isPlainObject(stats.calibration_status)) {
    const cs = stats.calibration_status;
    const compactCs = {};
    for (const k of ["loaded", "mode", "bridge_verified", "default_sigma_c", "brier_model_test", "brier_market_test"]) {
      if (cs[k] !== undefined) compactCs[k] = cs[k];
    }
    if (Object.keys(compactCs).length > 0) out.calibration_status = compactCs;
  }

  if (isPlainObject(stats.track3_lag_stats)) {
    const ls = stats.track3_lag_stats;
    const compactLs = {};
    for (const k of ["converged_samples", "lag_min_median", "lag_hr_median", "pending_converged_open"]) {
      if (ls[k] !== undefined) compactLs[k] = ls[k];
    }
    if (Object.keys(compactLs).length > 0) out.track3_lag_stats = compactLs;
  }

  if (isPlainObject(stats.track3_metar_summary)) {
    const ms = stats.track3_metar_summary;
    const compactMs = {};
    for (const k of [
      "ts",
      "markets_scanned",
      "events_scanned",
      "total_locked_buckets",
      "exec_985_buckets",
      "suspect_spikes_count",
    ]) {
      if (ms[k] !== undefined) compactMs[k] = ms[k];
    }
    for (const k of ["exec_985_profit_usd", "best_985_profit_usd"]) {
      if (isFiniteNum(ms[k]) && ms[k] > 0) compactMs[k] = ms[k];
    }
    if (isPlainObject(ms.bands)) {
      const nonZeroBands = {};
      for (const [bandKey, bandVal] of Object.entries(ms.bands)) {
        if (isPlainObject(bandVal) && isFiniteNum(bandVal.buckets) && bandVal.buckets > 0) {
          nonZeroBands[bandKey] = bandVal;
        }
      }
      if (Object.keys(nonZeroBands).length > 0) compactMs.bands = nonZeroBands;
    }
    if (Object.keys(compactMs).length > 0) out.track3_metar_summary = compactMs;
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Clean deterministic serialization of a single signal row: keeps all core pricing,
 * edge, and filter fields while omitting zero slippage and redundant derived fields.
 */
export function compactSignal(signal, defaultStrategy) {
  if (!isPlainObject(signal) || typeof signal.market !== "string" || !isFiniteNum(signal.edge)) {
    return null;
  }
  const out = { market: signal.market };
  if (typeof signal.date === "string" && signal.date) out.date = signal.date;
  if (typeof signal.side === "string" && signal.side) out.side = signal.side;
  if (typeof signal.strategy === "string" && signal.strategy && signal.strategy !== defaultStrategy) {
    out.strategy = signal.strategy;
  }
  if (isFiniteNum(signal.model_prob)) out.model_prob = signal.model_prob;
  if (isFiniteNum(signal.ask)) out.ask = signal.ask;
  if (isFiniteNum(signal.slippage) && signal.slippage !== 0) out.slippage = signal.slippage;
  out.edge = signal.edge;
  if (isFiniteNum(signal.net_edge)) out.net_edge = signal.net_edge;
  if (isFiniteNum(signal.confidence)) out.confidence = signal.confidence;
  return out;
}

function detectDefaultStrategy(signals) {
  const counts = new Map();
  for (const s of signals) {
    if (typeof s.strategy === "string" && s.strategy) {
      counts.set(s.strategy, (counts.get(s.strategy) || 0) + 1);
    }
  }
  let best = undefined;
  let bestCount = 1;
  for (const [k, n] of counts.entries()) {
    if (n > bestCount || (n === bestCount && best && k < best)) {
      best = k;
      bestCount = n;
    }
  }
  return best;
}

export function buildSignalsPayload(obj, maxBytes = MAX_SECRET_BYTES) {
  const rawSignals = Array.isArray(obj?.signals) ? obj.signals : [];
  const valid = rawSignals.filter((s) => isPlainObject(s) && typeof s.market === "string" && isFiniteNum(s.edge));
  const sorted = [...valid].sort(
    (a, b) =>
      b.edge - a.edge ||
      (isFiniteNum(b.net_edge) ? b.net_edge : b.edge) - (isFiniteNum(a.net_edge) ? a.net_edge : a.edge) ||
      a.market.localeCompare(b.market),
  );

  const defaultStrategy = detectDefaultStrategy(sorted);
  const latestTs = sorted.map((s) => (typeof s.ts === "string" ? s.ts : "")).filter(Boolean).sort().pop();
  const generatedAt =
    (typeof obj?.generated_at === "string" && obj.generated_at) ||
    (typeof obj?.stats?.calibrated_at === "string" && obj.stats.calibrated_at) ||
    latestTs ||
    null;

  const baseStats = compactStats(obj?.stats);
  let activeStats =
    baseStats || defaultStrategy
      ? { ...(baseStats || {}), ...(defaultStrategy ? { default_strategy: defaultStrategy } : {}) }
      : undefined;
  let activeDisclaimer =
    typeof obj?.disclaimer === "string" && obj.disclaimer ? obj.disclaimer.slice(0, 160) : undefined;

  const makeEnvelope = (signals) => {
    const env = { generated_at: generatedAt };
    if (activeDisclaimer) env.disclaimer = activeDisclaimer;
    if (activeStats) env.stats = activeStats;
    env.signals = signals;
    return env;
  };

  const envelopeBytes = (signals) => Buffer.byteLength(escapeAsciiJson(makeEnvelope(signals)), "utf8");

  if (envelopeBytes([]) > maxBytes && activeStats) {
    const { calibration_status: _cs, track3_lag_stats: _ls, track3_metar_summary: _ms, ...scalars } = activeStats;
    activeStats = Object.keys(scalars).length > 0 ? scalars : undefined;
  }
  if (envelopeBytes([]) > maxBytes && activeDisclaimer) {
    activeDisclaimer = undefined;
  }
  if (envelopeBytes([]) > maxBytes && activeStats) {
    activeStats = defaultStrategy ? { default_strategy: defaultStrategy } : undefined;
  }
  if (envelopeBytes([]) > maxBytes && activeStats) {
    activeStats = undefined;
  }

  const rowDefaultStrategy =
    typeof activeStats?.default_strategy === "string" ? activeStats.default_strategy : undefined;

  const kept = [];
  for (const s of sorted) {
    const compacted = compactSignal(s, rowDefaultStrategy);
    if (!compacted) continue;
    kept.push(compacted);
    if (envelopeBytes(kept) > maxBytes) {
      kept.pop();
      break;
    }
  }

  const envelope = makeEnvelope(kept);
  const payload = escapeAsciiJson(envelope);
  const parsed = JSON.parse(payload);
  const bytes = Buffer.byteLength(payload, "utf8");
  const sha = crypto.createHash("sha256").update(payload, "ascii").digest("hex").toUpperCase();

  return { payload, bytes, count: kept.length, total: sorted.length, sha, parsed };
}

function isMainModule() {
  if (!process.argv[1]) return false;
  const selfPath = path.resolve(fileURLToPath(import.meta.url));
  const entryPath = path.resolve(process.argv[1]);
  return process.platform === "win32" ? selfPath.toLowerCase() === entryPath.toLowerCase() : selfPath === entryPath;
}

if (isMainModule()) {
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const dryRun = args.includes("--dry-run");
  const src = args.find((a) => !a.startsWith("-")) || process.env.POLY_SIGNALS_PATH || "";

  if (!src || !fs.existsSync(src)) {
    console.log("source not found, skip");
    process.exit(0);
  }

  const root = path.resolve(import.meta.dirname, "..");
  const stateDir = path.join(root, ".wrangler");
  const shaFile = path.join(stateDir, "signals.sha256");
  const oldSha = fs.existsSync(shaFile) ? fs.readFileSync(shaFile, "utf8").trim() : "";

  const obj = JSON.parse(fs.readFileSync(src, "utf8"));
  const { payload, bytes, count, total, sha } = buildSignalsPayload(obj, MAX_SECRET_BYTES);

  if (!force && sha === oldSha) {
    console.log(`unchanged (${sha}, ${bytes} B, ${count}/${total} signals), skip`);
    process.exit(0);
  }
  if (dryRun) {
    console.log(`[DryRun] would upload SIGNALS_JSON (${bytes} B, ${count}/${total} signals, sha256=${sha})`);
    process.exit(0);
  }

  const cmd = process.platform === "win32" ? "npx.cmd" : "npx";
  const res = spawnSync(cmd, ["wrangler", "secret", "put", "SIGNALS_JSON"], {
    cwd: root,
    input: payload,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);
  if (res.status !== 0) process.exit(res.status || 1);

  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(shaFile, sha, "utf8");
  console.log(`synced ${bytes} B (${count}/${total} signals) sha256=${sha}`);
}
