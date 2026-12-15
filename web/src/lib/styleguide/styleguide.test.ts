// Checks the web app follows the style guide: docs/internals/StyleGuide.md, shown at
// /styleguide in a dev build. Runs as a pre-commit hook.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { BOLD, BOX_TINT, FAMILY, STRUCTURAL, USES } from "./icons";
import {
  BESIDE_AN_INPUT,
  BRITISH,
  COLOUR_VALUES,
  DELETE_TOOLS,
  FULL_SIZE,
  GAPS,
  ICON_CHARACTERS,
  NAME,
  ON_THE_LIGHTS,
  PROPER_NOUNS,
  SOLID_ALERTS,
  STAGE_CLASSES,
  TITLE_SMALL_WORDS,
  WINDOW_BREAKPOINTS,
} from "./rules";

const SRC = "src";

/** Every Svelte file in the web app, but the style guide page, which shows the wrong
 * ways on purpose. */
const FILES = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .map((f) => f.replaceAll("\\", "/"))
  .filter((f) => f.endsWith(".svelte") && !f.startsWith("routes/styleguide/"))
  .map((file) => ({ file, text: readFileSync(join(SRC, file), "utf8") }));

/** Every Svelte and TypeScript file but the tests, the generated client and the style
 * guide, without comments, which may mention what they mustn't do. */
const SCRIPTS = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .map((f) => f.replaceAll("\\", "/"))
  .filter(
    (f) =>
      /\.(svelte|ts)$/.test(f) && !/\.test\.ts$|^lib\/client\/|^routes\/styleguide\//.test(f),
  )
  .map((file) => ({
    file,
    text: readFileSync(join(SRC, file), "utf8").replace(
      /\/\/.*$|\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/gm,
      "",
    ),
  }));

/** Each file's problems, as "file: problem", for a readable failure. */
function problems(check: (file: string, text: string) => string[]): string[] {
  return FILES.flatMap(({ file, text }) => check(file, text).map((p) => `${file}: ${p}`));
}

/** Markup only: the file without its script and style blocks. */
function markup(text: string): string {
  return text.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, (m) => m.replace(/[^\n]/g, " "));
}

/** The end of a tag starting at `from`, skipping `>` inside quotes and braces. */
function tagEnd(text: string, from: number): number {
  let depth = 0;
  let quote = "";
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'" || c === "`") {
      if (depth > 0 || c === '"') quote = c;
    } else if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0) return i;
  }
  return text.length;
}

type Button = { attrs: string; inner: string; classes: string; label: string; text: string };

/** Every element styled as a button: `<button>`, or a link or label with the btn class. */
function buttons(text: string): Button[] {
  const html = markup(text);
  const found: Button[] = [];
  for (const m of html.matchAll(/<(button|a|label)\b/g)) {
    const end = tagEnd(html, m.index + m[0].length);
    const attrs = html.slice(m.index + m[0].length, end);
    const classes = [
      ...(
        attrs.match(/\bclass="([^"]*)"/)?.[1] ??
        attrs.match(/\bclass=(\{[^}]*\})/)?.[1] ??
        ""
      ).split(/\s+/),
      ...[...attrs.matchAll(/\bclass:([\w-]+)/g)].map((c) => c[1]),
    ].join(" ");
    if (!/(^|[\s"])btn([\s"]|$)/.test(classes)) continue;
    const close = html.indexOf(`</${m[1]}>`, end);
    const inner = html.slice(end + 1, close);
    const label =
      attrs.match(/\baria-label="([^"]*)"/)?.[1] ??
      attrs.match(/\baria-label=\{`?([^`}]*)`?\}/)?.[1] ??
      "";
    // Visible text: tags and Svelte blocks removed. A {value} might be text, so it counts.
    const text = inner
      .replace(/<[^>]*>/g, " ")
      .replace(/\{[#:/@][^}]*\}/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    found.push({ attrs, inner, classes, label, text });
  }
  return found;
}

/** Text people read: text between tags, and labels, titles and placeholders. */
function wording(text: string): string[] {
  const html = markup(text);
  return [
    ...[...html.matchAll(/>([^<>]+)</g)].map((m) => m[1].replace(/\{[^}]*\}/g, " ")),
    ...[...html.matchAll(/\b(?:aria-label|title|placeholder|label)="([^"]*)"/g)].map(
      (m) => m[1],
    ),
  ].filter((t) => /[a-z]/i.test(t));
}

/** A label to check. `opens` is false when it starts with a {value}, so its first
 * word may be anything. */
type Label = { text: string; opens: boolean };

/** The text in some markup, split wherever a tag or a {#block} comes between, and the
 * {expressions} in it. */
function pieces(inner: string): { texts: Label[]; exprs: string[] } {
  const texts: Label[] = [];
  const exprs: string[] = [];
  let current = "";
  const flush = () => {
    const opens = !current.trimStart().startsWith("\0");
    const text = current.replaceAll("\0", " ").replace(/\s+/g, " ").trim();
    if (/\p{L}/u.test(text)) texts.push({ text, opens });
    current = "";
  };
  for (let i = 0; i < inner.length;) {
    if (inner[i] === "<") {
      flush();
      i = tagEnd(inner, i + 1) + 1;
    } else if (inner[i] === "{") {
      let depth = 0;
      let quote = "";
      let j = i;
      for (; j < inner.length; j++) {
        const c = inner[j];
        if (quote) {
          if (c === quote) quote = "";
        } else if (c === '"' || c === "'" || c === "`") quote = c;
        else if (c === "{") depth++;
        else if (c === "}" && --depth === 0) break;
      }
      const expr = inner.slice(i + 1, j);
      if (/^[#:/@]/.test(expr)) flush();
      else {
        exprs.push(expr);
        current += "\0";
      }
      i = j + 1;
    } else current += inner[i++];
  }
  flush();
  return { texts, exprs };
}

/** The strings in an expression, like both sides of {playing ? "Pause" : "Play"}. */
function strings(expr: string): Label[] {
  return [...expr.matchAll(/"([^"]*)"|`([^`]*)`/g)]
    .map((m) => m[1] ?? m[2])
    .map((t) => ({
      text: t
        .replace(/\$\{[^}]*\}/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
      opens: !t.startsWith("${"),
    }))
    .filter((l) => /\p{L}/u.test(l.text));
}

/** Everything a button can say: its text, and its aria-label. */
function labels(button: Button): Label[] {
  const { texts, exprs } = pieces(button.inner);
  const quoted = button.attrs.match(/\baria-label="([^"]*)"/)?.[1];
  const bound = button.attrs.match(/\baria-label=\{([^}]*)\}/)?.[1];
  return [
    ...texts,
    ...exprs.flatMap(strings),
    ...(quoted ? pieces(quoted).texts : []),
    ...(bound ? strings(bound) : []),
  ];
}

const words = (text: string) =>
  text
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\d&]+|[^\p{L}\d]+$/gu, ""))
    .filter(Boolean);

/** Words that may keep a capital mid-sentence: names, and words in capitals. */
const keepsCapital = (word: string) =>
  PROPER_NOUNS.includes(word) || /^[A-Z0-9]{2,}s?$/.test(word) || /\d/.test(word);

/** Why `text` isn't in sentence case, or undefined if it is. */
function notSentenceCase(text: string, opens = true): string | undefined {
  const [first, ...rest] = words(text);
  if (opens && first && /^\p{Ll}/u.test(first) && !PROPER_NOUNS.includes(first)) {
    return `"${text}" starts with a capital`;
  }
  // A new sentence, after a full stop or colon, starts with a capital
  const restText = text.slice(text.indexOf(first ?? "") + (first?.length ?? 0));
  const afterStop = new Set(
    [...restText.matchAll(/[.:?!]\s+(\S+)/g)].map((m) => words(m[1])[0]),
  );
  const capital = rest.find((w) => /^\p{Lu}/u.test(w) && !keepsCapital(w) && !afterStop.has(w));
  return capital ? `"${text}" is sentence case, so "${capital}" is lower case` : undefined;
}

/** Why `text` isn't in Title Case, or undefined if it is. */
function notTitleCase(text: string): string | undefined {
  const lower = words(text).find(
    (w, i) =>
      /^\p{Ll}/u.test(w) &&
      !(i > 0 && TITLE_SMALL_WORDS.includes(w)) &&
      !PROPER_NOUNS.includes(w),
  );
  return lower ? `"${text}" is Title Case, so "${lower}" has a capital` : undefined;
}

/** The names of places: page titles, panel titles and the sidebar's links. */
function titles(file: string, text: string): string[] {
  const html = markup(text);
  return [
    ...[...html.matchAll(/<Panel\b[^>]*?\btitle="([^"]*)"/g)].map((m) => m[1]),
    ...[...html.matchAll(/<h1\b[^>]*>([^<{]+)</g)].map((m) => m[1].trim()),
    ...(file === "lib/components/Sidebar.svelte"
      ? [
          ...text.matchAll(/\b(?:label|title): "([^"]*)"/g),
          ...html.matchAll(/>\s*(API \w+)/g),
        ].map((m) => m[1])
      : []),
  ];
}

describe("capitals", () => {
  it("are Title Case for the names of places", () => {
    expect(
      problems((file, text) => titles(file, text).flatMap((t) => notTitleCase(t) ?? [])),
    ).toEqual([]);
  });

  it("are sentence case on buttons", () => {
    expect(
      problems((_, text) =>
        buttons(text).flatMap((b) =>
          labels(b).flatMap((l) => notSentenceCase(l.text, l.opens) ?? []),
        ),
      ),
    ).toEqual([]);
  });

  it("are told apart", () => {
    expect(notSentenceCase("Start Scheduler")).toMatch(/Scheduler/);
    expect(notSentenceCase("Start the scheduler")).toBeUndefined();
    expect(notSentenceCase("Open in GitHub")).toBeUndefined();
    expect(notSentenceCase("Copy its ID")).toBeUndefined();
    expect(notSentenceCase("Pull 3 chosen")).toBeUndefined();
    expect(notSentenceCase("Not saved. Save now")).toBeUndefined();
    expect(notSentenceCase("lights", false)).toBeUndefined();
    expect(notTitleCase("Out of date")).toMatch(/date/);
    expect(notTitleCase("Compare with Another LEDPlayr")).toBeUndefined();
    expect(notTitleCase("Layout & Groups")).toBeUndefined();
  });
});

describe("buttons", () => {
  const iconOnly = (b: Button) => b.text === "" && /<Ph\w+/.test(b.inner);

  it("have a size, unless they line up with an input", () => {
    expect(
      problems((file, text) =>
        buttons(text)
          .filter((b) => !/\bbtn-(xs|sm)\b/.test(b.classes) && !b.classes.includes("{"))
          .filter((b) => !/\bjoin-item\b/.test(b.classes))
          .filter(
            (b) =>
              !BESIDE_AN_INPUT.some(
                (x) => x.file === file && (b.text || b.label).includes(x.label),
              ),
          )
          .filter(() => !FULL_SIZE.some((x) => x.file === file))
          .map((b) => `"${b.text || b.label}" needs btn-sm, or btn-xs in a dense row`),
      ),
    ).toEqual([]);
  });

  it("with only an icon are square and labelled", () => {
    expect(
      problems((_, text) =>
        buttons(text)
          .filter(iconOnly)
          .flatMap((b) => [
            ...(b.label
              ? []
              : [`a button with only ${b.inner.match(/<Ph\w+/)?.[0]}> needs an aria-label`]),
            ...(/\bbtn-square\b/.test(b.classes)
              ? []
              : [`"${b.label}" has only an icon, so btn-square`]),
          ]),
      ),
    ).toEqual([]);
  });

  it("are primary, plain, or secondary when they change the real lights", () => {
    expect(
      problems((_, text) =>
        buttons(text).flatMap((b) => {
          const words = b.text || b.label;
          const secondary = /\bbtn-secondary\b/.test(b.classes);
          const onTheLights = ON_THE_LIGHTS.test(words);
          if (/\bbtn-(neutral|accent)\b/.test(b.classes))
            return [`"${words}": no neutral or accent buttons`];
          if (secondary && !onTheLights)
            return [`"${words}" doesn't change the real lights, so it isn't secondary`];
          if (onTheLights && !secondary)
            return [`"${words}" changes the real lights, so btn-secondary`];
          return [];
        }),
      ),
    ).toEqual([]);
  });

  it("only delete through the Delete component", () => {
    const own = "lib/components/Delete.svelte";
    expect(
      problems((file, text) => {
        if (file === own) return [];
        return [
          ...buttons(text)
            .filter((b) => /\bbtn-error\b/.test(b.classes))
            .map((b) => `"${b.text || b.label}" is red: only Delete is`),
          ...(/"~icons\/ph\/trash-duotone"/.test(text) &&
          !DELETE_TOOLS.some((t) => t.file === file)
            ? ["the trash icon is only on Delete"]
            : []),
          ...buttons(text)
            .filter((b) => /^Delete\b/.test(b.text || b.label))
            .map((b) => `"${b.text || b.label}" deletes, so use the Delete component`),
          ...buttons(text)
            .filter(
              (b) =>
                /^Remove\b/.test(b.text || b.label) &&
                !/<Ph(XBold|BackspaceDuotone)\b/.test(b.inner),
            )
            .map((b) => `"${b.text || b.label}" removes, so its icon is x-bold`),
          ...[...markup(text).matchAll(/<Delete\b[^>]*?\btext="([^"]*)"/g)]
            .filter((m) => !/^Delete\b/.test(m[1]))
            .map((m) => `Delete says "${m[1]}", which should start "Delete"`),
        ];
      }),
    ).toEqual([]);
  });

  it("don't use characters as icons", () => {
    expect(
      problems((_, text) =>
        buttons(text)
          .filter(
            (b) => ICON_CHARACTERS.some((c) => b.text.includes(c)) || /^\+\s/.test(b.text),
          )
          .map((b) => `"${b.text}" uses a character as an icon; use a Phosphor icon`),
      ),
    ).toEqual([]);
  });
});

describe("colours", () => {
  /** Every class attribute's value, as written. */
  const classes = (text: string) =>
    [...markup(text).matchAll(/\bclass=(?:"([^"]*)"|\{([^}]*)\})/g)].map((m) => m[1] ?? m[2]);

  it("come from the theme, or the stage", () => {
    const stage = new Set(STAGE_CLASSES.flatMap((s) => s.classes));
    const palette =
      /(?<![\w-])(?:[\w-]+:)*(?:bg|text|border|ring|fill|stroke|from|via|to|outline|divide|shadow|decoration|accent|caret)-(?:(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+|black|white)(?:\/\d+)?(?![\w-])/g;
    expect(
      problems((_, text) =>
        classes(text).flatMap((c) => [
          ...(c.match(palette) ?? [])
            .filter((m) => !stage.has(m))
            .map(
              (m) =>
                `${m} ignores the theme; use a daisyUI colour, such as text-base-content/70, or add it to STAGE_CLASSES`,
            ),
          ...(c.match(/[\w-]+-\[(?:#|rgb|hsl|oklch|color)[^\]]*\]/g) ?? []).map(
            (m) => `${m} is a made-up colour; use a daisyUI colour, or STAGE from lib/stage.ts`,
          ),
        ]),
      ),
    ).toEqual([]);
  });

  it("are named once: no colour literals outside lib/stage.ts", () => {
    expect(
      SCRIPTS.filter(
        ({ file }) => file !== "lib/stage.ts" && !file.startsWith("lib/styleguide/"),
      ).flatMap(({ file, text }) =>
        [
          ...text.matchAll(/(?<=["'`\s(,:])#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![\w-])/g),
          ...(file.endsWith(".svelte") ? text.matchAll(/\b0x[0-9a-fA-F]{6}\b/g) : []),
        ]
          .filter((m) => !COLOUR_VALUES.some((v) => v.file === file && v.value === m[0]))
          .map(
            (m) =>
              `${file}: ${m[0]}: name it in STAGE in lib/stage.ts, or list it in COLOUR_VALUES`,
          ),
      ),
    ).toEqual([]);
  });

  it("are styled with classes: no static style= or <style> blocks", () => {
    expect(
      problems((_, text) => [
        ...[...markup(text).matchAll(/\bstyle="([^"{]*)"/g)].map(
          (m) => `style="${m[1]}" never changes, so it's a class`,
        ),
        ...(/<style\b/.test(text) ? ["a <style> block: use classes"] : []),
      ]),
    ).toEqual([]);
  });

  it("have badges that are small", () => {
    expect(
      problems((_, text) =>
        classes(text)
          .filter(
            (c) => /(^|[\s"'[])badge([\s"',\]]|$)/.test(c) && !/\bbadge-(sm|xs)\b/.test(c),
          )
          .map((c) => `"${c.trim()}" needs badge-sm, or badge-xs in a dense row`),
      ),
    ).toEqual([]);
  });

  it("have alerts that are soft", () => {
    expect(
      problems((file, text) =>
        SOLID_ALERTS.some((a) => a.file === file)
          ? []
          : classes(text)
              .filter(
                (c) => /(^|[\s"'[])alert([\s"',\]]|$)/.test(c) && !/\balert-soft\b/.test(c),
              )
              .map((c) => `"${c.trim()}" needs alert-soft`),
      ),
    ).toEqual([]);
  });
});

describe("errors", () => {
  it("are said through lib/api.ts, not checked by hand", () => {
    expect(
      SCRIPTS.filter(({ file }) => file !== "lib/api.ts").flatMap(({ file, text }) => [
        ...[...text.matchAll(/\{[^{}]*\berror\b[^{}]*\}\s*=\s*await\b/g)].map(
          () => `${file}: takes error from a call: use got() or done() from lib/api.ts`,
        ),
        ...[...text.matchAll(/\b\w*[eE]rror\??\.error\b/g)].map(
          (m) => `${file}: ${m[0]}: say what went wrong with lib/api.ts`,
        ),
      ]),
    ).toEqual([]);
  });
});

describe("asking first", () => {
  it("uses ask(), not the browser's confirm()", () => {
    expect(
      SCRIPTS.flatMap(({ file, text }) =>
        [...text.matchAll(/(?<![\w.])(?:window\.)?confirm\s*\(/g)].map(
          () => `${file}: confirm() shows the browser's dialog; use ask()`,
        ),
      ),
    ).toEqual([]);
  });
});

describe("layout", () => {
  it("fits the page, not the window: container breakpoints", () => {
    expect(
      problems((file, text) =>
        WINDOW_BREAKPOINTS.some((w) => w.file === file)
          ? []
          : [
              ...markup(text).matchAll(/(?<![\w@-])(?:max-)?(?:md|lg|xl|2xl):[\w[\]/.%-]+/g),
            ].map(
              (m) =>
                `${m[0]} follows the window, but the sidebar takes 20rem of it: use a container breakpoint (md: @3xl:, lg: @5xl:, xl: @7xl:)`,
            ),
      ),
    ).toEqual([]);
  });
});

describe("spacing", () => {
  it("uses the gap scale", () => {
    const steps = new Set(GAPS.map((g) => String(g.step)));
    expect(
      problems((_, text) =>
        [...markup(text).matchAll(/\bgap(?:-[xy])?-([\d.]+)\b/g)]
          .filter((m) => !steps.has(m[1]))
          .map((m) => `${m[0]} isn't on the gap scale: use ${[...steps].join(", ")}`),
      ),
    ).toEqual([]);
  });

  it("puts gap-1 between a menu's items", () => {
    expect(
      problems((_, text) =>
        [...markup(text).matchAll(/class="([^"]*\bmenu(?![\w-])[^"]*)"/g)]
          .filter((m) => !/\bgap-1\b/.test(m[1]))
          .map((m) => `the menu "${m[1]}" needs gap-1`),
      ),
    ).toEqual([]);
  });
});

describe("wording", () => {
  it("says nothing's there yet with Empty", () => {
    expect(
      problems((_, text) =>
        [
          ...markup(text).matchAll(
            /<(p|span|div|li)\b[^>]*>\s*((?:No|Nothing|None)\b[^<]*?\byet\b)/g,
          ),
        ].map((m) => `"${m[2].trim()}" is in a <${m[1]}>; use <Empty>`),
      ),
    ).toEqual([]);
  });

  it("uses an ellipsis character", () => {
    expect(
      problems((_, text) =>
        [
          ...markup(text).matchAll(/[a-z]\.\.\./gi),
          ...text.matchAll(/"[^"\n]*[a-z]\.\.\."/gi),
        ].map((m) => `"${m[0]}" should use … rather than ...`),
      ),
    ).toEqual([]);
  });

  it(`writes ${NAME} the same way`, () => {
    expect(
      problems((_, text) =>
        wording(text).flatMap((t) =>
          [...t.matchAll(new RegExp(`\\b${NAME}\\b`, "gi"))]
            .filter((m) => m[0] !== NAME)
            .map((m) => `"${m[0]}" is written ${NAME}`),
        ),
      ),
    ).toEqual([]);
  });

  it("is British", () => {
    const american = new RegExp(`\\b(${Object.keys(BRITISH).join("|")})\\b`, "gi");
    expect(
      problems((_, text) =>
        wording(text).flatMap((t) =>
          [...t.matchAll(american)].map(
            (m) => `"${m[1]}" is spelt "${BRITISH[m[1].toLowerCase()]}"`,
          ),
        ),
      ),
    ).toEqual([]);
  });
});

describe("icons", () => {
  const regular = new Set(
    [...BOX_TINT, ...FAMILY].map((m) => ("regular" in m ? m.regular : m.icon).name),
  );
  const structural = new Map(STRUCTURAL.map((s) => [s.icon.name, s.files]));
  const bold = new Set(BOLD.map((b) => b.icon.name));

  /** Why an icon breaks the guide, or undefined if it follows it. */
  function problem(file: string, icon: string): string | undefined {
    if (bold.has(icon)) return undefined;
    if (icon.endsWith("-bold")) return "bold is only for x-bold and the sync arrows";
    if (/-(fill|light|thin)$/.test(icon)) return "only regular, duotone and bold are used";
    if (icon.endsWith("-duotone")) {
      const base = icon.slice(0, -"-duotone".length);
      return regular.has(base)
        ? `${base} is drawn regular: its duotone tint is a box`
        : undefined;
    }
    if (regular.has(icon)) return undefined;
    const files = structural.get(icon);
    if (files) {
      return files.includes(file)
        ? undefined
        : `${icon} is regular only as a structural mark; use ${icon}-duotone here`;
    }
    return `use ${icon}-duotone: its tint sits inside the lines`;
  }

  const imports = (text: string) =>
    [...text.matchAll(/"~icons\/ph\/([a-z0-9-]+)"/g)].map((m) => m[1]);

  it("are all Phosphor, through unplugin-icons", () => {
    expect(
      problems((_, text) =>
        [...text.matchAll(/from "(@?[\w/-]*icon[\w/-]*)"/gi)]
          .map((m) => m[1])
          .filter((from) => !from.startsWith("~icons/ph/"))
          .map((from) => `icons come from ~icons/ph, not ${from}`),
      ),
    ).toEqual([]);
  });

  it("follow the weight rule", () => {
    expect(
      problems((file, text) =>
        imports(text).flatMap((icon) => {
          const why = problem(file, icon);
          return why ? [`${icon} (${why})`] : [];
        }),
      ),
    ).toEqual([]);
  });

  it("are all listed in the style guide, with what they're for", () => {
    const listed = new Set(USES.flatMap((u) => u.icons.map((i) => i.name)));
    const used = new Set(FILES.flatMap(({ text }) => imports(text)));
    expect(
      [...used].filter((i) => !listed.has(i)).map((i) => `${i} isn't in USES in icons.ts`),
    ).toEqual([]);
    expect(
      [...listed].filter((i) => !used.has(i)).map((i) => `${i} is in USES but unused`),
    ).toEqual([]);
  });

  it("say what's wrong", () => {
    expect(problem("routes/a.svelte", "plus-circle")).toMatch(/plus-circle-duotone/);
    expect(problem("routes/a.svelte", "upload-simple-duotone")).toMatch(/box/);
    expect(problem("routes/a.svelte", "github-logo-bold")).toMatch(/bold/);
    expect(problem("routes/a.svelte", "check-circle-fill")).toMatch(/regular, duotone/);
    expect(problem("routes/a.svelte", "caret-down")).toMatch(/structural/);
    expect(problem("lib/components/Panel.svelte", "caret-down")).toBeUndefined();
    expect(problem("routes/a.svelte", "link")).toBeUndefined();
    expect(problem("routes/a.svelte", "arrow-square-out-duotone")).toBeUndefined();
  });
});
