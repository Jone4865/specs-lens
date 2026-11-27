/**
 * CodeCityLiveFetch.ts — optional live refresh of a bundled snapshot from the public GitHub REST API.
 * Plain module (no @component).
 *
 * Owns: the unauthenticated GitHub calls for one snapshot range (repo, base...head), the snapshot's
 *   exclude / excludeSuffix rules, and the mapping to a RepoSnapshot of the same shape.
 *   Request budget per call: 1 compare + 1 tree + one per commit in the range (newest first, capped at
 *   LIVE_FETCH_MAX_COMMIT_LOOKUPS) — the unauthenticated limit is 60 requests / hour.
 * Expects: nothing wired; InternetModule comes from require(). Preview needs Device Type Override = SPECS 27.
 * Must not: touch the scene, print, time itself out (the caller owns the deadline), send tokens or any
 *   personal data (generic User-Agent only), or throw — every failure resolves to { ok: false, reason }.
 */
import { FileStatus, RepoFile, RepoSnapshot } from "./CodeCity/Data/RepoSnapshot";

/** Caller-side deadline for the whole fetch. */
export const LIVE_FETCH_TIMEOUT_SEC = 8;
/** Per-file last commit lookups: at most this many commits (newest first); older files fall back to the newest message. */
export const LIVE_FETCH_MAX_COMMIT_LOOKUPS = 10;

const API_ROOT = "https://api.github.com/repos/";
const REQUEST_HEADERS = {
  Accept: "application/vnd.github+json",
  "User-Agent": "code-city-lens",
};
/** Size guess for a deleted file the bundled snapshot does not know (bytes per deleted line). */
const BYTES_PER_LINE_GUESS = 40;

export interface LiveFetchResult {
  ok: boolean;
  snapshot: RepoSnapshot | null;
  /** Failure reason ('' on success). */
  reason: string;
  /** HTTP requests sent. */
  requests: number;
  /** Commits in the range / commits whose file lists were looked up. */
  commits: number;
  commitLookups: number;
}

interface RequestCounter {
  n: number;
}

let internetModule: InternetModule | null = null;

function internet(): InternetModule {
  if (!internetModule) {
    internetModule = require("LensStudio:InternetModule") as InternetModule;
  }
  return internetModule;
}

/** GET api.github.com/repos/<path> -> parsed JSON. Throws on a non-200 status (404, 403 rate limit...) or bad JSON. */
async function getJson(path: string, counter: RequestCounter): Promise<any> {
  counter.n++;
  const response = await internet().fetch(API_ROOT + path, { method: "GET", headers: REQUEST_HEADERS });
  if (response.status !== 200) {
    throw new Error("HTTP " + response.status);
  }
  const text = await response.text();
  return JSON.parse(text);
}

function firstLine(message: any): string {
  if (typeof message !== "string") {
    return "";
  }
  const nl = message.indexOf("\n");
  return (nl >= 0 ? message.substring(0, nl) : message).trim();
}

function isExcluded(path: string, snapshot: RepoSnapshot): boolean {
  const prefixes = snapshot.exclude || [];
  for (let i = 0; i < prefixes.length; i++) {
    if (path.indexOf(prefixes[i]) === 0) return true;
  }
  const suffixes = snapshot.excludeSuffix || [];
  for (let i = 0; i < suffixes.length; i++) {
    const s = suffixes[i];
    if (s.length > 0 && path.length >= s.length && path.substring(path.length - s.length) === s) return true;
  }
  return false;
}

/** GitHub compare status -> snapshot status (renamed counts as modified, copied as added). */
function mapStatus(status: string): FileStatus | null {
  switch (status) {
    case "added":
    case "copied":
      return "added";
    case "removed":
      return "deleted";
    case "modified":
    case "renamed":
    case "changed":
      return "modified";
    default:
      return null;
  }
}

function comparePaths(a: string, b: string): number {
  const la = a.toLowerCase();
  const lb = b.toLowerCase();
  if (la !== lb) return la < lb ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

function num(v: any): number {
  return typeof v === "number" && isFinite(v) ? v : 0;
}

/**
 * Fetches the live version of `bundled`'s range and returns it as a RepoSnapshot (same repo/base/head/
 * title/exclude rules). Never rejects.
 */
export async function fetchLiveSnapshot(bundled: RepoSnapshot): Promise<LiveFetchResult> {
  const counter: RequestCounter = { n: 0 };
  let commitCount = 0;
  let lookups = 0;
  try {
    const repo = bundled.repo;
    // 1. Changed files + commits of the range.
    const cmp = await getJson(repo + "/compare/" + bundled.base + "..." + bundled.head, counter);
    const cmpFiles: any[] = Array.isArray(cmp.files) ? cmp.files : [];
    const commits: any[] = Array.isArray(cmp.commits) ? cmp.commits : [];
    commitCount = commits.length;
    const complete = commits.length > 0 && num(cmp.total_commits) <= commits.length;
    const headSha = complete && typeof commits[commits.length - 1].sha === "string" ? commits[commits.length - 1].sha : bundled.head;
    const newestMessage = commits.length > 0 ? firstLine(commits[commits.length - 1].commit && commits[commits.length - 1].commit.message) : "";

    // 2. Full tree at head + per-commit file lists (newest first), in parallel.
    const newest = commits.slice(Math.max(0, commits.length - LIVE_FETCH_MAX_COMMIT_LOOKUPS)).reverse();
    lookups = newest.length;
    const treePromise = getJson(repo + "/git/trees/" + headSha + "?recursive=1", counter);
    const commitPromises = newest.map((c: any) =>
      getJson(repo + "/commits/" + c.sha, counter).then(
        (j: any) => j,
        () => null // one failed lookup only loses its messages (newest-message fallback)
      )
    );
    const tree = await treePromise;
    const details = await Promise.all(commitPromises);
    if (tree.truncated === true) {
      throw new Error("tree truncated");
    }

    // 3. Last commit message per path, newest commit wins.
    const lastCommitOf: { [path: string]: string } = {};
    for (let i = 0; i < details.length; i++) {
      const d = details[i];
      if (!d) continue;
      const msg = firstLine(d.commit && d.commit.message);
      const files: any[] = Array.isArray(d.files) ? d.files : [];
      for (let k = 0; k < files.length; k++) {
        const name = files[k].filename;
        if (typeof name === "string" && lastCommitOf[name] === undefined) lastCommitOf[name] = msg;
      }
    }

    // 4. Changed files.
    const bundledSize: { [path: string]: number } = {};
    for (let i = 0; i < bundled.files.length; i++) bundledSize[bundled.files[i].path] = bundled.files[i].size;
    const blobSize: { [path: string]: number } = {};
    const treeEntries: any[] = Array.isArray(tree.tree) ? tree.tree : [];
    for (let i = 0; i < treeEntries.length; i++) {
      const e = treeEntries[i];
      if (e && e.type === "blob" && typeof e.path === "string") blobSize[e.path] = num(e.size);
    }

    const out: RepoFile[] = [];
    const seen: { [path: string]: boolean } = {};
    for (let i = 0; i < cmpFiles.length; i++) {
      const f = cmpFiles[i];
      const path = f && f.filename;
      if (typeof path !== "string" || seen[path] || isExcluded(path, bundled)) continue;
      const status = mapStatus(f.status);
      if (!status) continue;
      const additions = num(f.additions);
      const deletions = num(f.deletions);
      // No patch and no changed lines on an added/modified file = binary (images, sounds...).
      const binary = (f.status === "added" || f.status === "modified") && !f.patch && num(f.changes) === 0;
      let size = blobSize[path];
      if (size === undefined) {
        size = bundledSize[path] !== undefined ? bundledSize[path] : Math.max(1, deletions * BYTES_PER_LINE_GUESS);
      }
      const file: RepoFile = {
        path: path,
        size: size,
        status: status,
        additions: binary ? 0 : additions,
        deletions: binary ? 0 : deletions,
        lastCommit: lastCommitOf[path] !== undefined ? lastCommitOf[path] : newestMessage,
      };
      if (binary) file.binary = true;
      out.push(file);
      seen[path] = true;
    }

    // 5. Unchanged files = every other blob at head.
    const paths = Object.keys(blobSize);
    for (let i = 0; i < paths.length; i++) {
      const path = paths[i];
      if (seen[path] || isExcluded(path, bundled)) continue;
      out.push({ path: path, size: blobSize[path], status: "unchanged", additions: 0, deletions: 0, lastCommit: "" });
      seen[path] = true;
    }
    if (out.length === 0) {
      throw new Error("no files after exclude rules");
    }
    out.sort((a, b) => comparePaths(a.path, b.path));

    const snapshot: RepoSnapshot = {
      repo: bundled.repo,
      base: bundled.base,
      head: bundled.head,
      title: bundled.title,
      exclude: bundled.exclude,
      excludeSuffix: bundled.excludeSuffix,
      files: out,
    };
    return { ok: true, snapshot: snapshot, reason: "", requests: counter.n, commits: commitCount, commitLookups: lookups };
  } catch (e) {
    const reason = e && (e as any).message ? String((e as any).message) : String(e);
    return { ok: false, snapshot: null, reason: reason, requests: counter.n, commits: commitCount, commitLookups: lookups };
  }
}
