import { describe, expect, it } from "vitest";

import { LogTail, MAX_LINES, OPEN_BYTES } from "./logTail";

/** A log file served as LEDPlayr serves one, with the ranges it was asked for */
function served(initial: string) {
  const file = { text: initial, asked: [] as string[] };
  const fetcher = async (_url: string, init?: RequestInit) => {
    const bytes = new TextEncoder().encode(file.text);
    const range = new Headers(init?.headers).get("Range") ?? "";
    file.asked.push(range);
    const size = bytes.length;
    const [, from, to] = /bytes=(\d*)-(\d*)/.exec(range) ?? [];
    let start: number, end: number;
    if (from === "") {
      start = Math.max(0, size - Number(to));
      end = size;
    } else {
      start = Number(from);
      end = to ? Number(to) + 1 : size;
    }
    if (start >= size && size > 0) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${size}` },
      });
    }
    return new Response(bytes.slice(start, end), {
      status: 206,
      headers: { "Content-Range": `bytes ${start}-${end - 1}/${size}` },
    });
  };
  return { file, tail: new LogTail("/api/log/x.log", fetcher) };
}

describe("LogTail", () => {
  it("shows a small log whole", async () => {
    const { tail } = served("one\ntwo\n");
    await tail.more();
    expect(tail.lines).toEqual(["one", "two"]);
    expect(tail.earlier).toBe(false);
  });

  it("opens a large log at its end, from the start of a line", async () => {
    const line = "x".repeat(99) + "\n";
    const { file, tail } = served(line.repeat(10_000) + "last\n");
    await tail.more();
    expect(file.asked).toEqual([`bytes=-${OPEN_BYTES}`]);
    expect(tail.earlier).toBe(true);
    expect(tail.lines.at(-1)).toBe("last");
    expect(tail.lines.every((l) => l === "x".repeat(99) || l === "last")).toBe(true);
  });

  it("then asks only for what's been added", async () => {
    const { file, tail } = served("one\n");
    await tail.more();
    file.text += "two\nthr";
    expect((await tail.more()).added).toEqual(["two"]);
    expect(file.asked[1]).toBe("bytes=4-");
    // A line is shown once it's ended
    file.text += "ee\n";
    expect((await tail.more()).added).toEqual(["three"]);
    expect(tail.lines).toEqual(["one", "two", "three"]);
  });

  it("asks again without fetching anything when nothing's been added", async () => {
    const { tail } = served("one\n");
    await tail.more();
    expect(await tail.more()).toEqual({ added: [], replaced: false });
  });

  it("starts again when the file is replaced by a shorter one", async () => {
    const { file, tail } = served("one\ntwo\n");
    await tail.more();
    file.text = "new\n";
    expect(await tail.more()).toEqual({ added: ["new"], replaced: true });
    expect(tail.lines).toEqual(["new"]);
  });

  it("joins a line that's written in two parts", async () => {
    const { file, tail } = served("caf");
    await tail.more();
    expect(tail.lines).toEqual([]);
    file.text = "café\n";
    await tail.more();
    expect(tail.lines).toEqual(["café"]);
  });

  it("keeps the latest lines only", async () => {
    const { file, tail } = served("");
    await tail.more();
    file.text = "a\n".repeat(MAX_LINES + 10);
    await tail.more();
    expect(tail.lines).toHaveLength(MAX_LINES);
    expect(tail.earlier).toBe(true);
  });
});
