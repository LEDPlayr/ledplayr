import { beforeEach, expect, test, vi } from "vitest";

import { done, got, message } from "#lib/api.js";
import { notify } from "#lib/utils.js";

vi.mock("#lib/client/index.js", () => ({}));
vi.mock("#lib/utils.js", () => ({ notify: vi.fn() }));

beforeEach(() => vi.mocked(notify).mockClear());

test("got gives back what was read", () => {
  expect(got({ data: [1, 2] }, "load the numbers")).toEqual([1, 2]);
  expect(notify).not.toHaveBeenCalled();
});

test("got says what went wrong, and gives back nothing", () => {
  expect(got({ error: { error: "The disk is full" } }, "load the camera views")).toBe(
    undefined,
  );
  expect(notify).toHaveBeenCalledWith(
    "Couldn't load the camera views: The disk is full",
    "error",
    8000,
  );
});

test("done says whether a change worked", () => {
  expect(done({ data: { status: "ok" } }, "delete Santa")).toBe(true);
  expect(done({ error: { error: "It's in a playlist" } }, "delete Santa")).toBe(false);
  expect(notify).toHaveBeenCalledWith(
    "Couldn't delete Santa: It's in a playlist",
    "error",
    8000,
  );
});

test("an error says why in the API's words, or as well as it can", () => {
  expect(message({ error: "Not found" })).toBe("Not found");
  expect(message(new Error("Network down"))).toBe("Network down");
  expect(message("Plain words")).toBe("Plain words");
  expect(message({ error: null })).toBe("LEDPlayr didn't say why");
  expect(message(undefined)).toBe("LEDPlayr didn't say why");
});
