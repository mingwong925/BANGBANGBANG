import { createServer } from "node:http";
import { accessSync } from "node:fs";
import sirv from "sirv";
import { attachGame } from "./server.js";

accessSync("dist/index.html");
const staticFiles = sirv("dist",{etag:true});
const server = createServer((req,res)=>{
  if (req.url==="/health") {
    res.writeHead(200,{"content-type":"text/plain"});
    res.end("ok");
    return;
  }
  staticFiles(req,res);
});
await attachGame(server);
const host = process.env.HOST || "127.0.0.1";
const port = Number(process.env.PORT || 4173);
server.listen(port,host,()=>console.log(`荒野牌局 http://${host}:${server.address().port}`));
