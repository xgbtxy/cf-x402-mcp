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

describe("successful test output", () => {
  const dotnet = "Passed!  - Failed:     0, Passed:     8, Skipped:     1, Total:     9, Duration: 4 ms - Math.Tests.dll";
  const rust = "test result: ok. 8 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s";
  const node = "✔ rejects a failed conversion with an error (1.123ms)";

  it("does not promote passing tests and zero-failure summaries to errors", () => {
    const result = sieveCiLog([dotnet, rust, node, "ℹ fail 0"].join("\n"));
    expect(result.errors).toEqual([]);
    expect(result.failing_tests).toEqual([]);
    expect(result.root_cause).toBeNull();
  });

  it("keeps the first actual failure even with a one-error budget", () => {
    const failed = "Failed!  - Failed: 2, Passed: 7, Skipped: 0, Total: 9, Duration: 7 ms - More.Tests.dll";
    const result = sieveCiLog([dotnet, rust, node, failed].join("\n"), 1);
    expect(result.errors).toEqual([{ line: 4, text: failed, count: 1 }]);
    expect(result.root_cause).toBe(failed);
  });

  it("does not count the Node failure section heading as another failed test", () => {
    const failure = "✖ rounds an amount (0.42ms)";
    const result = sieveCiLog([failure, "ℹ fail 1", "✖ failing tests:", failure].join("\n"));
    expect(result.failing_tests).toEqual(["rounds an amount (0.42ms)"]);
    expect(result.errors).toEqual([{ line: 1, text: failure, count: 2 }]);
  });

  it("retains failing results and unrelated messages mentioning zero failures", () => {
    const lines = [
      "test result: FAILED. 2 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.03s",
      "✖ failed conversion (3.12ms)",
      "Error: expected 0 failed checks",
      "##[error]Passed! - Failed: 0, Passed: 4, Skipped: 0, Total: 4",
    ];
    expect(sieveCiLog(lines.join("\n")).errors.map((error) => error.line)).toEqual([1, 2, 3, 4]);
  });
});
