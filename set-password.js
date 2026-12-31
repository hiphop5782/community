#!/usr/bin/env node
// 사이트 비밀번호 설정/변경.  사용법(PowerShell): $env:GALLERY_PASSWORD='새비번'; node set-password.js
// 비밀번호 자체는 어디에도 저장하지 않는다. lock.json 에는 공개키와, 비밀번호로 암호화한 개인키만 들어간다.
// 그래서 build.js 는 비밀번호를 몰라도 글을 잠글 수 있고, 푸는 건 비밀번호를 아는 사람만 된다.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const pw = process.env.GALLERY_PASSWORD;
if (!pw) {
  console.error("GALLERY_PASSWORD 환경변수에 비밀번호를 넣고 실행할 것");
  process.exit(1);
}
const ITER = 1000000;
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 3072,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "der" },
});
const salt = crypto.randomBytes(16);
const iv = crypto.randomBytes(12);
const c = crypto.createCipheriv("aes-256-gcm", crypto.pbkdf2Sync(pw, salt, ITER, 32, "sha256"), iv);
const priv = Buffer.concat([c.update(privateKey), c.final(), c.getAuthTag()]);
fs.writeFileSync(
  path.join(__dirname, "lock.json"),
  JSON.stringify({ iter: ITER, salt: salt.toString("base64"), iv: iv.toString("base64"), priv: priv.toString("base64"), pub: publicKey }, null, 1) + "\n"
);
console.log("lock.json 갱신됨. 커밋해서 푸시하면 새 비밀번호가 적용됨");
