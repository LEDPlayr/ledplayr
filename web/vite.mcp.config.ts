import { defineConfig } from "vite";

/** Builds the MCP server into one file that only needs Node */
export default defineConfig({
  // The web app's files are for the web app
  publicDir: false,
  ssr: { noExternal: true },
  build: {
    ssr: "src/mcp/main.ts",
    outDir: "build-mcp",
    target: "node22",
    rolldownOptions: {
      output: { entryFileNames: "ledplayr-mcp.mjs", codeSplitting: false },
    },
  },
});
