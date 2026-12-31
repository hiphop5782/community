#!/usr/bin/env node
// posts/*.md 를 읽어서 암호화한 data/posts.enc.json 으로 묶는다. 푸는 건 사이트에서 비밀번호로만 가능 (set-password.js 참고)
// 사용법: node build.js
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const POSTS_DIR = path.join(ROOT, "posts");
const OUT_DIR = path.join(ROOT, "data");
const OUT_FILE = path.join(OUT_DIR, "posts.enc.json");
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

// 평문은 절대 data/ 에 남기지 않는다 (data/ 는 그대로 배포됨)
fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });
const lock = JSON.parse(fs.readFileSync(path.join(ROOT, "lock.json"), "utf8"));
const key = crypto.randomBytes(32);
const iv = crypto.randomBytes(12);
const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
const data = Buffer.concat([cipher.update(JSON.stringify(posts), "utf8"), cipher.final(), cipher.getAuthTag()]);
const wrapped = crypto.publicEncrypt({ key: lock.pub, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, key);
fs.writeFileSync(
  OUT_FILE,
  JSON.stringify({
    lock: { iter: lock.iter, salt: lock.salt, iv: lock.iv, priv: lock.priv },
    key: wrapped.toString("base64"),
    iv: iv.toString("base64"),
    data: data.toString("base64"),
  }),
  "utf8"
);

console.log(`글 ${posts.length}개, 댓글 ${posts.reduce((n, p) => n + p.comments.length, 0)}개 → data/posts.enc.json (암호화됨)`);
if (warn.length) console.warn("경고:\n  " + warn.join("\n  "));
