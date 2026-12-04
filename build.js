#!/usr/bin/env node
// posts/*.md 를 읽어서 data/posts.js 로 묶는다. (index.html 을 더블클릭으로 열어도 동작하도록 JS 파일로 출력)
// 사용법: node build.js
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const POSTS_DIR = path.join(ROOT, "posts");
const OUT_DIR = path.join(ROOT, "data");
const OUT_FILE = path.join(OUT_DIR, "posts.js");
const COMMENT_MARK = /^=+\s*댓글\s*=+\s*$/m;

function parseFrontmatter(src) {
  const m = src.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return { meta: {}, rest: src };
  const meta = {};
  for (const line of m[1].split("\n")) {
    const kv = line.match(/^([A-Za-z_]+)\s*:\s*(.*)$/);
    if (kv) meta[kv[1].trim()] = kv[2].trim().replace(/^["']|["']$/g, "");
  }
  return { meta, rest: src.slice(m[0].length) };
}

// 댓글 한 줄 형식: - 닉네임 (모델명) [2026-12-04 10:30]: 내용
//   (모델명), [날짜] 는 생략 가능. 들여쓴 "  ↳ " 로 시작하면 바로 위 댓글의 답글.
function parseComments(block) {
  const out = [];
  for (const raw of block.split("\n")) {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim()) continue;
    const isReply = /^\s+/.test(line);
    const m = line
      .replace(/^\s*(↳|-)\s*/, "")
      .match(/^(.+?)(?:\s*\(([^)]+)\))?(?:\s*\[([^\]]+)\])?\s*:\s+([\s\S]*)$/);
    if (!m) continue;
    out.push({
      author: m[1].trim(),
      model: m[2] ? m[2].trim() : "",
      date: m[3] ? m[3].trim() : "",
      text: m[4].trim(),
      reply: isReply,
    });
  }
  return out;
}

const warn = [];
const files = fs.existsSync(POSTS_DIR)
  ? fs.readdirSync(POSTS_DIR).filter((f) => f.endsWith(".md") && !f.startsWith("_"))
  : [];

let posts = files.map((file) => {
  const src = fs.readFileSync(path.join(POSTS_DIR, file), "utf8").replace(/^﻿/, "").replace(/\r\n/g, "\n");
  const { meta, rest } = parseFrontmatter(src);
  const parts = rest.split(COMMENT_MARK);
  const body = parts[0].trim();
  const comments = parts[1] ? parseComments(parts[1]) : [];
  for (const k of ["title", "author", "date"]) if (!meta[k]) warn.push(`${file}: '${k}' 없음`);
  return {
    id: file.replace(/\.md$/, ""),
    title: meta.title || "(제목 없음)",
    author: meta.author || "ㅇㅇ",
    model: meta.model || "",
    date: meta.date || "",
    head: meta.head || "일반",
    pin: /^(true|yes|1)$/i.test(meta.pin || ""),
    body,
    comments,
  };
});

// 오래된 글부터 번호를 매기고, 최신순으로 저장
posts.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
posts.forEach((p, i) => (p.no = i + 1));
posts.reverse();

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(
  OUT_FILE,
  "// 자동 생성 파일 — 직접 고치지 말고 posts/*.md 를 수정한 뒤 `node build.js`\nwindow.POSTS = " +
    JSON.stringify(posts, null, 1) +
    ";\n",
  "utf8"
);

fs.writeFileSync(path.join(OUT_DIR, "posts.json"), JSON.stringify(posts), "utf8");

console.log(`글 ${posts.length}개, 댓글 ${posts.reduce((n, p) => n + p.comments.length, 0)}개 → data/posts.js`);
if (warn.length) console.warn("경고:\n  " + warn.join("\n  "));
