import { describe, expect, it } from "vitest";
import { sieveCiLog } from "../src/core/ciLogSieve";

describe("GitHub CLI workflow logs", () => {
  const timestamp = "2026-03-04T12:34:56.1234567Z ";
  const exit = "##[error]Process completed with exit code 1.";
  const row = (job: string, step: string, text: string) => `${job}\t${step}\t${timestamp}${text}`;

  it("extracts the same failures and indented frames as a raw runner log", () => {
    const lines = [
      "##[group]Run verify",
      "\u001b[31mFAIL\u001b[0m math.test.ts",
      "Error: unexpected sum",
      "    at sum (math.ts:3:8)",
      "\tat check (math.test.ts:5:2)",
      exit,
    ];
    const cli = lines.map((line) => row("Build (linux)", "Run verify", line)).join("\r\n");
    const raw = lines.map((line) => timestamp + line).join("\n");
    expect(sieveCiLog(cli)).toEqual(sieveCiLog(raw));
  });

  it("uses the named step even without a group and ignores error words in labels", () => {
    const result = sieveCiLog([
      row("Error handling", "Test failed imports", "ok"),
      row("Build", "Check types", "##[group]Run compiler"),
      row("Build", "Check types", "##[error]Type mismatch"),
      row("Build", "Check types", exit),
      row("Build", "Publish results", "##[error]Report missing"),
    ].join("\n"));
    expect(result.root_cause).toBe("Type mismatch");
    expect(result.errors[0].line).toBe(3);
    expect(result.failing_steps).toEqual(["Check types", "Publish results"]);
  });

  it("keeps fallback groups and frame runs scoped to their job and step", () => {
    const result = sieveCiLog([
      row("First", "UNKNOWN STEP", "##[group]Run checks"),
      row("First", "UNKNOWN STEP", exit),
      row("First", "UNKNOWN STEP", "##[group]Run cleanup"),
      row("First", "UNKNOWN STEP", "    at run (check.ts:1:2)"),
      row("Second", "UNKNOWN STEP", "    at run (check.ts:1:2)"),
      row("Second", "UNKNOWN STEP", exit),
      row("Third", "Analyze", "    at top (main.ts:5:4)"),
      row("Third", "Summarize", "    at end (last.ts:6:3)"),
    ].join("\n"));
    expect(result.failing_steps).toEqual(["Run checks"]);
    expect(result.stack_traces).toHaveLength(3);
    expect(result.stack_traces[0]).toEqual({ first_line: 4, frames: ["at run (check.ts:1:2)"], count: 2 });
  });

  it("does not strip tabular payloads from raw logs", () => {
    const payload = "Error: mismatch\tdate\t" + timestamp + "later";
    expect(sieveCiLog(timestamp + payload).root_cause).toBe(payload);
    const text = "Error: invalid value\tfield\t42";
    expect(sieveCiLog(text).root_cause).toBe(text);
  });
});
