/**
 * Follows a log file, as `tail -f` does: the end of it first, then only what's added.
 * A log can be many megabytes, so it's never fetched whole.
 */

/** How much of the end of a log is shown when it's opened */
export const OPEN_BYTES = 256 * 1024;
/** The most lines kept, so a log left open all day doesn't fill the page */
export const MAX_LINES = 5000;

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** The file's whole size, from a Content-Range such as `bytes 0-99/1234` or `bytes *\/1234` */
function sizeFrom(range: string | null): number | undefined {
  const size = range?.match(/\/(\d+)$/)?.[1];
  return size === undefined ? undefined : Number(size);
}

export class LogTail {
  /** The lines so far, oldest first, each without its newline */
  lines: string[] = [];
  /** Whether there's more before the first line, only in the download */
  earlier = false;
  /** How far into the file has been read */
  #read = 0;
  #opened = false;
  /** The start of a line that hasn't ended yet */
  #partial = "";
  #decoder = new TextDecoder();

  constructor(
    readonly url: string,
    private readonly fetcher: Fetch = fetch,
  ) {}

  /**
   * Reads the end of the log, then whatever's been added since the last time. Says which
   * lines were added, or that the log was replaced and all its lines are new.
   */
  async more(): Promise<{ added: string[]; replaced: boolean }> {
    const first = !this.#opened;
    const range = first ? `bytes=-${OPEN_BYTES}` : `bytes=${this.#read}-`;
    const response = await this.fetcher(this.url, { headers: { Range: range } });

    if (response.status === 416) {
      // Nothing new, unless the file's shorter than what's been read: a new file
      const size = sizeFrom(response.headers.get("Content-Range"));
      if (size !== undefined && size < this.#read) return this.#restart();
      this.#opened = true;
      return { added: [], replaced: false };
    }
    if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);

    const bytes = new Uint8Array(await response.arrayBuffer());
    let start = 0;
    if (response.status === 206) {
      const size = sizeFrom(response.headers.get("Content-Range"));
      start = size === undefined ? this.#read : size - bytes.length;
      if (!first && start < this.#read) return this.#restart();
      this.#read = start + bytes.length;
    } else {
      // The whole file
      if (!first) return this.#restart();
      this.#read = bytes.length;
    }

    this.#opened = true;
    let text = this.#partial + this.#decoder.decode(bytes, { stream: true });
    if (first && start > 0) {
      // It starts part way through a line
      this.earlier = true;
      text = text.slice(text.indexOf("\n") + 1);
    }
    const added = text.split("\n");
    this.#partial = added.pop() ?? "";
    this.lines.push(...added);
    if (this.lines.length > MAX_LINES) {
      this.lines.splice(0, this.lines.length - MAX_LINES);
      this.earlier = true;
    }
    return { added, replaced: false };
  }

  /** The file was replaced, such as when the log rolls over: reads it again from the end */
  async #restart(): Promise<{ added: string[]; replaced: boolean }> {
    this.lines = [];
    this.earlier = false;
    this.#read = 0;
    this.#opened = false;
    this.#partial = "";
    this.#decoder = new TextDecoder();
    await this.more();
    return { added: this.lines, replaced: true };
  }
}
