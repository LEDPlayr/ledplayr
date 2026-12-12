import { redirect } from "@sveltejs/kit";

import { resolve } from "$app/paths";

export const prerender = false;

/** The sequence editor was here, so old links and bookmarks still find it */
export function load({ params, url }) {
  redirect(308, resolve("/editor") + (params.rest ? `/${params.rest}` : "") + url.search);
}
