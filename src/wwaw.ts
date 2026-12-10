// Worldwide Agentic Web (WWAW) MVP Profile 0.3 artifacts, ActionBridge, and browser runtime.
// Spec: https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md

import { PRICES, SERVICE_VERSION, TOOL_DESCRIPTIONS, type PaidTool } from "./tools.js";

export const WWAW_PROFILE = "worldwide-agentic-web-mvp/0.3";
export const WWAW_NETWORK_NAME = "cf_x402_agentware_mesh";
export const WWAW_FRONT_MAN = "agentware_concierge";
export const WWAW_DEFAULT_ROUTER = "https://api.otari.ai/api/v1";
export const WWAW_DEFAULT_MODEL = "alibaba/qwen3.8-flash";

export const WWAW_SAMPLE_QUERIES = [
  "Preview today's live quantitative prediction-market edge signal.",
  "Compress a failing CI build log into root cause and remediation steps (free sample).",
  "Audit an x402 Base-USDC endpoint manifest and HTTP 402 headers (free sample).",
  "Compare 12 official LLM APIs for an 80/20 hybrid coding workload (free sample).",
  "Triage a TypeScript snippet for SQL injection or secret leaks (free sample).",
];

export const WWAW_ALLOWED_PEERS = [
  "https://worldwideagenticweb.org",
  "https://agent-atlas-phi.vercel.app",
  "https://shutdown-clerk.pages.dev",
  "https://deadline-desk-agent.pages.dev",
];

export interface WwawActionDef {
  name: string;
  description: string;
  effect: "read";
  route: string;
  method: "GET" | "POST";
}

export const WWAW_SITE_ACTIONS: WwawActionDef[] = [
  {
    name: "preview_market_edge",
    description: "Read the free 1-signal live preview from the quantitative prediction-market edge feed.",
    effect: "read",
    route: "/api/poly-signals/preview",
    method: "GET",
  },
  {
    name: "sample_ci_log_sieve",
    description: "Run free sample CI/build log compression and root-cause extraction.",
    effect: "read",
    route: "/api/ci-log-sieve?sample=true",
    method: "POST",
  },
  {
    name: "sample_x402_audit",
    description: "Run free sample x402 v2 endpoint, OpenAPI, and CORS compliance audit.",
    effect: "read",
    route: "/api/x402-endpoint-audit?sample=true",
    method: "POST",
  },
  {
    name: "sample_llm_cost_router",
    description: "Run free sample 12-provider LLM API cost and 80/20 hybrid routing analysis.",
    effect: "read",
    route: "/api/llm-cost-router?sample=true",
    method: "POST",
  },
  {
    name: "sample_repo_sec_triage",
    description: "Run free sample static security triage with secret redaction.",
    effect: "read",
    route: "/api/repo-sec-triage?sample=true",
    method: "POST",
  },
];

function cleanOrigin(origin: string): string {
  return origin.replace(/\/$/, "");
}

export function agentManifest(origin: string) {
  const base = cleanOrigin(origin);
  return {
    profile: WWAW_PROFILE,
    brand: "cf-x402-mcp Agentware Hub",
    version: SERVICE_VERSION,
    networks: [
      {
        name: WWAW_NETWORK_NAME,
        front_man: WWAW_FRONT_MAN,
        hocon: "./cf_x402_agentware_mesh.network.json",
        description:
          "Portable multi-agent developer & market-edge mesh backed by cf-x402-mcp Streamable HTTP MCP tools and read-only site actions.",
        tags: ["agentified-website", "mcp", "x402", "base-usdc", "developer-tools"],
        sample_queries: WWAW_SAMPLE_QUERIES,
      },
    ],
    llm_router: {
      base_url: WWAW_DEFAULT_ROUTER,
      mock: false,
      byok_router: WWAW_DEFAULT_ROUTER,
    },
    allowed_peers: WWAW_ALLOWED_PEERS,
    peer_policy: {
      mode: "open",
      deny_origins: [],
      note: "Publishes read-only Profile 0.3 artifacts with CORS; peer delegation requires explicit visitor consent and denies sly_data propagation by default.",
    },
    agent_mcp: agentMcpMetadata(base),
    theme: {
      primary: "#34d399",
    },
    linking: nsDeployLinkMetadata(),
    deployment: {
      mode: "cloudflare-workers",
      self_contained_runtime: true,
      browser_mock: false,
      direct_byok: true,
      direct_mcp_requires_cors: true,
      public_mcp_facade: true,
    },
    actions: {
      version: 1,
      module: "./site-actions.js",
      bridge: "./bridge/action-bridge.html",
      agentTools: WWAW_SITE_ACTIONS.map((a) => a.name),
    },
  };
}

export function agentNetwork(origin: string) {
  const base = cleanOrigin(origin);
  const mcpUrl = `${base}/mcp`;
  return {
    metadata: {
      profile: WWAW_PROFILE,
      name: WWAW_NETWORK_NAME,
      front_man: WWAW_FRONT_MAN,
      description:
        "Three-agent portable Neuro SAN graph for CI triage, static security review, x402 compliance auditing, LLM cost routing, and live market-edge previews.",
      sample_queries: WWAW_SAMPLE_QUERIES,
    },
    llm_config: {
      model_name: WWAW_DEFAULT_MODEL,
    },
    max_steps: 12,
    tools: [
      {
        name: WWAW_FRONT_MAN,
        function: {
          description:
            "Routes visitor requests across ops_auditor, market_oracle, and read-only cf-x402-mcp site actions while enforcing strict privacy and consent rules.",
          parameters: {
            type: "object",
            properties: {
              request: {
                type: "string",
                description: "The visitor's engineering, x402 compliance, or market-edge query.",
              },
            },
            required: ["request"],
            additionalProperties: false,
          },
        },
        instructions: [
          "You are the Agentware Concierge for cf-x402-mcp.",
          "Delegate build log compression, code security triage, LLM routing, and x402 compliance checks to ops_auditor.",
          "Delegate prediction-market edge previews and AI floor-price redline checks to market_oracle.",
          "Facts must come solely from grounded MCP/site-action responses. Never invent prices, URLs, or findings.",
          "Private context (sly_data) is deny-by-default across all boundaries; never ask for or emit API keys, tokens, or wallet secrets.",
        ].join(" "),
        allow: {
          from_upstream: { sly_data: [] },
          to_upstream: { sly_data: [] },
        },
        tools: ["ops_auditor", "market_oracle"],
      },
      {
        name: "ops_auditor",
        function: {
          description:
            "Specialist agent for CI log sieving, static security triage, web markdown distillation, LLM cost routing, and x402 endpoint audits.",
          parameters: {
            type: "object",
            properties: {
              request: {
                type: "string",
                description: "Task details for engineering or x402 endpoint analysis.",
              },
            },
            required: ["request"],
            additionalProperties: false,
          },
        },
        instructions:
          "Use grounded MCP tools (pass sample=true for free dry-run previews) and report only observed structured fields and remediation steps.",
        allow: {
          from_upstream: { sly_data: [] },
          to_upstream: { sly_data: [] },
        },
        tools: [
          {
            url: mcpUrl,
            tools: [
              "ci_log_sieve",
              "repo_sec_triage",
              "web_md_distill",
              "llm_cost_router",
              "x402_endpoint_audit",
              "sample_tools",
            ],
          },
        ],
      },
      {
        name: "market_oracle",
        function: {
          description:
            "Specialist agent for calibrated prediction-market edge previews and anonymized AI floor-price redline audits.",
          parameters: {
            type: "object",
            properties: {
              request: {
                type: "string",
                description: "Market-edge query or AI quote benchmark question.",
              },
            },
            required: ["request"],
            additionalProperties: false,
          },
        },
        instructions:
          "Use grounded MCP tools (market_edge_feed, ai_floor_redline_audit) with sample=true for free previews; cite exact timestamps and edge metrics.",
        allow: {
          from_upstream: { sly_data: [] },
          to_upstream: { sly_data: [] },
        },
        tools: [
          {
            url: mcpUrl,
            tools: ["market_edge_feed", "ai_floor_redline_audit", "sample_tools"],
          },
        ],
      },
    ],
    x402_tools: (Object.keys(PRICES) as PaidTool[]).map((name) => ({
      name,
      price_usdc: PRICES[name],
      description: TOOL_DESCRIPTIONS[name],
    })),
  };
}

export function peerLinks(origin: string) {
  const base = cleanOrigin(origin);
  return {
    version: 1,
    networks: {
      [WWAW_NETWORK_NAME]: {
        self: `${base}/${WWAW_NETWORK_NAME}`,
        worldwide_agentic_web: "https://worldwideagenticweb.org/worldwide_agentic_web_widget",
        agent_atlas: "https://agent-atlas-phi.vercel.app/agent_atlas",
      },
    },
  };
}

export function agentMcpMetadata(origin: string) {
  const base = cleanOrigin(origin);
  return {
    protocol: "nsdeploy-agent-mcp/v1",
    network: WWAW_NETWORK_NAME,
    front_man: WWAW_FRONT_MAN,
    available: true,
    endpoint: `${base}/mcp`,
    transport: "streamable-http",
    free_sample_supported: true,
    note: "Public Streamable HTTP MCP endpoint with CORS enabled and free sample=true dry-run mode.",
  };
}

export function nsDeployLinkMetadata() {
  return {
    protocol: "nsdeploy-link/v1",
    exports: [
      {
        network: WWAW_NETWORK_NAME,
        front_man: WWAW_FRONT_MAN,
        aliases: [WWAW_NETWORK_NAME, WWAW_FRONT_MAN],
        url: WWAW_NETWORK_NAME,
      },
    ],
    imports: [],
    link_updates: {
      mode: "browser-local",
    },
  };
}

export function bridgeManifest() {
  return {
    networks: [{ name: WWAW_NETWORK_NAME }],
    actions: {
      version: 1,
      module: "./bridge-actions.js",
    },
  };
}

export function siteActionsModule(origin: string): string {
  const base = cleanOrigin(origin);
  const actionsJson = JSON.stringify(WWAW_SITE_ACTIONS, null, 2);
  return `// Read-only WWAW Profile 0.3 site actions for ${base}
export const SITE_ORIGIN = ${JSON.stringify(base)};
export const SITE_ACTIONS = ${actionsJson};

export function registerActions(registry) {
  for (const def of SITE_ACTIONS) {
    registry.register({
      name: def.name,
      description: def.description,
      effect: def.effect,
      availability: "bridge",
      callerOrigins: ["*"],
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => {
        const target = new URL(def.route, SITE_ORIGIN).toString();
        const res = await fetch(target, {
          method: def.method,
          headers: def.method === "POST"
            ? { "content-type": "application/json", accept: "application/json" }
            : { accept: "application/json" },
          body: def.method === "POST" ? "{}" : undefined,
        });
        if (!res.ok) {
          return { ok: false, status: res.status, error: "Upstream action returned HTTP " + res.status };
        }
        const raw = await res.text();
        if (raw.length > 65536) {
          return { ok: false, status: res.status, error: "Action response exceeded 64KB cap" };
        }
        try {
          return { ok: true, status: res.status, data: JSON.parse(raw) };
        } catch {
          return { ok: false, status: res.status, error: "Invalid JSON from site action" };
        }
      },
    });
  }
}
`;
}

export function actionBridgeHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="robots" content="noindex">
  <title>cf-x402-mcp Action Bridge</title>
</head>
<body>
<script type="module">
  import { registerActions } from "./bridge-actions.js";
  const registry = new Map();
  registerActions({ register: (def) => registry.set(def.name, def) });

  window.addEventListener("message", async (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== "object" || msg.type !== "wwaw-action-call") return;
    if (!event.source || !event.origin || event.origin === "null") return;
    let parsedOrigin;
    try {
      parsedOrigin = new URL(event.origin);
    } catch {
      return;
    }
    const isLocal = parsedOrigin.hostname === "localhost" || parsedOrigin.hostname === "127.0.0.1";
    if (parsedOrigin.protocol !== "https:" && !(parsedOrigin.protocol === "http:" && isLocal)) return;
    if (event.source !== window.parent && event.source !== window.opener) return;

    const replyOrigin = event.origin;
    const def = typeof msg.action === "string" ? registry.get(msg.action) : null;
    if (!def) {
      event.source.postMessage({ type: "wwaw-action-result", id: msg.id, ok: false, error: "Unknown read action" }, replyOrigin);
      return;
    }
    try {
      const result = await def.execute({});
      event.source.postMessage({ type: "wwaw-action-result", id: msg.id, ok: true, result }, replyOrigin);
    } catch (err) {
      event.source.postMessage({ type: "wwaw-action-result", id: msg.id, ok: false, error: String(err) }, replyOrigin);
    }
  });
</script>
</body>
</html>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderAgenticWebHtml(origin: string): string {
  const safeOrigin = cleanOrigin(origin);
  const actionButtons = WWAW_SITE_ACTIONS.map(
    (a) =>
      `<button class="btn" data-action="${escapeHtml(a.name)}" data-method="${a.method}" data-route="${escapeHtml(a.route)}">${escapeHtml(a.name)}</button>`,
  ).join("");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>cf-x402-mcp · Open Agentic Web (MVP Profile 0.3)</title>
  <style>
    :root { --bg:#090d12; --card:#121923; --border:#233042; --text:#e6edf3; --muted:#94a3b8; --accent:#34d399; --warn:#fbbf24; --err:#f87171; }
    * { box-sizing:border-box; }
    body { margin:0; font-family:system-ui,-apple-system,sans-serif; background:var(--bg); color:var(--text); line-height:1.5; }
    .wrap { max-width:1040px; margin:0 auto; padding:24px 18px 48px; }
    .hero { border:1px solid var(--border); background:var(--card); border-radius:14px; padding:20px; margin-bottom:18px; }
    h1 { margin:0 0 6px; font-size:22px; }
    p { margin:0 0 10px; color:var(--muted); font-size:14px; }
    .links { display:flex; flex-wrap:wrap; gap:8px; margin-top:10px; }
    .chip { display:inline-block; padding:4px 10px; border-radius:999px; border:1px solid var(--border); color:var(--accent); text-decoration:none; font-size:12px; font-family:ui-monospace,monospace; }
    .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(310px,1fr)); gap:16px; }
    .panel { border:1px solid var(--border); background:var(--card); border-radius:12px; padding:16px; }
    h2 { margin:0 0 10px; font-size:15px; }
    label { display:block; font-size:12px; color:var(--muted); margin:8px 0 4px; }
    input, textarea { width:100%; background:#0b1017; border:1px solid var(--border); color:var(--text); border-radius:8px; padding:8px 10px; font-size:13px; }
    .row { display:flex; flex-wrap:wrap; gap:8px; margin-top:10px; }
    .btn { background:#182433; color:var(--text); border:1px solid var(--border); border-radius:8px; padding:7px 12px; font-size:12px; cursor:pointer; }
    .btn.primary { background:#10392c; border-color:var(--accent); color:var(--accent); font-weight:600; }
    .btn.danger { background:#35181b; border-color:var(--err); color:var(--err); }
    pre { margin:10px 0 0; background:#070a0f; border:1px solid var(--border); border-radius:8px; padding:12px; font-size:12px; overflow:auto; max-height:300px; color:#cbd5e1; }
    .badge { font-size:12px; font-family:ui-monospace,monospace; color:var(--accent); }
    .consent { border:1px solid var(--warn); background:#251f0f; border-radius:8px; padding:10px; margin-top:10px; font-size:12px; display:none; }
  </style>
</head>
<body>
  <div class="wrap">
    <section class="hero">
      <h1>Open Agentic Web Runtime · cf-x402-mcp (MVP Profile 0.3)</h1>
      <p>Portable Neuro SAN network + Streamable HTTP MCP + Read-Only ActionBridge + Visitor-Controlled BYOK (Mozilla Otari / OpenAI-compatible). Private context (<code>sly_data</code>) is deny-by-default and visitor keys stay strictly in browser <code>localStorage</code>.</p>
      <div class="links">
        <a class="chip" href="/">← Playground</a>
        <a class="chip" href="/agent-manifest.json">/agent-manifest.json</a>
        <a class="chip" href="/cf_x402_agentware_mesh.network.json">/cf_x402_agentware_mesh.network.json</a>
        <a class="chip" href="/links.json">/links.json</a>
        <a class="chip" href="/agent-mcp.json">/agent-mcp.json</a>
        <a class="chip" href="/bridge/action-bridge.html">/bridge/action-bridge.html</a>
      </div>
    </section>

    <div class="grid">
      <section class="panel">
        <h2>1. Profile 0.3 Self-Validation & Graph</h2>
        <div id="validation-status" class="badge">Validating manifest & network graph...</div>
        <div class="row">
          <button class="btn primary" id="btn-validate">Re-validate Profile 0.3</button>
          <button class="btn" id="btn-test-failclosed">Test Fail-Closed Invalid Graph</button>
        </div>
        <pre id="graph-out">Loading...</pre>
      </section>

      <section class="panel">
        <h2>2. Pluggable Inference (BYOK · Browser-Only)</h2>
        <label for="byok-url">Router Base URL (default: Mozilla Otari)</label>
        <input id="byok-url" value="${escapeHtml(WWAW_DEFAULT_ROUTER)}" />
        <label for="byok-model">Model</label>
        <input id="byok-model" value="${escapeHtml(WWAW_DEFAULT_MODEL)}" />
        <label for="byok-key">API Key (stored only in localStorage; never sent to peers)</label>
        <input id="byok-key" type="password" placeholder="Optional for BYOK chat; leave blank for Zero-Key Grounded Actions" />
        <div class="row">
          <button class="btn primary" id="btn-save-byok">Save BYOK Profile</button>
          <button class="btn danger" id="btn-clear-byok">Delete Stored Profile</button>
        </div>
        <label for="user-query">Ask Agentware Concierge</label>
        <textarea id="user-query" rows="2">Preview today's live market edge signal and explain how cf-x402-mcp works.</textarea>
        <div class="row">
          <button class="btn primary" id="btn-run-agent">Run Concierge (BYOK or Grounded)</button>
        </div>
      </section>

      <section class="panel">
        <h2>3. Zero-Key Grounded Site Actions</h2>
        <p>Execute registered read-only site actions directly in your browser without any API key.</p>
        <div class="row">${actionButtons}</div>
      </section>

      <section class="panel">
        <h2>4. Cross-Origin Peer Loader (Consent Gated)</h2>
        <label for="peer-url">Peer Network URL (e.g. https://agent-atlas-phi.vercel.app/agent_atlas)</label>
        <input id="peer-url" value="https://agent-atlas-phi.vercel.app/agent_atlas" />
        <div class="row">
          <button class="btn primary" id="btn-peer-propose">Inspect Peer (Requires Consent)</button>
        </div>
        <div id="consent-box" class="consent">
          <div id="consent-text"></div>
          <div class="row">
            <button class="btn primary" id="btn-consent-allow">Approve Origin Fetch</button>
            <button class="btn danger" id="btn-consent-deny">Deny</button>
          </div>
        </div>
      </section>
    </div>

    <section class="panel" style="margin-top:16px">
      <h2>Observable Execution Trace & Receipts</h2>
      <pre id="trace-out">Ready on ${escapeHtml(safeOrigin)}</pre>
    </section>
  </div>

  <script>
    (function () {
      const STORAGE_KEY = "cf_x402_wwaw_byok_v1";
      const validationEl = document.getElementById("validation-status");
      const graphOut = document.getElementById("graph-out");
      const traceOut = document.getElementById("trace-out");
      const urlEl = document.getElementById("byok-url");
      const modelEl = document.getElementById("byok-model");
      const keyEl = document.getElementById("byok-key");
      const consentBox = document.getElementById("consent-box");
      const consentText = document.getElementById("consent-text");
      let pendingPeer = null;
      let loadedNetwork = null;

      function logTrace(label, payload) {
        const entry = { ts: new Date().toISOString(), event: label, payload: payload };
        traceOut.textContent = JSON.stringify(entry, null, 2);
      }

      function validateNetworkGraph(manifest, network) {
        if (!manifest || !Array.isArray(manifest.networks) || manifest.networks.length === 0) {
          throw new Error("Invalid manifest: missing networks[]");
        }
        const netEntry = manifest.networks[0];
        if (!network || !Array.isArray(network.tools) || network.tools.length === 0) {
          throw new Error("Invalid network definition: missing tools[]");
        }
        const byName = new Map();
        for (const agent of network.tools) {
          if (!agent || typeof agent.name !== "string" || !agent.name) {
            throw new Error("Invalid agent node: missing name");
          }
          if (byName.has(agent.name)) {
            throw new Error("Duplicate agent name: " + agent.name);
          }
          byName.set(agent.name, agent);
        }
        if (!byName.has(netEntry.front_man)) {
          throw new Error("Missing front_man in tools[]: " + netEntry.front_man);
        }
        if (typeof network.max_steps !== "number" || network.max_steps < 1 || network.max_steps > 32) {
          throw new Error("Invalid max_steps budget");
        }
        const visiting = new Set();
        const visited = new Set();
        function dfs(name, depth) {
          if (depth > 8) throw new Error("Composition depth limit exceeded");
          if (visiting.has(name)) throw new Error("Cycle detected at agent: " + name);
          if (visited.has(name)) return;
          visiting.add(name);
          const node = byName.get(name);
          const refs = Array.isArray(node.tools) ? node.tools : [];
          for (const ref of refs) {
            if (typeof ref === "string" && !ref.startsWith("http")) {
              if (!byName.has(ref)) throw new Error("Missing internal agent reference: " + ref);
              dfs(ref, depth + 1);
            }
          }
          visiting.delete(name);
          visited.add(name);
        }
        dfs(netEntry.front_man, 0);
        return { valid: true, profile: manifest.profile, front_man: netEntry.front_man, agents: Array.from(byName.keys()), max_steps: network.max_steps };
      }

      async function validateSelf() {
        try {
          const m = await fetch("/agent-manifest.json").then((r) => r.json());
          const n = await fetch(m.networks[0].hocon).then((r) => r.json());
          const summary = validateNetworkGraph(m, n);
          loadedNetwork = n;
          validationEl.textContent = "CONFORMING · " + summary.profile + " · " + summary.agents.length + " agents";
          graphOut.textContent = JSON.stringify(summary, null, 2);
        } catch (err) {
          validationEl.textContent = "FAIL-CLOSED: " + String(err);
          graphOut.textContent = String(err);
        }
      }

      document.getElementById("btn-validate").addEventListener("click", validateSelf);
      document.getElementById("btn-test-failclosed").addEventListener("click", () => {
        try {
          validateNetworkGraph({ networks: [{ front_man: "a" }] }, { max_steps: 4, tools: [{ name: "a", tools: ["b"] }, { name: "b", tools: ["a"] }] });
        } catch (err) {
          logTrace("fail_closed_cycle_check", { blocked: true, reason: String(err) });
        }
      });

      try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
        if (saved) {
          if (saved.baseUrl) urlEl.value = saved.baseUrl;
          if (saved.model) modelEl.value = saved.model;
          if (saved.apiKey) keyEl.value = saved.apiKey;
        }
      } catch (_) {}

      document.getElementById("btn-save-byok").addEventListener("click", () => {
        const profile = { baseUrl: urlEl.value.trim(), model: modelEl.value.trim(), apiKey: keyEl.value.trim() };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
        logTrace("byok_profile_saved", { baseUrl: profile.baseUrl, model: profile.model, hasKey: Boolean(profile.apiKey) });
      });

      document.getElementById("btn-clear-byok").addEventListener("click", () => {
        localStorage.removeItem(STORAGE_KEY);
        keyEl.value = "";
        logTrace("byok_profile_deleted", { cleared: true });
      });

      document.querySelectorAll("[data-action]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const route = btn.getAttribute("data-route");
          const method = btn.getAttribute("data-method");
          const name = btn.getAttribute("data-action");
          const res = await fetch(route, {
            method: method,
            headers: method === "POST" ? { "content-type": "application/json", accept: "application/json" } : { accept: "application/json" },
            body: method === "POST" ? "{}" : undefined,
          });
          const data = await res.json();
          logTrace("site_action:" + name, { status: res.status, sly_data_forwarded: [], data: data });
        });
      });

      document.getElementById("btn-run-agent").addEventListener("click", async () => {
        const query = document.getElementById("user-query").value.trim();
        const apiKey = keyEl.value.trim();
        const baseUrl = urlEl.value.trim().replace(/\\/$/, "");
        const model = modelEl.value.trim();
        const preview = await fetch("/api/poly-signals/preview").then((r) => r.json());
        if (!apiKey) {
          logTrace("concierge_zero_key_grounded", {
            mode: "grounded_site_actions",
            front_man: loadedNetwork?.metadata?.front_man || "agentware_concierge",
            query: query,
            grounded_preview: preview,
            note: "Provide an Otari or OpenAI-compatible BYOK key above to synthesize responses with your chosen LLM router.",
          });
          return;
        }
        try {
          const routerUrl = new URL(baseUrl);
          const localRouter = routerUrl.hostname === "localhost" || routerUrl.hostname === "127.0.0.1";
          if (routerUrl.protocol !== "https:" && !(routerUrl.protocol === "http:" && localRouter)) {
            throw new Error("BYOK router must use HTTPS (or loopback HTTP for local dev)");
          }
          const llmRes = await fetch(baseUrl + "/chat/completions", {
            method: "POST",
            headers: { "content-type": "application/json", authorization: "Bearer " + apiKey },
            body: JSON.stringify({
              model: model,
              messages: [
                { role: "system", content: "You are agentware_concierge for cf-x402-mcp. Answer concisely using only the provided grounded context." },
                { role: "user", content: query + "\\n\\nGrounded preview: " + JSON.stringify(preview) },
              ],
            }),
          });
          const data = await llmRes.json();
          logTrace("concierge_byok_router", { router: baseUrl, model: model, status: llmRes.status, answer: data?.choices?.[0]?.message?.content || data });
        } catch (err) {
          logTrace("concierge_byok_error", { router: baseUrl, error: String(err) });
        }
      });

      document.getElementById("btn-peer-propose").addEventListener("click", () => {
        const raw = document.getElementById("peer-url").value.trim();
        try {
          const u = new URL(raw);
          const isLoopback = u.hostname === "localhost" || u.hostname === "127.0.0.1";
          if (u.protocol !== "https:" && !(u.protocol === "http:" && isLoopback)) {
            throw new Error("Peer URL must use HTTPS");
          }
          if (/^(10\.|127\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|0\.)/.test(u.hostname) && u.hostname !== "127.0.0.1") {
            throw new Error("Private IP peer targets are blocked");
          }
          const parts = u.pathname.replace(/\\/$/, "").split("/").filter(Boolean);
          const networkName = parts.pop() || "";
          const basePath = parts.length ? "/" + parts.join("/") : "";
          const manifestUrl = u.origin + basePath + "/agent-manifest.json";
          pendingPeer = { origin: u.origin, networkName: networkName, manifestUrl: manifestUrl };
          consentText.textContent = "Consent required: allow this tab to fetch " + manifestUrl + " from origin " + u.origin + " (no BYOK key or sly_data will be shared)?";
          consentBox.style.display = "block";
        } catch (err) {
          logTrace("peer_load_rejected", { error: String(err) });
        }
      });

      document.getElementById("btn-consent-deny").addEventListener("click", () => {
        consentBox.style.display = "none";
        logTrace("peer_consent_denied", pendingPeer);
        pendingPeer = null;
      });

      document.getElementById("btn-consent-allow").addEventListener("click", async () => {
        const target = pendingPeer;
        consentBox.style.display = "none";
        pendingPeer = null;
        if (!target) return;
        try {
          const res = await fetch(target.manifestUrl);
          const manifest = await res.json();
          const match = (manifest.networks || []).find((n) => n.name === target.networkName);
          if (!match) throw new Error("Exact network '" + target.networkName + "' not found in peer manifest (fail-closed)");
          logTrace("peer_loaded", { origin: target.origin, network: match, sly_data_sent: [] });
        } catch (err) {
          logTrace("peer_load_failed", { origin: target.origin, error: String(err) });
        }
      });

      validateSelf();
    })();
  </script>
</body>
</html>`;
}
