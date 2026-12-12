// Zero-dep, SSRF-guarded HTML/URL to LLM-ready Markdown distiller for Cloudflare Workers.
import { assertSafeAuditUrl } from "./x402Audit.js";

const MAX_REDIRECTS = 3;

export interface DistillResult {
  url: string | null;
  title: string;
  description: string;
  markdown: string;
  estimated_tokens: number;
  headings: Array<{ level: number; text: string }>;
  links: Array<{ text: string; href: string }>;
}

export function assertSafePublicHttpsUrl(raw: string): URL {
  return assertSafeAuditUrl(raw);
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function stripTags(s: string): string {
  return decodeEntities(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

export function distillHtmlToMarkdown(html: string, url: string | null = null, maxChars = 16_000): DistillResult {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripTags(titleMatch[1]) : "";
  const descMatch = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']|<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i);
  const description = descMatch ? decodeEntities((descMatch[1] ?? descMatch[2] ?? "").trim()) : "";

  const mainMatch = html.match(/<main[^>]*>([\s\S]*?)<\/main>|<article[^>]*>([\s\S]*?)<\/article>/i);
  let body = mainMatch ? (mainMatch[1] ?? mainMatch[2] ?? html) : html;
  body = body
    .replace(/<(script|style|noscript|svg|nav|footer|aside)[^>]*>[\s\S]*?<\/\1>/gi, "\n")
    .replace(/<!--[\s\S]*?-->/g, "");

  const headings: Array<{ level: number; text: string }> = [];
  body = body.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, lvl, inner) => {
    const t = stripTags(inner);
    if (t) headings.push({ level: Number(lvl), text: t });
    return t ? `\n\n${"#".repeat(Number(lvl))} ${t}\n\n` : "\n";
  });

  const links: Array<{ text: string; href: string }> = [];
  body = body.replace(/<a[^>]+href=["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, inner) => {
    const t = stripTags(inner);
    if (t && links.length < 30) links.push({ text: t, href });
    return t ? `[${t}](${href})` : "";
  });

  body = body
    .replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_, inner) => `\n\`\`\`\n${decodeEntities(inner.replace(/<[^>]+>/g, "")).trim()}\n\`\`\`\n`)
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_, inner) => `\`${stripTags(inner)}\``)
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, inner) => `\n- ${stripTags(inner)}`)
    .replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, (_, _t, inner) => `**${stripTags(inner)}**`)
    .replace(/<(p|div|section|br|tr)[^>]*>/gi, "\n")
    .replace(/<\/(p|div|section|tr|table|ul|ol)>/gi, "\n")
    .replace(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi, (_, inner) => `| ${stripTags(inner)} `)
    // Keep adjacent terms separate even when the HTML has no whitespace.
    // Indent continuation lines so extra paragraphs belong to the definition.
    .replace(/<(dt|dd)(?:\s[^>]*)?>([\s\S]*?)(?:<\/\1\s*>\s*|(?=<(?:dt|dd|\/dl)(?:\s[^>]*)?>))/gi,
      (_, tag, inner) => {
        const text = inner.trim();
        if (!text) return "";
        if (tag.toLowerCase() === "dt") return "\n\n" + text.replace(/\s+/g, " ");
        return "\n:   " + text.replace(/\n(?=[^\n])/g, "\n    ");
      })
    .replace(/<\/?dl(?:\s[^>]*)?>/gi, "\n\n")
    .replace(/<[^>]+>/g, " ");

  const markdown = decodeEntities(body)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, maxChars);

  return {
    url,
    title,
    description,
    markdown,
    estimated_tokens: Math.ceil(markdown.length / 4),
    headings,
    links,
  };
}

export async function distillTarget(
  opts: { url?: string; html?: string; max_chars?: number },
  fetcher: typeof fetch = fetch,
): Promise<DistillResult> {
  const maxChars = Math.min(32_000, Math.max(500, opts.max_chars ?? 16_000));
  if (opts.html && opts.html.trim()) {
    return distillHtmlToMarkdown(opts.html, opts.url ?? null, maxChars);
  }
  if (!opts.url) throw new Error("either url or html is required");
  let currentUrl = assertSafePublicHttpsUrl(opts.url);
  const headers = { accept: "text/html,application/xhtml+xml,text/plain;q=0.9", "user-agent": "cf-x402-mcp/0.4" };
  let res = await fetcher(currentUrl.toString(), { headers, redirect: "manual" });
  for (let hops = 0; res.status >= 300 && res.status < 400; hops++) {
    const loc = res.headers.get("location");
    if (!loc) throw new Error(`fetch failed: HTTP ${res.status}`);
    if (hops >= MAX_REDIRECTS) throw new Error("too many redirects");
    const nextUrl = new URL(loc, currentUrl).toString();
    currentUrl = assertSafePublicHttpsUrl(nextUrl);
    res = await fetcher(currentUrl.toString(), { headers, redirect: "manual" });
  }
  if (!res.ok) throw new Error(`fetch failed: HTTP ${res.status}`);
  const html = (await res.text()).slice(0, 500_000);
  return distillHtmlToMarkdown(html, currentUrl.toString(), maxChars);
}
