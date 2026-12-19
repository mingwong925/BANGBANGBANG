import { createServer } from "node:http";
import { accessSync } from "node:fs";
import sirv from "sirv";
import { attachGame } from "./server.js";

accessSync("dist/index.html");
const server = createServer(sirv("dist",{etag:true}));
attachGame(server);
const host = process.env.HOST || "127.0.0.1";
const port = Number(process.env.PORT || 4173);
server.listen(port,host,()=>console.log(`荒野牌局 http://${host}:${server.address().port}`));
