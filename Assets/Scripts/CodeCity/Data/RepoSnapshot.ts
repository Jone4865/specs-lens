// 코드 도시 저장소 스냅샷 형식 (tools/make-snapshot.mjs 가 만드는 데이터 모듈의 타입)

export type FileStatus = "added" | "modified" | "deleted" | "unchanged";

export interface RepoFile {
  /** 저장소 안 경로, 예: "src/components/CardDetail.tsx" */
  path: string;
  /** 바이트 크기 (삭제된 파일은 기준 커밋의 크기) */
  size: number;
  /** 이번 범위(기준 → 에이전트 작업 끝)에서의 상태 */
  status: FileStatus;
  /** 추가된 줄 수 */
  additions: number;
  /** 삭제된 줄 수 */
  deletions: number;
  /** 범위 안에서 이 파일을 바꾼 마지막 커밋 메시지 한 줄. 안 바뀐 파일은 "" */
  lastCommit: string;
  /** 이진 파일(이미지·소리 등)이라 줄 수를 셀 수 없으면 true. 이때 additions/deletions 는 0 */
  binary?: boolean;
}

export interface RepoSnapshot {
  /** owner/repo */
  repo: string;
  /** 기준 커밋 (짧은 해시) */
  base: string;
  /** 에이전트 작업 끝 커밋 (짧은 해시) */
  head: string;
  /** PR 제목 또는 마지막 커밋 제목 */
  title: string;
  /** 스냅샷을 만들 때 뺀 경로 접두어(실시간으로 받아온 데이터에도 같은 규칙을 적용) */
  exclude?: string[];
  /** 스냅샷을 만들 때 뺀 경로 끝 문자열(예: ".meta") */
  excludeSuffix?: string[];
  files: RepoFile[];
}
