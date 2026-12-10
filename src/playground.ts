// Zero-CDN dark-theme Interactive x402 MCP & REST Playground and Accept content negotiation.

import { PRICES, SERVICE_VERSION, TOOL_DESCRIPTIONS, type PaidTool } from "./tools.js";
import { isFreeDryRun, isValidAddress, PLACEHOLDER_PAY_TO, type X402Env } from "./x402.js";

const TOOL_API_PATHS: Record<PaidTool, string> = {
  ci_log_sieve: "/api/ci-log-sieve",
  repo_sec_triage: "/api/repo-sec-triage",
  market_edge_feed: "/api/market-edge-feed",
  web_md_distill: "/api/web-md-distill",
  llm_cost_router: "/api/llm-cost-router",
  x402_endpoint_audit: "/api/x402-endpoint-audit",
  ai_floor_redline_audit: "/api/ai-floor-redline-audit",
};

/**
 * RFC-compliant Accept header negotiation for GET /:
 * Returns true ONLY when the client explicitly asks for text/html (q > 0)
 * and does not prioritize application/json over text/html.
 */
export function prefersHtml(request: Request): boolean {
  if (request.method !== "GET") return false;
  const accept = request.headers.get("accept");
  if (!accept || !/text\/html/i.test(accept)) return false;

  let htmlQ = -1;
  let htmlIdx = Number.POSITIVE_INFINITY;
  let jsonQ = -1;
  let jsonIdx = Number.POSITIVE_INFINITY;

  const parts = accept.split(",");
  for (let i = 0; i < parts.length; i++) {
    const raw = parts[i].trim();
    if (!raw) continue;
    const [rawType, ...params] = raw.split(";");
    const mime = rawType.trim().toLowerCase();
    let q = 1;
    for (const p of params) {
      const m = p.trim().match(/^q\s*=\s*([0-9.]+)$/i);
      if (m) {
        const parsed = Number.parseFloat(m[1]);
        if (Number.isFinite(parsed)) q = Math.max(0, Math.min(1, parsed));
      }
    }
    if (mime === "text/html") {
      if (q > htmlQ) {
        htmlQ = q;
        htmlIdx = i;
      }
    } else if (mime === "application/json") {
      if (q > jsonQ) {
        jsonQ = q;
        jsonIdx = i;
      }
    }
  }

  if (htmlQ <= 0) return false;
  if (jsonQ > htmlQ) return false;
  if (jsonQ === htmlQ && jsonIdx < htmlIdx) return false;
  return true;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderPlaygroundHtml(origin: string, env: X402Env): string {
  const safeOrigin = origin.replace(/\/$/, "");
  const network = env.NETWORK || "eip155:8453";
  const payTo = isValidAddress(env.PAY_TO) ? env.PAY_TO : PLACEHOLDER_PAY_TO;
  const dryRun = isFreeDryRun(env);
  const tools = Object.keys(PRICES) as PaidTool[];

  const mcpConfig = JSON.stringify(
    {
      mcpServers: {
        "cf-x402-mcp": {
          type: "http",
          url: `${safeOrigin}/mcp`,
        },
      },
    },
    null,
    2,
  );

  const cursorConfig = JSON.stringify(
    {
      mcpServers: {
        "cf-x402-mcp": {
          url: `${safeOrigin}/mcp`,
        },
      },
    },
    null,
    2,
  );

  const curlSample = `curl -sS -X POST "${safeOrigin}/api/x402-endpoint-audit?sample=true" \\\n  -H "Content-Type: application/json" \\\n  -d '{}'`;
  const curl402 = `curl -i -sS -X POST "${safeOrigin}/api/x402-endpoint-audit" \\\n  -H "Content-Type: application/json" \\\n  -d '{"url":"${safeOrigin}"}'`;
  const curlPreview = `curl -sS "${safeOrigin}/api/poly-signals/preview"`;

  const toolCardsHtml = tools
    .map((name) => {
      const route = TOOL_API_PATHS[name];
      const price = PRICES[name];
      const desc = TOOL_DESCRIPTIONS[name];
      return `
      <article class="card">
        <div class="card-head">
          <div>
            <h3 class="tool-name">${escapeHtml(name)}</h3>
            <code class="route-pill">POST ${escapeHtml(route)}</code>
          </div>
          <span class="price-badge">$${escapeHtml(price)} USDC</span>
        </div>
        <p class="tool-desc">${escapeHtml(desc)}</p>
        <div class="card-actions">
          <button type="button" class="btn btn-primary" data-sample-route="${escapeHtml(route)}" data-tool="${escapeHtml(name)}">Run Free Sample ($0)</button>
          <button type="button" class="btn btn-ghost" data-probe-route="${escapeHtml(route)}" data-tool="${escapeHtml(name)}">Inspect 402</button>
        </div>
      </article>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>cf-x402-mcp v${escapeHtml(SERVICE_VERSION)} — Interactive x402 MCP &amp; REST Playground</title>
  <style>
    :root {
      --bg: #0b0f14;
      --surface: #111822;
      --surface-2: #16202e;
      --border: #243245;
      --text: #e6edf3;
      --muted: #8b9bb0;
      --accent: #7cf0b0;
      --accent-dim: rgba(124, 240, 176, 0.14);
      --warn: #f5b95b;
      --warn-dim: rgba(245, 185, 91, 0.14);
      --err: #f87171;
      --blue: #60a5fa;
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
      --sans: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: radial-gradient(circle at top right, #122130 0%, var(--bg) 52%);
      color: var(--text);
      font-family: var(--sans);
      line-height: 1.5;
    }
    a { color: var(--accent); text-decoration: none; }
    a:hover { text-decoration: underline; }
    .wrap { max-width: 1120px; margin: 0 auto; padding: 28px 20px 56px; }
    header {
      border: 1px solid var(--border);
      background: linear-gradient(180deg, rgba(22,32,46,0.92), rgba(17,24,34,0.96));
      border-radius: 14px;
      padding: 24px;
      margin-bottom: 22px;
    }
    .title-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
    h1 { margin: 0; font-size: 1.55rem; letter-spacing: -0.02em; }
    .badges { display: flex; flex-wrap: wrap; gap: 8px; }
    .badge {
      font-family: var(--mono);
      font-size: 0.75rem;
      padding: 4px 10px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--surface-2);
      color: var(--text);
    }
    .badge-accent { border-color: rgba(124,240,176,0.45); background: var(--accent-dim); color: var(--accent); }
    .badge-warn { border-color: rgba(245,185,91,0.45); background: var(--warn-dim); color: var(--warn); }
    .subtitle { margin: 10px 0 16px; color: var(--muted); font-size: 0.95rem; max-width: 78ch; }
    .quick-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 14px; }
    .links-row { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 14px; font-family: var(--mono); font-size: 0.8rem; color: var(--muted); }
    .section-title { font-size: 1.05rem; margin: 26px 0 12px; display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .section-sub { font-size: 0.82rem; color: var(--muted); font-weight: 400; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(310px, 1fr)); gap: 14px; }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 16px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 12px;
      transition: border-color 0.15s ease;
    }
    .card:hover { border-color: rgba(124,240,176,0.45); }
    .card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
    .tool-name { margin: 0 0 4px; font-family: var(--mono); font-size: 0.96rem; color: var(--text); }
    .route-pill {
      display: inline-block;
      font-family: var(--mono);
      font-size: 0.74rem;
      color: var(--blue);
      background: rgba(96,165,250,0.1);
      padding: 2px 7px;
      border-radius: 6px;
    }
    .price-badge {
      font-family: var(--mono);
      font-size: 0.78rem;
      font-weight: 600;
      white-space: nowrap;
      color: var(--accent);
      background: var(--accent-dim);
      border: 1px solid rgba(124,240,176,0.35);
      padding: 4px 9px;
      border-radius: 8px;
    }
    .tool-desc { margin: 0; color: var(--muted); font-size: 0.86rem; }
    .card-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .btn {
      cursor: pointer;
      border-radius: 8px;
      font-size: 0.82rem;
      font-weight: 600;
      padding: 7px 12px;
      border: 1px solid var(--border);
      transition: background 0.12s ease, border-color 0.12s ease, transform 0.08s ease;
    }
    .btn:active { transform: translateY(1px); }
    .btn-primary { background: var(--accent); color: #06140d; border-color: var(--accent); }
    .btn-primary:hover { background: #96f5c0; }
    .btn-secondary { background: rgba(96,165,250,0.16); color: #bfdbfe; border-color: rgba(96,165,250,0.4); }
    .btn-secondary:hover { background: rgba(96,165,250,0.26); }
    .btn-ghost { background: var(--surface-2); color: var(--text); }
    .btn-ghost:hover { border-color: var(--muted); }
    .console {
      margin-top: 20px;
      background: #080c11;
      border: 1px solid var(--border);
      border-radius: 12px;
      overflow: hidden;
    }
    .console-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 14px;
      background: var(--surface-2);
      border-bottom: 1px solid var(--border);
      font-family: var(--mono);
      font-size: 0.8rem;
    }
    .console-meta { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .status-pill { padding: 2px 8px; border-radius: 6px; font-weight: 700; }
    .st-ok { background: var(--accent-dim); color: var(--accent); }
    .st-402 { background: var(--warn-dim); color: var(--warn); }
    .st-err { background: rgba(248,113,113,0.16); color: var(--err); }
    pre {
      margin: 0;
      padding: 14px;
      overflow-x: auto;
      font-family: var(--mono);
      font-size: 0.8rem;
      line-height: 1.5;
      color: #d6e2f0;
      max-height: 420px;
    }
    .snippets { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 14px; }
    .snippet-box {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      overflow: hidden;
    }
    .snippet-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 9px 12px;
      background: var(--surface-2);
      border-bottom: 1px solid var(--border);
      font-size: 0.82rem;
      font-weight: 600;
    }
    footer { margin-top: 32px; color: var(--muted); font-size: 0.8rem; font-family: var(--mono); display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div class="title-row">
        <h1>cf-x402-mcp <span style="color:var(--accent)">Playground</span></h1>
        <div class="badges">
          <span class="badge badge-accent">v${escapeHtml(SERVICE_VERSION)}</span>
          <span class="badge">x402 v2</span>
          <span class="badge">Base USDC (${escapeHtml(network)})</span>
          <span class="badge">${tools.length} Paid Tools</span>
          ${dryRun ? '<span class="badge badge-warn">FREE_DRY_RUN=true</span>' : '<span class="badge">Paywall Active</span>'}
        </div>
      </div>
      <p class="subtitle">
        Stateless Streamable-HTTP MCP &amp; REST developer tool suite settled in USDC on Base via x402 v2.
        Test every tool for $0 with <code>?sample=true</code> or inspect live HTTP <code>402</code> challenges directly below.
      </p>
      <div class="quick-bar">
        <button type="button" class="btn btn-secondary" id="btn-preview">Preview Live Quant Signal ($0)</button>
        <button type="button" class="btn btn-primary" data-sample-route="/api/x402-endpoint-audit" data-tool="x402_endpoint_audit">Try x402 Endpoint Audit Sample ($0)</button>
        <button type="button" class="btn btn-primary" data-sample-route="/api/ai-floor-redline-audit" data-tool="ai_floor_redline_audit">Try AI Floor Redline Audit Sample ($0)</button>
        <button type="button" class="btn btn-ghost" data-probe-route="/api/x402-endpoint-audit" data-tool="x402_endpoint_audit">Inspect Live 402 Challenge</button>
      </div>
      <div class="links-row">
        <span>MCP: <a href="/mcp">/mcp</a></span>
        <span>Agentic Web (Profile 0.3): <a href="/agentic-web">/agentic-web</a></span>
        <span>Agent Manifest: <a href="/agent-manifest.json">/agent-manifest.json</a></span>
        <span>Manifest: <a href="/.well-known/x402">/.well-known/x402</a></span>
        <span>OpenAPI 3.1: <a href="/openapi.json">/openapi.json</a></span>
        <span>Agent Doc: <a href="/llms.txt">/llms.txt</a></span>
        <span>Health JSON: <a href="/health">/health</a></span>
      </div>
    </header>

    <div class="section-title">
      <span>Paid Tools &amp; Free 1-Click Sample Runner</span>
      <span class="section-sub">All tools also available via MCP <code>POST /mcp</code> (plus free <code>sample_tools</code>)</span>
    </div>
    <section class="grid">
      ${toolCardsHtml}
    </section>

    <section class="console" aria-live="polite">
      <div class="console-bar">
        <div class="console-meta">
          <strong id="out-title">Output Console</strong>
          <span id="out-status" class="status-pill st-ok">READY</span>
          <span id="out-latency" style="color:var(--muted)">Click any "Run Free Sample" or "Preview Live Quant Signal" button</span>
        </div>
        <button type="button" class="btn btn-ghost" id="btn-copy-out">Copy JSON</button>
      </div>
      <pre id="out-body">{
  "hint": "Click a tool button above to call ?sample=true ($0) or inspect an unpaid HTTP 402 x402 v2 challenge."
}</pre>
    </section>

    <div class="section-title">
      <span>1-Click Connect: Claude Desktop, Cursor &amp; curl</span>
      <span class="section-sub">Zero API keys required — pay per call with any x402 Base-USDC wallet or try free samples</span>
    </div>
    <section class="snippets">
      <div class="snippet-box">
        <div class="snippet-head">
          <span>Claude Desktop / Streamable HTTP MCP</span>
          <button type="button" class="btn btn-ghost copy-btn" data-copy-target="snip-claude">Copy</button>
        </div>
        <pre id="snip-claude">${escapeHtml(mcpConfig)}</pre>
      </div>
      <div class="snippet-box">
        <div class="snippet-head">
          <span>Cursor MCP (<code>.cursor/mcp.json</code>)</span>
          <button type="button" class="btn btn-ghost copy-btn" data-copy-target="snip-cursor">Copy</button>
        </div>
        <pre id="snip-cursor">${escapeHtml(cursorConfig)}</pre>
      </div>
      <div class="snippet-box">
        <div class="snippet-head">
          <span>curl — Free Sample Call ($0)</span>
          <button type="button" class="btn btn-ghost copy-btn" data-copy-target="snip-curl-sample">Copy</button>
        </div>
        <pre id="snip-curl-sample">${escapeHtml(curlSample)}</pre>
      </div>
      <div class="snippet-box">
        <div class="snippet-head">
          <span>curl — Paid 402 Challenge &amp; Signal Preview</span>
          <button type="button" class="btn btn-ghost copy-btn" data-copy-target="snip-curl-402">Copy</button>
        </div>
        <pre id="snip-curl-402">${escapeHtml(curl402 + "\n\n# Free 1-signal preview:\n" + curlPreview)}</pre>
      </div>
    </section>

    <footer>
      <span>payTo: ${escapeHtml(payTo)} · <a href="https://glama.ai/mcp/connectors/io.github.xgbtxy/cf-x402-mcp" rel="noopener">Glama Connector</a></span>
      <span>JSON API clients requesting Accept: application/json receive the compact status payload at GET / and GET /health.</span>
    </footer>
  </div>

  <script>
    (function () {
      const outTitle = document.getElementById("out-title");
      const outStatus = document.getElementById("out-status");
      const outLatency = document.getElementById("out-latency");
      const outBody = document.getElementById("out-body");

      function setOutput(title, statusText, statusClass, latencyText, payload) {
        outTitle.textContent = title;
        outStatus.textContent = statusText;
        outStatus.className = "status-pill " + statusClass;
        outLatency.textContent = latencyText;
        outBody.textContent = typeof payload === "string" ? payload : JSON.stringify(payload, null, 2);
      }

      async function runRequest(label, url, options) {
        const t0 = performance.now();
        setOutput(label, "LOADING", "st-402", "Sending request...", "Waiting for response...");
        try {
          const res = await fetch(url, options);
          const ms = Math.round(performance.now() - t0);
          const raw = await res.text();
          let parsed = raw;
          try { parsed = JSON.parse(raw); } catch (_) {}

          let payload = parsed;
          if (res.status === 402) {
            const pr = res.headers.get("PAYMENT-REQUIRED");
            let decoded = null;
            if (pr) {
              try { decoded = JSON.parse(atob(pr)); } catch (_) {}
            }
            payload = {
              http_status: 402,
              payment_required_header_present: Boolean(pr),
              cors_expose_headers: res.headers.get("Access-Control-Expose-Headers"),
              decoded_challenge: decoded || parsed,
            };
          }

          const cls = res.status >= 200 && res.status < 300 ? "st-ok" : (res.status === 402 ? "st-402" : "st-err");
          setOutput(label, "HTTP " + res.status, cls, ms + " ms", payload);
        } catch (err) {
          setOutput(label, "ERROR", "st-err", "Request failed", String(err));
        }
      }

      document.querySelectorAll("[data-sample-route]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          const route = btn.getAttribute("data-sample-route");
          const tool = btn.getAttribute("data-tool");
          runRequest("POST " + route + "?sample=true (" + tool + ")", route + "?sample=true", {
            method: "POST",
            headers: { "content-type": "application/json", accept: "application/json" },
            body: "{}",
          });
        });
      });

      document.querySelectorAll("[data-probe-route]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          const route = btn.getAttribute("data-probe-route");
          const tool = btn.getAttribute("data-tool");
          runRequest("POST " + route + " [unpaid 402 check] (" + tool + ")", route, {
            method: "POST",
            headers: { "content-type": "application/json", accept: "application/json" },
            body: "{}",
          });
        });
      });

      const previewBtn = document.getElementById("btn-preview");
      if (previewBtn) {
        previewBtn.addEventListener("click", function () {
          runRequest("GET /api/poly-signals/preview", "/api/poly-signals/preview", {
            method: "GET",
            headers: { accept: "application/json" },
          });
        });
      }

      async function copyText(text, btn) {
        const orig = btn.textContent;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
          } else {
            const ta = document.createElement("textarea");
            ta.value = text;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand("copy");
            document.body.removeChild(ta);
          }
          btn.textContent = "Copied!";
        } catch (_) {
          btn.textContent = "Copy failed";
        }
        setTimeout(function () { btn.textContent = orig; }, 1400);
      }

      document.querySelectorAll(".copy-btn").forEach(function (btn) {
        btn.addEventListener("click", function () {
          const id = btn.getAttribute("data-copy-target");
          const el = id ? document.getElementById(id) : null;
          if (el) copyText(el.textContent || "", btn);
        });
      });

      const copyOutBtn = document.getElementById("btn-copy-out");
      if (copyOutBtn) {
        copyOutBtn.addEventListener("click", function () {
          copyText(outBody.textContent || "", copyOutBtn);
        });
      }
    })();
  </script>
</body>
</html>`;
}
