export interface CiLogResult {
  total_lines: number;
  kept_lines: number;
  compression_ratio: number;
  root_cause: string | null;
  errors: { line: number; text: string; count: number }[];
  failing_steps: string[];
  failing_tests: string[];
  stack_traces: { first_line: number; frames: string[]; count: number }[];
  remediation: string[];
}

const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;
const TS_PREFIX = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z\s?/;
const ERROR_RE = /(\berror\b|##\[error\]|\bfatal\b|\bFAILED\b|\bexception\b|npm ERR!|Traceback|panic:|✖|✕|exit code [1-9]|command not found|ENOENT|EACCES|ERESOLVE|Cannot find module|OOMKilled|out of memory|timed? ?out)/i;
const FRAME_RE = /^\s+(at\s+\S|File ".*", line \d+|\d+:\s+0x|from\s+\S+:\d+)/;
const STEP_RE = /##\[error\]Process completed with exit code (\d+)|^Error: Process completed with exit code (\d+)/;
const GROUP_RE = /##\[group\](.*)/;
const TEST_FAIL_RE = /^\s*(?:FAIL|✕|✖|×|--- FAIL:|FAILED)\s+(.+?)\s*$/;

const HINTS: [RegExp, string][] = [
  [/Cannot find module|ERESOLVE|npm ERR! code E404/i, "Dependency problem: run a clean install (`npm ci`), check lockfile and registry access, resolve peer-dependency conflicts."],
  [/ENOENT|no such file/i, "A file/path is missing: verify the checkout, working-directory and build output paths."],
  [/EACCES|permission denied/i, "Permission denied: check file modes, runner user and token permissions (`permissions:` block)."],
  [/out of memory|OOMKilled|heap/i, "Out of memory: raise memory limit (e.g. NODE_OPTIONS=--max-old-space-size) or split the job."],
  [/timed? ?out/i, "Timeout: add retries/caching, or raise `timeout-minutes` after checking for hangs."],
  [/command not found/i, "Missing binary: install the tool in an earlier step or fix PATH."],
  [/TS\d{4}|type error/i, "Type-check failure: fix the reported TypeScript errors locally with `tsc --noEmit`."],
  [/AssertionError|expected .* (to|received)|FAIL /i, "Test assertion failure: reproduce the failing test locally and inspect expected vs actual."],
  [/exit code 1\b/i, "Step exited non-zero: inspect the first error above it; later errors are usually cascades."],
];

export function sieveCiLog(raw: string, maxErrors = 10): CiLogResult {
  const lines = raw.replace(/\r\n/g, "\n").split("\n").map((l) => l.replace(ANSI, "").replace(TS_PREFIX, ""));
  const total = lines.length;
  const errMap = new Map<string, { line: number; text: string; count: number }>();
  const failingSteps: string[] = [];
  const failingTests: string[] = [];
  const traces = new Map<string, { first_line: number; frames: string[]; count: number }>();
  let currentGroup = "";
  let kept = 0;

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const g = GROUP_RE.exec(l);
    if (g) currentGroup = g[1].trim();
    const step = STEP_RE.exec(l);
    if (step && currentGroup && !failingSteps.includes(currentGroup)) failingSteps.push(currentGroup);
    const t = TEST_FAIL_RE.exec(l);
    if (t && !failingTests.includes(t[1])) failingTests.push(t[1]);

    if (FRAME_RE.test(l)) {
      const frames: string[] = [];
      let j = i;
      while (j < lines.length && FRAME_RE.test(lines[j])) frames.push(lines[j].trim()), j++;
      const key = frames.join("|");
      const ex = traces.get(key);
      if (ex) ex.count++;
      else traces.set(key, { first_line: i + 1, frames: frames.slice(0, 8), count: 1 });
      i = j - 1;
      continue;
    }
    if (ERROR_RE.test(l) && l.trim()) {
      const text = l.replace(/^##\[error\]/, "").trim().slice(0, 300);
      const key = text.replace(/\d+/g, "#");
      const e = errMap.get(key);
      if (e) e.count++;
      else errMap.set(key, { line: i + 1, text, count: 1 });
    }
  }
  const errors = [...errMap.values()].slice(0, maxErrors);
  const stack_traces = [...traces.values()].slice(0, 5);
  kept = errors.length + stack_traces.reduce((a, s) => a + s.frames.length, 0);
  // Root cause: first non-cascade error (skip generic "Process completed" lines).
  const root = errors.find((e) => !/Process completed with exit code/i.test(e.text)) ?? errors[0] ?? null;
  const remediation = [...new Set(HINTS.filter(([re]) => errors.some((e) => re.test(e.text)) || failingTests.length > 0 && re.test("FAIL ")).map(([, h]) => h))];
  if (!errors.length && !failingTests.length) remediation.push("No error signatures found; the log may be truncated — supply the full failing step output.");
  return {
    total_lines: total,
    kept_lines: kept,
    compression_ratio: total ? Number((1 - Math.min(kept, total) / total).toFixed(3)) : 0,
    root_cause: root ? root.text : null,
    errors,
    failing_steps: failingSteps,
    failing_tests: failingTests,
    stack_traces,
    remediation,
  };
}
