import { describe, it, expect } from "vitest";
import { handle, type Env } from "../src/index";
import { queryEdge, type SignalsFile } from "../src/core/marketEdge";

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
