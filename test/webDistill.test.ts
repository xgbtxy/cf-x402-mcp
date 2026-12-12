import { describe, expect, it } from "vitest";
import { distillHtmlToMarkdown } from "../src/core/webDistill";

describe("definition list boundaries", () => {
  it("separates adjacent terms and surrounding prose without source whitespace", () => {
    const html = "Intro<dl><dt>Mode</dt><dd>Fast path</dd><dt>Rate</dt><dd>Per minute</dd></dl>End";
    expect(distillHtmlToMarkdown(html).markdown).toBe(
      "Intro\n\nMode\n:   Fast path\n\nRate\n:   Per minute\n\nEnd",
    );
  });

  it("keeps inline code, links, and multiple definitions for one term", () => {
    const html = [
      '<DL class="reference">',
      '  <DT id="format"><code>format</code></DT>',
      '  <DD>See <a href="/guide">the guide</a></DD>',
      '  <DD>Defaults to <strong>text</strong></DD>',
      '</DL>',
    ].join("\n");
    const result = distillHtmlToMarkdown(html);
    expect(result.markdown).toBe("`format`\n:   See [the guide](/guide)\n:   Defaults to **text**");
    expect(result.links).toEqual([{ text: "the guide", href: "/guide" }]);
  });

  it("keeps paragraph blocks inside their definition", () => {
    const html = "<dl><dt>Scope</dt><dd><p>Local only.</p><p>Applies per file.</p></dd></dl>";
    expect(distillHtmlToMarkdown(html).markdown).toBe("Scope\n:   Local only.\n\n    Applies per file.");
  });

  it("handles omitted end tags on terms and definitions", () => {
    const html = "<dl><dt>Index<dd>Position<dd>Number<dt>Unit<dd>Bytes</dl>";
    expect(distillHtmlToMarkdown(html).markdown).toBe("Index\n:   Position\n:   Number\n\nUnit\n:   Bytes");
  });

  it("retains heading metadata and the existing character limit", () => {
    const html = "<main><h2>Options</h2><dl><dt>Case</dt><dd>Lower</dd></dl></main>";
    const full = distillHtmlToMarkdown(html);
    const short = distillHtmlToMarkdown(html, null, 12);
    expect(short.markdown).toBe(full.markdown.slice(0, 12));
    expect(short.headings).toEqual([{ level: 2, text: "Options" }]);
    expect(short.estimated_tokens).toBe(3);
  });
});
