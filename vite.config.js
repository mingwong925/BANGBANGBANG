import { defineConfig } from "vite";
import { attachGame } from "./server.js";

async function setup({httpServer}) {
  await attachGame(httpServer);
}

export default defineConfig({
  plugins:[{name:"western-table",configureServer:setup,configurePreviewServer:setup}]
});
