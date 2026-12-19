import { defineConfig } from "vite";
import { attachGame } from "./server.js";

function setup({httpServer}) {
  attachGame(httpServer);
}

export default defineConfig({
  plugins:[{name:"western-table",configureServer:setup,configurePreviewServer:setup}]
});
