import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";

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
const sorted = [...(obj.signals || [])].sort((a, b) => b.edge - a.edge);
const kept = [];
const esc = (o) =>
  JSON.stringify(o).replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));

for (const s of sorted) {
  kept.push(s);
  const cand = esc({ generated_at: obj.generated_at ?? null, disclaimer: obj.disclaimer, stats: obj.stats, signals: kept });
  if (Buffer.byteLength(cand, "utf8") > 4800) {
    kept.pop();
    break;
  }
}

const payload = esc({ generated_at: obj.generated_at ?? null, disclaimer: obj.disclaimer, stats: obj.stats, signals: kept });
JSON.parse(payload);
const bytes = Buffer.byteLength(payload, "utf8");
const sha = crypto.createHash("sha256").update(payload, "ascii").digest("hex").toUpperCase();

if (!force && sha === oldSha) {
  console.log(`unchanged (${sha}, ${bytes} B, ${kept.length} signals), skip`);
  process.exit(0);
}
if (dryRun) {
  console.log(`[DryRun] would upload SIGNALS_JSON (${bytes} B, ${kept.length} signals, sha256=${sha})`);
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
console.log(`synced ${bytes} B (${kept.length} signals) sha256=${sha}`);
