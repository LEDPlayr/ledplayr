import { describe, expect, it } from "vitest";

import { parseInline, parseMarkdown, plainText, resolveLink, slug } from "#lib/markdown.js";
import { RELEASE_NOTES, releases } from "#lib/releaseNotes.js";

describe("parseInline", () => {
  it("finds bold, code and links", () => {
    expect(parseInline("A **bold** `code` [link](a.md) end")).toEqual([
      { kind: "text", text: "A " },
      { kind: "strong", children: [{ kind: "text", text: "bold" }] },
      { kind: "text", text: " " },
      { kind: "code", text: "code" },
      { kind: "text", text: " " },
      { kind: "link", href: "a.md", children: [{ kind: "text", text: "link" }] },
      { kind: "text", text: " end" },
    ]);
  });

  it("leaves unmatched marks as they are", () => {
    expect(parseInline("2 * 3 and [x]")).toEqual([{ kind: "text", text: "2 * 3 and [x]" }]);
  });

  it("keeps HTML as text", () => {
    expect(plainText(parseInline("<b>hi</b>"))).toBe("<b>hi</b>");
  });
});

describe("parseMarkdown", () => {
  it("reads headings, with GitHub's anchors", () => {
    const [heading] = parseMarkdown("## v1.0.0");
    expect(heading).toMatchObject({ kind: "heading", level: 2, id: "v100" });
    expect(slug("Upgrading from 0.5")).toBe("upgrading-from-05");
  });

  it("joins a paragraph's lines", () => {
    expect(parseMarkdown("one\ntwo\n\nthree")).toEqual([
      { kind: "paragraph", children: [{ kind: "text", text: "one two" }] },
      { kind: "paragraph", children: [{ kind: "text", text: "three" }] },
    ]);
  });

  it("reads lists, with items over several lines", () => {
    const [list] = parseMarkdown("- one\n  more\n- two\n\nafter");
    expect(list).toEqual({
      kind: "list",
      ordered: false,
      items: [
        [{ kind: "paragraph", children: [{ kind: "text", text: "one more" }] }],
        [{ kind: "paragraph", children: [{ kind: "text", text: "two" }] }],
      ],
    });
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
    const [list] = parseMarkdown("1. one\n2. two");
    expect(list).toMatchObject({ kind: "list", ordered: true });
  });
});

describe("resolveLink", () => {
  const base = "https://github.com/LEDPlayr/ledplayr/blob/main";
  it("sends links within the repository to GitHub", () => {
    expect(resolveLink("docs/README.md", base)).toBe(`${base}/docs/README.md`);
  });
  it("leaves other links alone", () => {
    expect(resolveLink("https://example.com", base)).toBe("https://example.com");
    expect(resolveLink("#v100", base)).toBe("#v100");
  });
});

describe("the release notes", () => {
  it("have a version and date for each release, newest first", () => {
    const list = releases(RELEASE_NOTES);
    expect(list[0].version).toBe("v1.0.0");
    expect(list.at(-1)?.version).toBe("v0.1.0");
    for (const r of list) expect(r.date).toMatch(/^\d{1,2} \w+ \d{4}$/);
  });
});
