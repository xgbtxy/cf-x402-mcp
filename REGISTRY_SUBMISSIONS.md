# Registry Submissions / 注册提交清单

Live endpoint: `https://cf-x402-mcp.yan8925298.workers.dev/mcp` (discovery: `/.well-known/x402`), repo: `https://github.com/xgbtxy/cf-x402-mcp`.

## English
Pre-flight
- [ ] Deployed; `GET /.well-known/x402` returns manifest; `GET /health` OK.
- [ ] `tools/call` with `{ "sample": true }` works free; unpaid real call returns HTTP 402 + `PAYMENT-REQUIRED`.
- [ ] `FREE_DRY_RUN` unset in production; `PAY_TO` is your public Base address.
- [ ] Repo public on GitHub with MIT `LICENSE`; CI green.

Submit
- [ ] **x402 Bazaar / x402 Scan**: list the base URL (`https://<worker>/`); discovery is via `/.well-known/x402`. Make one paid call through the facilitator so it is indexed; use the scan site's "add server/resource" form if available.
- [ ] **Official MCP Registry**: edit `server.json` (name `io.github.<user>/cf-x402-mcp`), install `mcp-publisher`, `mcp-publisher login github`, `mcp-publisher publish`.
- [ ] **Smithery**: smithery.ai -> Add server -> connect GitHub repo / enter remote URL `https://<worker>/mcp`.
- [ ] **Glama**: glama.ai/mcp/servers -> Add Server -> repo URL; claim the listing for the repo.

## 中文
提交前
- [ ] 已部署；`/.well-known/x402` 返回清单，`/health` 正常。
- [ ] `sample: true` 免费可调；真实调用未付费返回 402 + `PAYMENT-REQUIRED`。
- [ ] 生产环境不设 `FREE_DRY_RUN`；`PAY_TO` 为公开 Base 收款地址（勿放私钥）。
- [ ] GitHub 公开仓、含 MIT `LICENSE`、CI 通过；公开前过隐私扫描。

提交
- [ ] **x402 Bazaar / Scan**：提交基础 URL，发现入口 `/.well-known/x402`；经 facilitator 完成一次真实付费调用以便收录。
- [ ] **官方 MCP Registry**：修改 `server.json`，安装 `mcp-publisher`，依次 `login github`、`publish`。
- [ ] **Smithery**：Add server，关联 GitHub 仓库或填远程 URL `https://<worker>/mcp`。
- [ ] **Glama**：Add Server 填仓库地址，并认领条目。
