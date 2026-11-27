#!/usr/bin/env node
// 코드 도시 스냅샷 생성기 (렌즈 밖에서 노트북으로 실행)
//
// git 저장소의 두 커밋(기준 → 에이전트 작업 끝) 사이 변경을 읽어
// 렌즈가 그대로 불러 쓰는 TypeScript 데이터 모듈을 만든다.
//
// 사용법:
//   node tools/make-snapshot.mjs --repo-dir <git 폴더> --base <커밋> --head <커밋> \
//     --name <owner/repo> --export <상수 이름> --out <출력 .ts 경로> [--title "제목"] \
//     [--exclude <경로 접두어>]... [--exclude-suffix <끝 문자열>]...
//
// 예:
//   node tools/make-snapshot.mjs --repo-dir ../slab-or-skip --base b70a637 --head 28d36d0 \
//     --name Jone4865/slab-or-skip --export SNAPSHOT_SLAB_OR_SKIP \
//     --out Assets/Scripts/CodeCity/Data/SnapshotSlabOrSkip.ts

import { execFileSync } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

function parseArgs(argv) {
  const out = { exclude: [], "exclude-suffix": [] };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!key.startsWith("--")) continue;
    const name = key.slice(2);
    const value = argv[i + 1];
    i++;
    if (name === "exclude" || name === "exclude-suffix") out[name].push(value);
    else out[name] = value;
  }
  for (const req of ["repo-dir", "base", "head", "name", "export", "out"]) {
    if (!out[req]) {
      console.error(`--${req} 가 필요합니다`);
      process.exit(1);
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const repoDir = resolve(args["repo-dir"]);

function git(...gitArgs) {
  return execFileSync("git", ["-C", repoDir, ...gitArgs], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
}

const base = git("rev-parse", "--short", args.base).trim();
const head = git("rev-parse", "--short", args.head).trim();
const title = args.title ?? git("log", "-1", "--format=%s", head).trim();

const excluded = (path) =>
  args.exclude.some((prefix) => path.startsWith(prefix)) ||
  args["exclude-suffix"].some((suffix) => path.endsWith(suffix));

// 머리 커밋의 파일 목록과 크기(바이트)
const files = new Map();
for (const line of git("ls-tree", "-r", "-l", head).split("\n")) {
  if (!line.trim()) continue;
  // <mode> <type> <object> <size>\t<path>
  const [meta, path] = line.split("\t");
  const parts = meta.trim().split(/\s+/);
  if (parts[1] !== "blob" || excluded(path)) continue;
  const size = parts[3] === "-" ? 0 : Number(parts[3]);
  files.set(path, {
    path,
    size,
    status: "unchanged",
    additions: 0,
    deletions: 0,
    lastCommit: "",
  });
}

// 범위 안 변경 상태
for (const line of git("diff", "--no-renames", "--name-status", base, head).split("\n")) {
  if (!line.trim()) continue;
  const [code, path] = line.split("\t");
  if (excluded(path)) continue;
  const status = code.startsWith("A") ? "added" : code.startsWith("D") ? "deleted" : "modified";
  if (!files.has(path)) {
    // 삭제된 파일은 기준 커밋의 크기로 남겨 둔다
    let size = 0;
    try {
      size = Number(git("cat-file", "-s", `${base}:${path}`).trim());
    } catch {}
    files.set(path, { path, size, status, additions: 0, deletions: 0, lastCommit: "" });
  } else {
    files.get(path).status = status;
  }
}

// 추가·삭제 줄 수 (이진 파일은 "-" → 0)
for (const line of git("diff", "--no-renames", "--numstat", base, head).split("\n")) {
  if (!line.trim()) continue;
  const [add, del, path] = line.split("\t");
  const file = files.get(path);
  if (!file) continue;
  file.additions = add === "-" ? 0 : Number(add);
  file.deletions = del === "-" ? 0 : Number(del);
  if (add === "-" || del === "-") file.binary = true;
}

// 바뀐 파일마다 범위 안 마지막 커밋 메시지 한 줄
for (const file of files.values()) {
  if (file.status === "unchanged") continue;
  file.lastCommit = git("log", "-1", "--format=%s", `${base}..${head}`, "--", file.path).trim();
}

const list = [...files.values()].sort((a, b) => a.path.localeCompare(b.path));
const changed = list.filter((f) => f.status !== "unchanged").length;

const snapshot = {
  repo: args.name,
  base,
  head,
  title,
  ...(args.exclude.length ? { exclude: args.exclude } : {}),
  ...(args["exclude-suffix"].length ? { excludeSuffix: args["exclude-suffix"] } : {}),
  files: list,
};

const body = `// 자동 생성 파일: tools/make-snapshot.mjs 로 다시 만드세요. 손으로 고치지 마세요.
// 범위 ${base} → ${head}, 파일 ${list.length}개 중 바뀐 파일 ${changed}개
import { RepoSnapshot } from "./RepoSnapshot";

export const ${args.export}: RepoSnapshot = ${JSON.stringify(snapshot, null, 2)};
`;

const outPath = resolve(args.out);
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, body);
console.log(`스냅샷을 썼습니다: ${outPath} (파일 ${list.length}개, 바뀐 파일 ${changed}개)`);
