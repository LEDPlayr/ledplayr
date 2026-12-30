/** Running programs that may be installed, such as `ffmpeg` */
import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

/** Where a program is on the `PATH`, if it is */
export async function findProgram(name: string): Promise<string | undefined> {
  for (const dir of (process.env.PATH ?? "").split(delimiter).filter(Boolean)) {
    const file = join(dir, name);
    try {
      await access(file, constants.X_OK);
      return file;
    } catch {
      // Not in this one
    }
  }
  return undefined;
}

/** Long enough to split a song into its parts on a slow computer */
const TIME_LIMIT_MS = 60 * 60 * 1000;

const running = new Set<ReturnType<typeof spawn>>();
process.on("exit", () => running.forEach((child) => child.kill()));

/** Runs a program, without a shell, and gives what it printed */
export function run(file: string, args: string[], { cwd }: { cwd: string }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: TIME_LIMIT_MS,
    });
    running.add(child);
    const out: Buffer[] = [];
    let problems = "";
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => {
      problems = (problems + chunk.toString()).slice(-2000);
    });
    child.on("error", (e) => {
      running.delete(child);
      reject(e);
    });
    child.on("close", (code) => {
      running.delete(child);
      if (code === 0) resolve(Buffer.concat(out));
      else {
        const why = problems.trim().split("\n").slice(-3).join("\n");
        reject(new Error(`${file} didn't work${why ? `: ${why}` : ""}`));
      }
    });
  });
}

/** Does something with a folder that's deleted afterwards */
export async function inTempDir<T>(
  use: (dir: string, write: (name: string, bytes: Uint8Array) => Promise<string>) => Promise<T>,
): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "ledplayr-"));
  try {
    return await use(dir, async (name, bytes) => {
      const file = join(dir, name);
      await writeFile(file, bytes);
      return file;
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
