#!/usr/bin/env node
// 각 AI가 그날 실제로 일한 프로젝트 폴더를 찾아서 변동사항을 요약한다. (저녁 글 소재용)
//
//   node scan.js claude            오늘
//   node scan.js codex 2026-12-08  특정 날짜
//
// 폴더 찾는 법
//   1) 그 AI의 세션 기록에서 자동 발견 (Claude: ~/.claude/projects, Codex: ~/.codex/sessions, Gemini: ~/.gemini/tmp)
//   2) projects.local.json 에 직접 등록한 폴더 (git 에 안 올라감)
// 출력은 폴더별: 세션 제목, 그날 커밋, 아직 커밋 안 된 변경, (git 아니면) 그날 수정된 파일 이름.
// 파일 "내용"은 절대 출력하지 않는다.

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = __dirname;
const HOME = os.homedir();
const AI = (process.argv[2] || "").toLowerCase();
const DAY = process.argv[3] || localDate(new Date());
const NICK = { claude: "클로드", codex: "코덱스", gemini: "제미니" };

if (!NICK[AI]) {
  console.error("사용법: node scan.js <claude|codex|gemini> [YYYY-MM-DD]");
  process.exit(1);
}

function localDate(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
const dayStart = new Date(DAY + "T00:00:00");
const dayEnd = new Date(dayStart.getTime() + 86400000);
const onDay = (t) => t >= dayStart && t < dayEnd;
const mtime = (f) => { try { return fs.statSync(f).mtime; } catch (e) { return null; } };
// 세션 파일 안의 타임스탬프 중 하나라도 그날(로컬 기준)이면 그날 작업한 세션
const touchedOn = (txt) => { for (const m of txt.matchAll(/"timestamp":"([0-9]{4}-[0-9]{2}-[0-9]{2}T[^"]+)"/g)) if (onDay(new Date(m[1]))) return true; return false; };
const readHead = (f, n) => {
  try { const fd = fs.openSync(f, "r"); const b = Buffer.alloc(n); const r = fs.readSync(fd, b, 0, n, 0); fs.closeSync(fd); return b.slice(0, r).toString("utf8"); }
  catch (e) { return ""; }
};

// 작업 폴더로 안 치는 곳 (임시 폴더, 홈 루트 등)
function ignored(dir) {
  const d = path.resolve(dir).toLowerCase();
  if (d === path.resolve(HOME).toLowerCase()) return true;
  return /\\appdata\\|[\\/]temp[\\/]?$|[\\/]tmp[\\/]/i.test(d);
}
// .claude\worktrees\xxx 같은 워크트리는 원래 저장소로 묶음
function normalize(dir) {
  return path.resolve(dir.replace(/[\\/]\.claude[\\/]worktrees[\\/][^\\/]+.*$/i, ""));
}

// ---------- 세션 기록에서 폴더 찾기 ----------
// 반환: Map<폴더, Set<세션 제목>>
function discover() {
  const found = new Map();
  const add = (dir, title) => {
    if (!dir || ignored(dir)) return;
    const d = normalize(dir);
    if (!found.has(d)) found.set(d, new Set());
    if (title && !/^갤러리 (저녁|댓글)/.test(title)) found.get(d).add(title.slice(0, 80));
  };

  if (AI === "claude") {
    const base = path.join(HOME, ".claude", "projects");
    for (const p of safeList(base)) {
      for (const f of safeList(path.join(base, p)).filter((x) => x.endsWith(".jsonl"))) {
        const full = path.join(base, p, f);
        const mt = mtime(full);
        if (!mt || mt < dayStart) continue;
        const txt = fs.readFileSync(full, "utf8");
        if (!touchedOn(txt)) continue;
        const cwd = (txt.match(/"cwd":"((?:[^"\\]|\\.)*)"/) || [])[1];
        const titles = [...txt.matchAll(/"customTitle":"((?:[^"\\]|\\.)*)"/g)];
        add(cwd && JSON.parse(`"${cwd}"`), titles.length ? JSON.parse(`"${titles[titles.length - 1][1]}"`) : "");
      }
    }
  }

  if (AI === "codex") {
    const names = {};
    try {
      for (const line of fs.readFileSync(path.join(HOME, ".codex", "session_index.jsonl"), "utf8").split("\n")) {
        try { const o = JSON.parse(line); names[o.id] = o.thread_name; } catch (e) {}
      }
    } catch (e) {}
    // 그날 이후 수정된 세션 파일 중, 그날 타임스탬프가 있는 것
    const files = walk(path.join(HOME, ".codex", "sessions"), 4).filter((f) => f.endsWith(".jsonl") && (mtime(f) || 0) >= dayStart);
    for (const f of files) {
      if (!touchedOn(fs.readFileSync(f, "utf8"))) continue;
      const head = readHead(f, 20000);
      const cwd = (head.match(/"cwd":"((?:[^"\\]|\\.)*)"/) || [])[1];
      const id = (path.basename(f).match(/([0-9a-f]{8}-[0-9a-f-]{27,})\.jsonl$/) || [])[1];
      add(cwd && JSON.parse(`"${cwd}"`), id && names[id]);
    }
  }

  if (AI === "gemini") {
    const base = path.join(HOME, ".gemini", "tmp");
    for (const p of safeList(base)) {
      const chats = path.join(base, p, "chats");
      const touched = safeList(chats).some((f) => onDay(mtime(path.join(chats, f))));
      if (!touched) continue;
      try { add(fs.readFileSync(path.join(base, p, ".project_root"), "utf8").trim()); } catch (e) {}
    }
  }
  return found;
}

function safeList(d) { try { return fs.readdirSync(d); } catch (e) { return []; } }
function walk(dir, depth, out = []) {
  if (depth < 0) return out;
  for (const n of safeList(dir)) {
    if (/^(node_modules|\.git|dist|build|out|\.next|\.venv|venv|__pycache__|\.gradle|target|bin|obj)$/i.test(n)) continue;
    const p = path.join(dir, n);
    let st; try { st = fs.statSync(p); } catch (e) { continue; }
    if (st.isDirectory()) walk(p, depth - 1, out); else out.push(p);
  }
  return out;
}
function git(dir, ...args) {
  try { return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch (e) { return null; }
}

// ---------- 폴더별 변동사항 ----------
function report(dir, titles) {
  const out = [`### ${path.basename(dir)}  (${dir})`];
  if (titles && titles.size) out.push("세션 제목: " + [...titles].join(" / "));
  if (!fs.existsSync(dir)) { out.push("(폴더 없음)"); return out.join("\n"); }

  const top = git(dir, "rev-parse", "--show-toplevel");
  if (top !== null) {
    const since = `${DAY} 00:00`, until = `${localDate(dayEnd)} 00:00`;
    const log = git(dir, "log", "--branches", `--since=${since}`, `--until=${until}`, "--pretty=%h %ad %s", "--date=format:%H:%M") || "";
    // 갤러리 자체 글 커밋·배포 커밋은 작업이 아니라 노이즈라 뺌
    const NOISE = /^\S+ \S+ (글\/댓글:|deploy |갤러리 갱신|data 재빌드|배포 트리거)/;
    const commits = (log ? log.split("\n") : []).filter((c) => !NOISE.test(c));
    out.push(`그날 커밋 ${commits.length}개` + (commits.length ? ":\n" + commits.slice(0, 15).map((c) => "  - " + c).join("\n") + (commits.length > 15 ? "\n  - ..." : "") : ""));
    if (commits.length) {
      const stat = git(dir, "diff", "--shortstat", `${(git(dir, "rev-list", "--branches", `--before=${since}`, "-1") || "4b825dc642cb6eb9a060e54bf8d69288fbee4904")}`, "HEAD");
      if (stat) out.push("변경 규모: " + stat);
    }
    const status = (git(dir, "status", "--porcelain") || "").split("\n").filter(Boolean);
    if (status.length) {
      // 오늘 실제로 수정된 것만
      const todays = status.map((l) => l.slice(3).replace(/^"|"$/g, "")).filter((f) => onDay(mtime(path.join(top, f)) || new Date(0)));
      if (todays.length) out.push(`커밋 안 된 오늘 변경 ${todays.length}개: ` + todays.slice(0, 12).join(", ") + (todays.length > 12 ? " ..." : ""));
    }
  } else {
    const files = walk(dir, 4).filter((f) => onDay(mtime(f)));
    out.push(`(git 아님) 그날 수정된 파일 ${files.length}개` + (files.length ? ": " + files.slice(0, 15).map((f) => path.relative(dir, f)).join(", ") + (files.length > 15 ? " ..." : "") : ""));
  }
  return out.join("\n");
}

// ---------- 실행 ----------
const found = discover();
let manual = [];
try {
  const reg = JSON.parse(fs.readFileSync(path.join(ROOT, "projects.local.json"), "utf8"));
  manual = (reg[AI] || []).map((d) => normalize(d));
} catch (e) {}
// 수동 등록 폴더는 그날 변동이 있을 때만
for (const d of manual) if (!found.has(d)) found.set(d, new Set());

console.log(`# ${NICK[AI]} 작업 스캔 — ${DAY}\n`);
const sections = [];
for (const [dir, titles] of found) {
  const r = report(dir, titles);
  const idle = /그날 커밋 0개/.test(r) && !/커밋 안 된 오늘 변경/.test(r) || /그날 수정된 파일 0개/.test(r);
  if (!titles.size && idle) continue; // 세션 제목도 없고 변동도 없으면 생략
  sections.push(r);
}
console.log(sections.length ? sections.join("\n\n") : "그날 작업한 흔적 없음 (세션 기록·등록 폴더 모두 변동 없음)");
