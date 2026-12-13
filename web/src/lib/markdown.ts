/**
 * Markdown for LEDPlayr's own documents, such as the release notes. It's parsed by
 * `mdast-util-from-markdown`, which follows CommonMark, then turned into the few kinds of
 * block a component draws. Nothing becomes HTML: raw HTML in a document is shown as text.
 */

import type { Nodes, PhrasingContent, RootContent } from "mdast";

import { fromMarkdown } from "mdast-util-from-markdown";

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "strong"; children: Inline[] }
  | { kind: "emphasis"; children: Inline[] }
  | { kind: "code"; text: string }
  | { kind: "link"; href: string; children: Inline[] };

export type Block =
  | { kind: "heading"; level: number; id: string; children: Inline[] }
  | { kind: "paragraph"; children: Inline[] }
  | { kind: "list"; ordered: boolean; items: Block[][] }
  | { kind: "code"; text: string }
  | { kind: "quote"; children: Block[] }
  | { kind: "rule" };

/** An anchor for a heading, as GitHub makes them: "v1.0.0" is "v100" */
export function slug(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\- ]/gu, "")
    .replace(/ /g, "-");
}

/** The text of some inlines, without their formatting */
export function plainText(inlines: Inline[]): string {
  return inlines.map((i) => ("children" in i ? plainText(i.children) : i.text)).join("");
}

function inline(node: PhrasingContent): Inline[] {
  switch (node.type) {
    case "text":
    case "html":
      return [{ kind: "text", text: node.value }];
    case "inlineCode":
      return [{ kind: "code", text: node.value }];
    case "strong":
      return [{ kind: "strong", children: node.children.flatMap(inline) }];
    case "emphasis":
      return [{ kind: "emphasis", children: node.children.flatMap(inline) }];
    case "link":
      return [{ kind: "link", href: node.url, children: node.children.flatMap(inline) }];
    case "image":
      return [
        { kind: "link", href: node.url, children: [{ kind: "text", text: node.alt ?? "" }] },
      ];
    case "break":
      return [{ kind: "text", text: " " }];
    default:
      // Anything else, such as footnotes, shows its text if it has any
      return "value" in node ? [{ kind: "text", text: String(node.value) }] : [];
  }
}

function block(node: RootContent | Nodes): Block[] {
  switch (node.type) {
    case "heading": {
      const children = node.children.flatMap(inline);
      return [{ kind: "heading", level: node.depth, id: slug(plainText(children)), children }];
    }
    case "paragraph":
      return [{ kind: "paragraph", children: node.children.flatMap(inline) }];
    case "list":
      return [
        {
          kind: "list",
          ordered: !!node.ordered,
          items: node.children.map((item) => item.children.flatMap(block)),
        },
      ];
    case "code":
      return [{ kind: "code", text: node.value }];
    case "html":
      return [{ kind: "paragraph", children: [{ kind: "text", text: node.value }] }];
    case "blockquote":
      return [{ kind: "quote", children: node.children.flatMap(block) }];
    case "thematicBreak":
      return [{ kind: "rule" }];
    default:
      return [];
  }
}

export function parseMarkdown(text: string): Block[] {
  return fromMarkdown(text).children.flatMap(block);
}

/**
 * Where a link goes: links within the repository go to it on GitHub. Only web and email
 * links go anywhere else, so a `javascript:` link can't run anything.
 */
export function resolveLink(href: string, base: string): string {
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(href)?.[1].toLowerCase();
  if (scheme) return ["http", "https", "mailto"].includes(scheme) ? href : "#";
  if (href.startsWith("#") || href.startsWith("/")) return href;
  return `${base}/${href.replace(/^\.\//, "")}`;
}
