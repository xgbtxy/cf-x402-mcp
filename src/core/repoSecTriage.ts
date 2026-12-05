export type Severity = "critical" | "high" | "medium" | "low";

export interface Finding {
  rule: string;
  severity: Severity;
  line: number;
  snippet: string;
  fix: string;
}

export interface TriageResult {
  total_findings: number;
  by_severity: Record<Severity, number>;
  findings: Finding[];
  verdict: "block" | "review" | "pass";
}

interface Rule { id: string; sev: Severity; re: RegExp; fix: string; }

const RULES: Rule[] = [
  { id: "private-key-block", sev: "critical", re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/, fix: "Remove the key, rotate it, load from a secret manager." },
  { id: "aws-access-key", sev: "critical", re: /\bAKIA[0-9A-Z]{16}\b/, fix: "Revoke the AWS key and use IAM roles / env secrets." },
  { id: "github-token", sev: "critical", re: /\b(?:ghp|gho|ghs|ghu|github_pat)_[A-Za-z0-9_]{20,}\b/, fix: "Revoke the token and use encrypted CI secrets." },
  { id: "generic-secret-assignment", sev: "high", re: /\b(?:api[_-]?key|secret|passwd|password|token)\b\s*[:=]\s*["'][A-Za-z0-9_\-/+=]{12,}["']/i, fix: "Move the literal to an environment variable or secret store." },
  { id: "eval-usage", sev: "high", re: /\beval\s*\(|new Function\s*\(/, fix: "Avoid dynamic code execution; use a parser or lookup table." },
  { id: "shell-exec", sev: "high", re: /\b(?:child_process|execSync|exec|spawn)\s*\(.*(?:\$\{|\+\s*\w|`)|os\.system\(|subprocess\.\w+\(.*shell\s*=\s*True/, fix: "Use argument arrays without a shell and validate inputs." },
  { id: "sql-injection", sev: "high", re: /\b(?:SELECT|INSERT|UPDATE|DELETE)\b[^;\n]*(?:\$\{|["']\s*\+\s*\w|%s|\.format\()/i, fix: "Use parameterized queries / prepared statements." },
  { id: "xss-sink", sev: "medium", re: /\.innerHTML\s*=|dangerouslySetInnerHTML|document\.write\(|v-html=/, fix: "Use textContent or sanitize with a vetted library (e.g. DOMPurify)." },
  { id: "ssrf-sink", sev: "medium", re: /\b(?:fetch|axios\.get|axios|requests\.get|http\.get)\s*\(\s*(?:req\.|request\.|params\.|input|url\b|userUrl)/i, fix: "Allowlist hosts and block private/link-local ranges before fetching." },
  { id: "insecure-tls", sev: "medium", re: /rejectUnauthorized\s*:\s*false|verify\s*=\s*False|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*["']?0/, fix: "Keep TLS verification enabled." },
  { id: "permissive-permissions", sev: "medium", re: /chmod\s+(?:-R\s+)?777|permissions:\s*write-all|"Action"\s*:\s*"\*"|Principal"\s*:\s*"\*"/, fix: "Apply least privilege." },
  { id: "unpinned-action", sev: "low", re: /uses:\s*[\w.-]+\/[\w.-]+@(?:main|master|latest)\b/, fix: "Pin third-party actions to a commit SHA." },
  { id: "weak-hash", sev: "low", re: /\b(?:md5|sha1)\s*\(|createHash\(\s*["'](?:md5|sha1)["']/i, fix: "Use SHA-256+ (and argon2/bcrypt for passwords)." },
  { id: "curl-pipe-shell", sev: "medium", re: /curl[^\n|]*\|\s*(?:sudo\s+)?(?:ba)?sh/, fix: "Download, verify checksum, then execute." },
];

const ORDER: Severity[] = ["critical", "high", "medium", "low"];

export function triageSnippet(code: string): TriageResult {
  const findings: Finding[] = [];
  code.replace(/\r\n/g, "\n").split("\n").forEach((line, i) => {
    for (const r of RULES) {
      if (r.re.test(line)) {
        // Redact the snippet so we never echo secrets back.
        const snippet = line.trim().replace(/(["'])[A-Za-z0-9_\-/+=]{12,}\1/g, "$1***REDACTED***$1").slice(0, 160);
        findings.push({ rule: r.id, severity: r.sev, line: i + 1, snippet, fix: r.fix });
      }
    }
  });
  findings.sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity) || a.line - b.line);
  const by: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0 };
  findings.forEach((f) => by[f.severity]++);
  const verdict = by.critical || by.high ? "block" : by.medium || by.low ? "review" : "pass";
  return { total_findings: findings.length, by_severity: by, findings, verdict };
}
