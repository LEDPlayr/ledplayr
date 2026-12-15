import { describe, expect, it } from "vitest";

import { ask, asking } from "./ask.svelte.js";

describe("ask", () => {
  it("shows the question until it's answered, then resolves with the answer", async () => {
    const answered = ask({ message: "Leave?", yes: "Leave", no: "Stay" });
    expect(asking.current?.message).toBe("Leave?");
    asking.current?.answer(true);
    expect(asking.current).toBeUndefined();
    expect(await answered).toBe(true);
  });

  it("answers no when the answer is no", async () => {
    const answered = ask({ message: "Leave?", yes: "Leave" });
    asking.current?.answer(false);
    expect(asking.current).toBeUndefined();
    expect(await answered).toBe(false);
  });

  it("answers a question no when another replaces it", async () => {
    const first = ask({ message: "First?", yes: "Yes" });
    const second = ask({ message: "Second?", yes: "Yes" });
    expect(await first).toBe(false);
    expect(asking.current?.message).toBe("Second?");
    asking.current?.answer(true);
    expect(await second).toBe(true);
    expect(asking.current).toBeUndefined();
  });
});
