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

// gh run view --log and --log-failed prepend job and step columns.
const GH_COLUMNS = /^([^\t]+)\t([^\t]+)\t/;

function parseLogLine(raw: string) {
  const clean = raw.replace(ANSI, "");
  const columns = !TS_PREFIX.test(clean) && GH_COLUMNS.exec(clean);
  if (columns) {
    const payload = clean.slice(columns[0].length);
    if (TS_PREFIX.test(payload)) {
      const step = columns[2].trim();
      return { text: payload.replace(TS_PREFIX, ""), scope: columns[0], step: step === "UNKNOWN STEP" ? "" : step };
    }
  }
  return { text: clean.replace(TS_PREFIX, ""), scope: "", step: "" };
}

// Reporter labels and successful test titles can themselves contain error keywords.
function isTestReporterNoise(line: string): boolean {
  const text = line.trim();
  return text === "✖ failing tests:"
    || /^✔ .+ \(\d+(?:\.\d+)?ms\)\s*$/.test(text)
    || /^test result: ok\. \d+ passed; 0 failed; \d+ ignored; \d+ measured; \d+ filtered out;(?: finished in [\d.]+s)?\s*$/.test(text)
    || /^(?:Passed|Skipped)!\s*-\s*Failed:\s*0,\s*Passed:\s*\d+,\s*Skipped:\s*\d+,\s*Total:\s*\d+(?:,\s*Duration:.*)?\s*$/.test(text);
}

export function sieveCiLog(raw: string, maxErrors = 10): CiLogResult {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const total = lines.length;
  const errMap = new Map<string, { line: number; text: string; count: number }>();
  const failingSteps: string[] = [];
  const failingTests: string[] = [];
  const traces = new Map<string, { first_line: number; frames: string[]; count: number }>();
  let currentGroup = "";
  let currentScope = "";
  let kept = 0;

  for (let i = 0; i < lines.length; i++) {
    const { text: l, scope, step } = parseLogLine(lines[i]);
    if (scope !== currentScope) {
      currentGroup = "";
      currentScope = scope;
    }
    if (isTestReporterNoise(l)) continue;
    const g = GROUP_RE.exec(l);
    if (g) currentGroup = g[1].trim();
    const label = step || currentGroup;
    if ((STEP_RE.test(l) || (scope && l.startsWith("##[error]"))) && label && !failingSteps.includes(label)) {
      failingSteps.push(label);
    }
    const t = TEST_FAIL_RE.exec(l);
    if (t && !failingTests.includes(t[1])) failingTests.push(t[1]);

    if (FRAME_RE.test(l)) {
      const frames = [l.trim()];
      let j = i + 1;
      while (j < lines.length) {
        const next = parseLogLine(lines[j]);
        if (next.scope !== scope || !FRAME_RE.test(next.text)) break;
        frames.push(next.text.trim());
        j++;
      }
      const key = frames.join("|");
      const ex = traces.get(key);
      if (ex) ex.count++;
      else traces.set(key, { first_line: i + 1, frames: frames.slice(0, 8), count: 1 });
      i = j - 1;
      continue;
    }
    if (ERROR_RE.test(l)) {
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
