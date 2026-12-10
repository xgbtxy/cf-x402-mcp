import { describe, it, expect } from "vitest";
import { handle, type Env } from "../src/index";
import { WWAW_FRONT_MAN, WWAW_NETWORK_NAME, WWAW_PROFILE, WWAW_SITE_ACTIONS } from "../src/wwaw";

const ENV: Env = { PAY_TO: "0x" + "2".repeat(40) };

describe("Worldwide Agentic Web (MVP Profile 0.3)", () => {
  it("serves agent-manifest.json and .well-known alias with CORS", async () => {
    for (const path of ["/agent-manifest.json", "/.well-known/agent-manifest.json"]) {
      const res = await handle(new Request(`https://w.test${path}`), ENV);
      expect(res.status, path).toBe(200);
      expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
      const body: any = await res.json();
      expect(body.profile).toBe(WWAW_PROFILE);
      expect(body.networks[0]).toMatchObject({
        name: WWAW_NETWORK_NAME,
        front_man: WWAW_FRONT_MAN,
        hocon: `./${WWAW_NETWORK_NAME}.network.json`,
      });
      expect(body.agent_mcp).toMatchObject({
        available: true,
        endpoint: "https://w.test/mcp",
        transport: "streamable-http",
      });
      expect(body.actions.agentTools).toEqual(WWAW_SITE_ACTIONS.map((a) => a.name));
    }
  });

  it("serves portable Neuro SAN network JSON with deny-by-default sly_data and grounded MCP tools", async () => {
    const res = await handle(new Request(`https://w.test/${WWAW_NETWORK_NAME}.network.json`), ENV);
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    const net: any = await res.json();
    expect(net.metadata.front_man).toBe(WWAW_FRONT_MAN);
    expect(net.max_steps).toBeGreaterThan(0);
    const names = net.tools.map((t: any) => t.name);
    expect(names).toEqual(["agentware_concierge", "ops_auditor", "market_oracle"]);
    for (const agent of net.tools) {
      expect(agent.allow).toEqual({
        from_upstream: { sly_data: [] },
        to_upstream: { sly_data: [] },
      });
    }
    expect(net.tools[1].tools[0]).toMatchObject({ url: "https://w.test/mcp" });
  });

  it("serves links.json, nsdeploy discovery metadata, ActionBridge, and /agentic-web runtime", async () => {
    const linksRes = await handle(new Request("https://w.test/links.json"), ENV);
    expect(linksRes.status).toBe(200);
    const links: any = await linksRes.json();
    expect(links.version).toBe(1);
    expect(links.networks[WWAW_NETWORK_NAME].self).toBe(`https://w.test/${WWAW_NETWORK_NAME}`);

    const mcpMetaRes = await handle(new Request("https://w.test/agent-mcp.json"), ENV);
    expect(mcpMetaRes.status).toBe(200);
    expect((await mcpMetaRes.json()) as any).toMatchObject({
      protocol: "nsdeploy-agent-mcp/v1",
      available: true,
      endpoint: "https://w.test/mcp",
    });

    const nsRes = await handle(new Request("https://w.test/.well-known/nsdeploy.json"), ENV);
    expect(nsRes.status).toBe(200);
    expect(((await nsRes.json()) as any).exports[0].network).toBe(WWAW_NETWORK_NAME);

    const bridgeManifestRes = await handle(new Request("https://w.test/bridge/agent-manifest.json"), ENV);
    expect(bridgeManifestRes.status).toBe(200);
    expect(((await bridgeManifestRes.json()) as any).actions.module).toBe("./bridge-actions.js");

    const jsRes = await handle(new Request("https://w.test/site-actions.js"), ENV);
    expect(jsRes.status).toBe(200);
    expect(jsRes.headers.get("content-type")).toContain("application/javascript");
    const jsBody = await jsRes.text();
    expect(jsBody).toContain("registerActions");
    expect(jsBody).toContain("preview_market_edge");

    const bridgeHtmlRes = await handle(new Request("https://w.test/bridge/action-bridge.html"), ENV);
    expect(bridgeHtmlRes.status).toBe(200);
    expect(await bridgeHtmlRes.text()).toContain("./bridge-actions.js");

    const runtimeRes = await handle(new Request("https://w.test/agentic-web"), ENV);
    expect(runtimeRes.status).toBe(200);
    const html = await runtimeRes.text();
    expect(html).toContain("Open Agentic Web Runtime");
    expect(html).toContain("validateNetworkGraph");
    expect(html).toContain("https://api.otari.ai/api/v1");
  });

  it("advertises Profile 0.3 endpoints in /.well-known/x402 and /llms.txt", async () => {
    const manifestRes = await handle(new Request("https://w.test/.well-known/x402"), ENV);
    const manifest: any = await manifestRes.json();
    expect(manifest.agenticWeb).toMatchObject({
      profile: WWAW_PROFILE,
      agentManifest: "https://w.test/agent-manifest.json",
      agentNetwork: `https://w.test/${WWAW_NETWORK_NAME}.network.json`,
      runtime: "https://w.test/agentic-web",
    });

    const llmsRes = await handle(new Request("https://w.test/llms.txt"), ENV);
    const llmsText = await llmsRes.text();
    expect(llmsText).toContain("/agentic-web");
    expect(llmsText).toContain("/agent-manifest.json");
  });
});
