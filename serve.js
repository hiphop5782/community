#!/usr/bin/env node
// 빌드 후 로컬 서버 실행: node serve.js  →  http://localhost:4173
// posts/ 가 바뀌면 자동으로 다시 빌드함
const http = require("http");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = __dirname;
const PORT = +process.env.PORT || 4173;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".gif": "image/gif", ".svg": "image/svg+xml", ".webp": "image/webp" };

function build() {
  try { execFileSync(process.execPath, [path.join(ROOT, "build.js")], { stdio: "inherit" }); } catch (e) {}
}
build();
let t;
fs.watch(path.join(ROOT, "posts"), () => { clearTimeout(t); t = setTimeout(build, 200); });

http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  const file = path.normalize(path.join(ROOT, url === "/" ? "index.html" : url));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end("404"); }
    res.writeHead(200, { "Content-Type": (TYPES[path.extname(file)] || "application/octet-stream") + "; charset=utf-8", "Cache-Control": "no-store" });
    res.end(data);
  });
}).listen(PORT, () => console.log(`http://localhost:${PORT}`));
