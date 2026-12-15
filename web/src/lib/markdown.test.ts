import { describe, expect, it } from "vitest";

import { parseMarkdown, plainText, resolveLink, slug } from "#lib/markdown.js";
import { RELEASE_NOTES, releases } from "#lib/releaseNotes.js";

const paragraph = (text: string) => {
  const [block] = parseMarkdown(text);
  if (block.kind !== "paragraph") throw new Error("not a paragraph");
  return block.children;
};

describe("parseMarkdown", () => {
  it("finds bold, emphasis, code and links", () => {
    expect(paragraph("A **bold** _it_ `code` [link](a.md) end")).toEqual([
      { kind: "text", text: "A " },
      { kind: "strong", children: [{ kind: "text", text: "bold" }] },
      { kind: "text", text: " " },
      { kind: "emphasis", children: [{ kind: "text", text: "it" }] },
      { kind: "text", text: " " },
      { kind: "code", text: "code" },
      { kind: "text", text: " " },
      { kind: "link", href: "a.md", children: [{ kind: "text", text: "link" }] },
      { kind: "text", text: " end" },
    ]);
  });

  it("keeps HTML as text", () => {
    expect(plainText(paragraph("<b>hi</b>"))).toBe("<b>hi</b>");
    expect(parseMarkdown("<script>x</script>")).toEqual([
      { kind: "paragraph", children: [{ kind: "text", text: "<script>x</script>" }] },
    ]);
  });

  it("reads headings, with GitHub's anchors", () => {
    const [heading] = parseMarkdown("## v1.0.0");
    expect(heading).toMatchObject({ kind: "heading", level: 2, id: "v100" });
    expect(slug("Upgrading from 0.5")).toBe("upgrading-from-05");
  });

  it("joins a paragraph's lines", () => {
    expect(parseMarkdown("one\ntwo\n\nthree")).toEqual([
      { kind: "paragraph", children: [{ kind: "text", text: "one\ntwo" }] },
      { kind: "paragraph", children: [{ kind: "text", text: "three" }] },
    ]);
  });

  it("keeps code and paragraphs inside a list item", () => {
    const [list] = parseMarkdown("- run:\n\n  ```bash\n  ls -l\n  ```\n\n  then this\n- next");
    expect(list.kind === "list" && list.items[0]).toEqual([
      { kind: "paragraph", children: [{ kind: "text", text: "run:" }] },
      { kind: "code", text: "ls -l" },
      { kind: "paragraph", children: [{ kind: "text", text: "then this" }] },
    ]);
    expect(list.kind === "list" && list.items.length).toBe(2);
  });

  it("tells ordered lists apart", () => {
    expect(parseMarkdown("1. one\n2. two")[0]).toMatchObject({ kind: "list", ordered: true });
  });
});

describe("resolveLink", () => {
  const base = "https://github.com/LEDPlayr/ledplayr/blob/main";
  it("sends links within the repository to GitHub", () => {
    expect(resolveLink("docs/README.md", base)).toBe(`${base}/docs/README.md`);
  });
  it("leaves web links and anchors alone", () => {
    expect(resolveLink("https://example.com", base)).toBe("https://example.com");
    expect(resolveLink("#v100", base)).toBe("#v100");
  });
  it("doesn't let links run script", () => {
    expect(resolveLink("javascript:alert(1)", base)).toBe("#");
    expect(resolveLink("JavaScript:alert(1)", base)).toBe("#");
  });
});

describe("the release notes", () => {
  it("have a version and date for each release, newest first", () => {
    const list = releases(RELEASE_NOTES).filter((r) => !r.draft);
    expect(list[0].version).toBe("v1.2.0");
    expect(list.at(-1)?.version).toBe("v0.1.0");
    for (const r of list) expect(r.date).toMatch(/^\d{1,2} \w+ \d{4}$/);
  });

  it("have only the newest release as a draft", () => {
    const list = releases(RELEASE_NOTES);
    expect(list.slice(1).filter((r) => r.draft)).toEqual([]);
  });

  it("read Draft in place of a date", () => {
    const [release] = releases("## v9.0.0\n\nDraft\n\n- Something\n");
    expect(release.draft).toBe(true);
    expect(release.date).toBeUndefined();
    expect(release.blocks).toHaveLength(1);
  });
});
