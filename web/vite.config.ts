import type { UserConfig } from "vite";

import { env } from "process";
import adapter from "@sveltejs/adapter-static";
import { sveltekit } from "@sveltejs/kit/vite";
import { svelteDevtools } from "@sveltejs/vite-devtools-svelte";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import Icons from "unplugin-icons/vite";
import { defineConfig } from "vite";

const cfg: UserConfig = {
  // The Svelte inspector (alt-x) only runs inside the Vite DevTools dock
  devtools: { apply: "serve" },
  plugins: [
    svelteDevtools(),
    sveltekit({
      preprocess: vitePreprocess(),
      adapter: adapter({
        pages: "build",
        precompress: false,
        // Dynamic routes (sequences/projects/[name]) can't be enumerated at
        // build time - the project list only exists at runtime, long after
        // this frontend is built and bundled into the Rust binary. Serve a
        // SPA fallback for those instead of prerendering every possible
        // value; `src/web/files.rs::static_handler` already serves
        // `index.html` for any unmatched path, which is exactly this file.
        fallback: "index.html",
        strict: false,
      }),
    }),
    Icons({
      compiler: "svelte",
    }),
    tailwindcss(),
  ],
};

if (env["PROXY"]) {
  cfg["server"] = {
    proxy: {
      "/api": {
        target: env["PROXY"],
        changeOrigin: true,
      },
      "/rapidoc": {
        target: env["PROXY"],
        changeOrigin: true,
      },
    },
  };
}

export default defineConfig(cfg);
