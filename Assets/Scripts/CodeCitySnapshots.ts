/**
 * CodeCitySnapshots.ts — registry of bundled repository snapshots (id -> RepoSnapshot).
 *
 * Owns: the id -> snapshot table and the fallback rule.
 * Adding a snapshot (e.g. this lens's own repository range) = one import + one REGISTRY entry here only;
 * CodeCityMain selects it with its plain-string `snapshotId` @input.
 * Must not: touch the scene, mutate a snapshot.
 */
import { RepoSnapshot } from "./CodeCity/Data/RepoSnapshot";
import { SNAPSHOT_SLAB_OR_SKIP } from "./CodeCity/Data/SnapshotSlabOrSkip";
import { SNAPSHOT_SPECS_LENS_BUILD } from "./CodeCity/Data/SnapshotSpecsLensBuild";

/** Demo default: the range CLAD changed while building this lens (2a755fb -> 89aea87). */
export const DEFAULT_SNAPSHOT_ID = "specs-lens-build";

const REGISTRY: { [id: string]: RepoSnapshot } = {
  "specs-lens-build": SNAPSHOT_SPECS_LENS_BUILD,
  "slab-or-skip": SNAPSHOT_SLAB_OR_SKIP,
};

/** Returns the snapshot for `id`, falling back to the default (with a warning) for unknown ids. */
export function getSnapshot(id: string): RepoSnapshot {
  const found = REGISTRY[id];
  if (found) {
    return found;
  }
  print("CodeCitySnapshots: unknown snapshotId '" + id + "', falling back to '" + DEFAULT_SNAPSHOT_ID + "'.");
  return REGISTRY[DEFAULT_SNAPSHOT_ID];
}

/** The id that getSnapshot(id) actually resolves to. */
export function resolveSnapshotId(id: string): string {
  return REGISTRY[id] ? id : DEFAULT_SNAPSHOT_ID;
}

export function listSnapshotIds(): string[] {
  return Object.keys(REGISTRY);
}

/** Paths of every changed (status !== 'unchanged') file, in snapshot order. */
export function changedPathsOf(snapshot: RepoSnapshot): string[] {
  const out: string[] = [];
  for (let i = 0; i < snapshot.files.length; i++) {
    if (snapshot.files[i].status !== "unchanged") {
      out.push(snapshot.files[i].path);
    }
  }
  return out;
}
