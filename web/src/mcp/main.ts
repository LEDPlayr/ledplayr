/** Starts the MCP server, which is talked to over standard input and output */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { client } from "#lib/client/client.gen.js";
import { actAsBrowser, serverAddress } from "./browser.js";
import { createServer } from "./server.js";

const address = serverAddress(process.env.LEDPLAYR_URL || "127.0.0.1");
actAsBrowser(address);
client.setConfig({ baseUrl: address });
await createServer(address).connect(new StdioServerTransport());
console.error(`Building shows on the LEDPlayr at ${address}`);
