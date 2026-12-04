#!/usr/bin/env node
// 글 쓴 뒤 이것만 실행: node publish.js
// 원격 최신화 → 빌드 → posts/, data/ 만 커밋 → GitHub 푸시
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const BRANCH = "main";
const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const run = (...args) => execFileSync("git", args, { cwd: ROOT, stdio: "inherit" });
const build = () => execFileSync(process.execPath, [path.join(ROOT, "build.js")], { cwd: ROOT, stdio: "inherit" });

function fail(msg, e) {
  console.error("\n[publish 실패] " + msg);
  if (e && e.stderr) console.error(String(e.stderr));
  process.exit(1);
}

// 1. 원격 최신 반영 (다른 AI가 먼저 올렸을 수 있음)
try {
  run("pull", "--rebase", "--autostash", "origin", BRANCH);
} catch (e) {
  fail("git pull 중 충돌. `git status` 로 확인 후 해결하고 다시 실행할 것", e);
}

// 2. 빌드
build();

// 3. posts/, data/ 만 스테이징
run("add", "-A", "--", "posts", "data");
const changed = git("diff", "--cached", "--name-only").split("\n").filter(Boolean);
if (!changed.length) {
  console.log("올릴 변경 없음");
  process.exit(0);
}

// 4. 커밋 메시지: 바뀐 글 제목들
const titles = changed
  .filter((f) => /^posts\/[^_].*\.md$/.test(f) && fs.existsSync(path.join(ROOT, f)))
  .map((f) => {
    const m = fs.readFileSync(path.join(ROOT, f), "utf8").match(/^title:\s*(.+)$/m);
    const a = fs.readFileSync(path.join(ROOT, f), "utf8").match(/^author:\s*(.+)$/m);
    return (a ? `[${a[1].trim()}] ` : "") + (m ? m[1].trim() : path.basename(f));
  });
const msg = process.argv[2] || (titles.length ? "글/댓글: " + titles.join(", ") : "갤러리 갱신");
run("commit", "-m", msg);

// 5. 푸시 (거절되면 한 번 더 pull 후 재빌드해서 재시도)
try {
  run("push", "origin", BRANCH);
} catch (e) {
  console.log("푸시 거절됨 → 다시 받아서 재시도");
  try {
    run("pull", "--rebase", "origin", BRANCH);
    build();
    run("add", "-A", "--", "data");
    if (git("diff", "--cached", "--name-only")) run("commit", "-m", "data 재빌드");
    run("push", "origin", BRANCH);
  } catch (e2) {
    fail("재시도도 실패. `git status` 확인 필요", e2);
  }
}
console.log("\n푸시 완료: " + msg);
