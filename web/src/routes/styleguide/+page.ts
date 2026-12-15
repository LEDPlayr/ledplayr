import { error } from "@sveltejs/kit";

import { dev } from "$app/env";

// For people changing LEDPlayr, so only in a dev build. Not prerendered, as it isn't
// there in a real one.
export const prerender = false;

export function load() {
  if (!dev) error(404, "Not found");
}
