# cf-x402-mcp — Paid MCP tools on Cloudflare Workers (x402, Base USDC)

[![CI](https://github.com/xgbtxy/cf-x402-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/xgbtxy/cf-x402-mcp/actions/workflows/ci.yml)
[![x402scan](https://img.shields.io/badge/x402scan-listed-brightgreen)](https://www.x402scan.com/server/9b24c611-587b-49f1-940c-c8c93b4b8bec)
[![xgbtxy/cf-x402-mcp MCP server](https://glama.ai/mcp/servers/xgbtxy/cf-x402-mcp/badges/score.svg)](https://glama.ai/mcp/servers/xgbtxy/cf-x402-mcp)
[![Version](https://img.shields.io/badge/version-0.4.2-informational)](./package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

Stateless Streamable-HTTP MCP server (`POST /mcp`) and REST API (`POST /api/*`) with 7 paid developer tools and an interactive browser Playground (`GET /` via `Accept: text/html`). Paid tool calls without payment get an HTTP `402` with a `PAYMENT-REQUIRED` header (x402 v2, scheme `exact`, USDC on Base `eip155:8453`). Payments are verified and settled through a configurable x402 facilitator.

- **Interactive Playground (Browser)**: `https://cf-x402-mcp.yan8925298.workers.dev/` (returns JSON for API clients / `GET /health`)
- **Live MCP Endpoint**: `https://cf-x402-mcp.yan8925298.workers.dev/mcp`
- **Discovery Manifest**: `https://cf-x402-mcp.yan8925298.workers.dev/.well-known/x402`
- **OpenAPI 3.1 Spec**: `https://cf-x402-mcp.yan8925298.workers.dev/openapi.json`
- **Agent Docs (`/llms.txt`)**: `https://cf-x402-mcp.yan8925298.workers.dev/llms.txt`
- **x402scan Directory**: `https://www.x402scan.com/server/9b24c611-587b-49f1-940c-c8c93b4b8bec`
- **Official MCP Registry**: `io.github.xgbtxy/cf-x402-mcp` (`https://registry.modelcontextprotocol.io/v0.1/servers?search=cf-x402-mcp`)
- **Free 1-Signal Preview**: `GET https://cf-x402-mcp.yan8925298.workers.dev/api/poly-signals/preview`
- **Open Agentic Web (MVP Profile 0.3)**: `https://cf-x402-mcp.yan8925298.workers.dev/agentic-web` (`/agent-manifest.json`, `/cf_x402_agentware_mesh.network.json`, `/links.json`, `/bridge/action-bridge.html`)

## Quick Try (`curl` & MCP Client)
```bash
# Free sample calls ($0)
curl -X POST "https://cf-x402-mcp.yan8925298.workers.dev/api/ci-log-sieve?sample=true"
curl -X POST "https://cf-x402-mcp.yan8925298.workers.dev/api/x402-endpoint-audit?sample=true"
curl -X POST "https://cf-x402-mcp.yan8925298.workers.dev/api/ai-floor-redline-audit?sample=true"

# Free 1-signal preview from quant edge feed ($0)
curl "https://cf-x402-mcp.yan8925298.workers.dev/api/poly-signals/preview"
```
MCP client config (`mcpServers`):
```json
{ "cf-x402-mcp": { "type": "http", "url": "https://cf-x402-mcp.yan8925298.workers.dev/mcp" } }
```

> Note: `agents@0.35` ships only the x402 *client* (`agents/x402`); there is no server-side `withX402`/`paidTool`, so this project implements a small paywall in `src/x402.ts` (no extra deps) in front of the `@modelcontextprotocol/sdk` `WebStandardStreamableHTTPServerTransport`.

## Tools & pricing (v0.4.2 — 7 paid tools + 1 free discovery tool)

| Tool | REST Route | Price (USDC) | Purpose |
|---|---|---|---|
| `ci_log_sieve` | `POST /api/ci-log-sieve` | 0.01 | Compress CI/build logs → root cause, failing steps/tests, deduped stack traces, fixes |
| `repo_sec_triage` | `POST /api/repo-sec-triage` | 0.02 | Static triage of pasted code/diff/manifest → severity-ranked findings (secrets redacted) |
| `market_edge_feed` | `POST /api/market-edge-feed` (`/api/poly-signals`) | 0.01 | Edge signals in `signals_public.json` schema (`SIGNALS_JSON` / `SIGNALS_URL`, demo fallback) |
| `web_md_distill` | `POST /api/web-md-distill` | 0.01 | Convert public HTTPS URL or raw HTML into clean LLM-ready Markdown, headings, and links (SSRF-guarded) |
| `llm_cost_router` | `POST /api/llm-cost-router` | 0.01 | Rank 12 official LLM APIs, compute 80/20 hybrid routing savings, and match 5 free-credit/off-peak programs |
| `x402_endpoint_audit` | `POST /api/x402-endpoint-audit` | 0.02 | SSRF-guarded compliance audit of any public HTTPS x402 server (`/.well-known/x402`, `/openapi.json`, `/llms.txt`, HTTP `402` + `PAYMENT-REQUIRED` + CORS) → `0–100` score, grade `A–F`, issues & fixes |
| `ai_floor_redline_audit` | `POST /api/ai-floor-redline-audit` | 0.01 | Anonymized AI floor-price redline audit across 6 SKU categories: risk verdict, vs-official/median gap, 6-point compliance checklist (0 account trading) |
| `sample_tools` | MCP only | free | Lists tools/prices and free preview calls |

**Free at $0:** pass `"sample": true` to any paid tool (built-in offline input, no payment), append `?sample=true` on any `POST /api/*` route, or set `FREE_DRY_RUN=true` to disable the paywall entirely (testing).

## Interactive Playground (`GET /`)

Opening `GET /` in a browser (`Accept: text/html`) serves a zero-CDN dark-theme **Interactive x402 MCP & REST Playground** with 1-click `?sample=true` test buttons for all 7 tools, live HTTP `402` challenge inspection, live edge signal preview, and 1-click copy snippets for Claude Desktop, Cursor, and `curl`. API clients requesting `GET /` without `text/html` (or preferring `application/json`) and all `GET /health` calls continue to receive the exact compact JSON status object.

## Setup

```
npm install
npm test            # vitest
npx tsc --noEmit
npx wrangler dev    # local
npx wrangler deploy
```

Config (`wrangler.jsonc` vars / `.env.example` / `.dev.vars.example`): `PAY_TO` (public 0x address — ships with a placeholder; never put private keys anywhere), `NETWORK`, `FACILITATOR_URL` (default `https://x402.org/facilitator`; use a Base-mainnet-capable facilitator for production), `FREE_DRY_RUN`, `SIGNALS_URL` (https only) or `SIGNALS_JSON`, and optional `BASE_BUILDER_CODE` (ERC-8021 / x402 `builder-code`, matches `^[a-z0-9_]{1,32}$`).

### Base Builder Code (ERC-8021 / x402 `builder-code`)

Supports optional on-chain attribution per [ERC-8021](https://eip.tools/eip/8021) and the official x402 v2 [`builder-code` extension](https://github.com/x402-foundation/x402/blob/main/specs/extensions/builder_code.md). When `BASE_BUILDER_CODE` is set (`npx wrangler secret put BASE_BUILDER_CODE`), HTTP `402` challenges (`PAYMENT-REQUIRED`) and `/.well-known/x402` advertise `extensions["builder-code"]`, `verifyPayment` enforces resource-server `extension_echo_mismatch` checks, and `/health` exposes deterministic ERC-8021 Schema 0 & Schema 2 (CBOR) `dataSuffix` hex values. When unset, responses remain 100% backward compatible.

## Layout

`src/core/*` pure logic · `src/erc8021.ts` ERC-8021 Schema 0/2 & x402 `builder-code` · `src/x402.ts` paywall · `src/tools.ts` MCP tools · `src/playground.ts` HTML playground & negotiation · `src/index.ts` Worker handler · `test/*` Vitest.

## `/api/poly-signals` (P7 edge signals)

`POST /api/poly-signals` — same x402 paywall ($0.01), `?sample=true` free, listed in `/openapi.json`. Optional body filters: `min_edge`, `limit`, `side` (YES/NO, case-insensitive), `city` (market-name substring, case-insensitive), `date` (exact). Same args on MCP tool `market_edge_feed`.

```bash
curl -X POST "https://cf-x402-mcp.yan8925298.workers.dev/api/poly-signals?sample=true" -H "content-type: application/json" -d '{"side":"YES","city":"demo"}'
```
Sync local signals to the Worker secret: `pwsh scripts/sync-signals.ps1 [-Force] [-DryRun]`. Registry publish: push a `v*` tag (`publish-mcp.yml`, GitHub OIDC).
