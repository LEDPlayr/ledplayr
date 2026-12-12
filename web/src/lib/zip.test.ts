import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { crc32, readZip, storeZip } from "#lib/zip.js";

const bytes = (s: string) => new TextEncoder().encode(s);

describe("zips", () => {
  it("have the standard checksum", () => {
    expect(crc32(bytes("123456789"))).toBe(0xcbf43926);
  });

  it("read back what's stored", async () => {
    const entries = [
      { name: "Santa05_ai_eo.png", data: bytes("one") },
      { name: "ünïcode.png", data: new Uint8Array([0, 255, 10]) },
    ];
    const zip = new Uint8Array(await storeZip(entries).arrayBuffer());
    expect(readZip(zip)).toEqual(entries);
  });

  it("can be opened by other tools", async () => {
    const dir = mkdtempSync(join(tmpdir(), "zip-"));
    try {
      const zip = storeZip([{ name: "a.txt", data: bytes("hello") }]);
      writeFileSync(join(dir, "test.zip"), new Uint8Array(await zip.arrayBuffer()));
      execFileSync("python3", ["-I", "-m", "zipfile", "-e", join(dir, "test.zip"), dir]);
      expect(readFileSync(join(dir, "a.txt"), "utf8")).toBe("hello");
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("that are damaged aren't read", async () => {
    const zip = new Uint8Array(
      await storeZip([{ name: "a", data: bytes("hello") }]).arrayBuffer(),
    );
    zip[31] ^= 1;
    expect(() => readZip(zip)).toThrow("damaged");
  });
});
