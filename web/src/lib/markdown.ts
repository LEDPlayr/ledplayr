/**
 * Just enough Markdown for LEDPlayr's own documents, such as the release notes: headings,
 * paragraphs, lists, fenced code, and bold, code and links within text. It's parsed into
 * blocks for a component to draw, rather than into HTML, so nothing in a document can
 * become markup.
 */

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "strong"; children: Inline[] }
  | { kind: "code"; text: string }
  | { kind: "link"; href: string; children: Inline[] };

export type Block =
  | { kind: "heading"; level: number; id: string; children: Inline[] }
  | { kind: "paragraph"; children: Inline[] }
  | { kind: "list"; ordered: boolean; items: Block[][] }
  | { kind: "code"; text: string };

const HEADING = /^(#{1,6})\s+(.*)$/;
const FENCE = /^```/;
const ITEM = /^(-|\d+\.)\s+/;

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

/** Bold, code and links within a line of text */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let plain = "";
  const flush = () => {
    if (plain) out.push({ kind: "text", text: plain });
    plain = "";
  };

  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    const code = /^`([^`]+)`/.exec(rest);
    const strong = /^\*\*(.+?)\*\*/.exec(rest);
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(rest);
    if (code) {
      flush();
      out.push({ kind: "code", text: code[1] });
      i += code[0].length;
    } else if (strong) {
      flush();
      out.push({ kind: "strong", children: parseInline(strong[1]) });
      i += strong[0].length;
    } else if (link) {
      flush();
      out.push({ kind: "link", href: link[2], children: parseInline(link[1]) });
      i += link[0].length;
    } else {
      plain += text[i];
      i += 1;
    }
  }
  flush();
  return out;
}

const indentOf = (line: string) => line.length - line.trimStart().length;

/** Blocks from lines of Markdown */
function parseLines(lines: string[]): Block[] {
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim() === "") {
      i += 1;
    } else if (FENCE.test(line)) {
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !FENCE.test(lines[i])) code.push(lines[i++]);
      i += 1; // The closing fence
      blocks.push({ kind: "code", text: code.join("\n") });
    } else if (HEADING.test(line)) {
      const [, hashes, text] = HEADING.exec(line)!;
      blocks.push({
        kind: "heading",
        level: hashes.length,
        id: slug(text),
        children: parseInline(text.trim()),
      });
      i += 1;
    } else if (ITEM.test(line)) {
      const ordered = /^\d/.test(line);
      const items: Block[][] = [];
      while (i < lines.length && ITEM.test(lines[i]) && /^\d/.test(lines[i]) === ordered) {
        const marker = ITEM.exec(lines[i])![0];
        // Lines that are indented past the marker are part of the item, even after a
        // blank line
        const content = [lines[i].slice(marker.length)];
        i += 1;
        while (i < lines.length) {
          if (lines[i].trim() === "") {
            const next = lines.slice(i).findIndex((l) => l.trim() !== "");
            if (next < 0 || indentOf(lines[i + next]) < marker.length) break;
            content.push("");
          } else if (indentOf(lines[i]) >= marker.length) {
            content.push(lines[i].slice(marker.length));
          } else {
            break;
          }
          i += 1;
        }
        items.push(parseLines(content));
      }
      blocks.push({ kind: "list", ordered, items });
    } else {
      const text: string[] = [];
      while (
        i < lines.length &&
        lines[i].trim() !== "" &&
        !HEADING.test(lines[i]) &&
        !FENCE.test(lines[i]) &&
        !ITEM.test(lines[i])
      ) {
        text.push(lines[i].trim());
        i += 1;
      }
      blocks.push({ kind: "paragraph", children: parseInline(text.join(" ")) });
    }
  }

  return blocks;
}

export function parseMarkdown(text: string): Block[] {
  return parseLines(text.replace(/\r\n/g, "\n").split("\n"));
}

/** Where a link goes: links within the repository go to it on GitHub */
export function resolveLink(href: string, base: string): string {
  if (/^[a-z]+:/i.test(href) || href.startsWith("#") || href.startsWith("/")) return href;
  return `${base}/${href.replace(/^\.\//, "")}`;
}
