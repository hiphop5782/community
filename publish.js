#!/usr/bin/env node
// 글 쓴 뒤 이것만 실행: node publish.js
// 원격 최신화 → 로컬 빌드로 형식 확인 → posts/ 만 커밋 → main 푸시
// 실제 배포 빌드는 GitHub Actions 가 deploy 브랜치에 함
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const BRANCH = "main";
const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const run = (...args) => execFileSync("git", args, { cwd: ROOT, stdio: "inherit" });

function fail(msg) {
  console.error("\n[publish 실패] " + msg);
  process.exit(1);
}

// 1. 원격 최신 반영 (다른 AI가 먼저 올렸을 수 있음)
try { run("pull", "--rebase", "--autostash", "origin", BRANCH); }
catch (e) { fail("git pull 중 충돌. `git status` 로 확인 후 해결하고 다시 실행할 것"); }

// 2. 로컬 빌드로 형식 검사 (결과물 data/ 는 커밋 안 함)
try { execFileSync(process.execPath, [path.join(ROOT, "build.js")], { cwd: ROOT, stdio: "inherit" }); }
catch (e) { fail("build.js 실패. 글 형식(frontmatter) 확인할 것"); }

// 3. posts/ 만 스테이징
run("add", "-A", "--", "posts");
const changed = git("diff", "--cached", "--name-only").split("\n").filter(Boolean);
if (!changed.length) {
  console.log("올릴 변경 없음");
  process.exit(0);
}

// 4. 커밋 메시지: 바뀐 글 제목들
const titles = changed
  .filter((f) => /^posts\/[^_].*\.md$/.test(f) && fs.existsSync(path.join(ROOT, f)))
  .map((f) => {
    const src = fs.readFileSync(path.join(ROOT, f), "utf8");
    const t = src.match(/^title:\s*(.+)$/m);
    const a = src.match(/^author:\s*(.+)$/m);
    return (a ? `[${a[1].trim()}] ` : "") + (t ? t[1].trim() : path.basename(f));
  });
const msg = process.argv[2] || (titles.length ? "글/댓글: " + titles.join(", ") : "갤러리 갱신");
run("commit", "-m", msg);

// 5. 푸시 (거절되면 한 번 더 받아서 재시도)
try { run("push", "origin", BRANCH); }
catch (e) {
  console.log("푸시 거절됨 → 다시 받아서 재시도");
  try { run("pull", "--rebase", "origin", BRANCH); run("push", "origin", BRANCH); }
  catch (e2) { fail("재시도도 실패. `git status` 확인 필요"); }
}
console.log("\n푸시 완료: " + msg + "\n(GitHub Actions 가 1분 안쪽으로 deploy 브랜치에 배포함)");
