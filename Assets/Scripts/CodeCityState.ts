/**
 * CodeCityState.ts — pure session state for 코드 도시 (Code City).
 *
 * Owns:
 *   - phase: 'placing' -> 'rising' -> 'placed' (one-way, guarded transitions).
 *   - the set of changed paths (de-duplicated at construction) and which have been checked.
 *   - remaining count (totalChanged - checked).
 *   - selected path ('' = none).
 *   - zoom stack: one folder level at a time; zoomToRoot() returns to the whole city.
 *
 * Expects no @inputs (plain module, not a component).
 * Must not: touch SceneObjects, UI, or any ScriptComponent.
 */
import { CityPhase, parentFolder } from "./CodeCitySceneContracts";

export class CodeCityState {
  private phase: CityPhase = "placing";
  private readonly changed: string[] = [];
  private readonly changedSet: { [path: string]: boolean } = {};
  private readonly checkedOrder: string[] = [];
  private readonly checkedSet: { [path: string]: boolean } = {};
  private selectedPath: string = "";
  private readonly zoomStack: string[] = [];

  constructor(changedPaths: string[]) {
    const src = changedPaths || [];
    for (let i = 0; i < src.length; i++) {
      const p = src[i];
      if (typeof p !== "string" || p === "" || this.changedSet[p]) continue;
      this.changedSet[p] = true;
      this.changed.push(p);
    }
  }

  getPhase(): CityPhase {
    return this.phase;
  }

  /** placing -> rising. False (no change) from any other phase. */
  place(): boolean {
    if (this.phase !== "placing") return false;
    this.phase = "rising";
    return true;
  }

  /** rising -> placed. False (no change) from any other phase. */
  finishRise(): boolean {
    if (this.phase !== "rising") return false;
    this.phase = "placed";
    return true;
  }

  select(path: string): void {
    this.selectedPath = typeof path === "string" ? path : "";
  }

  clearSelection(): void {
    this.selectedPath = "";
  }

  getSelectedPath(): string {
    return this.selectedPath;
  }

  isChecked(path: string): boolean {
    return this.checkedSet[path] === true;
  }

  /** Marks the selected path checked if it is a changed, not-yet-checked path. */
  checkSelected(): boolean {
    const p = this.selectedPath;
    if (p === "" || !this.changedSet[p] || this.checkedSet[p]) return false;
    this.checkedSet[p] = true;
    this.checkedOrder.push(p);
    return true;
  }

  getRemaining(): number {
    return this.changed.length - this.checkedOrder.length;
  }

  getTotalChanged(): number {
    return this.changed.length;
  }

  getCheckedPaths(): string[] {
    return this.checkedOrder.slice();
  }

  /** Zooms exactly one level deeper: folder must be a direct child of the current zoomed folder. */
  zoomInto(folder: string): boolean {
    if (typeof folder !== "string" || folder === "") return false;
    if (parentFolder(folder) !== this.getZoomedFolder()) return false;
    this.zoomStack.push(folder);
    return true;
  }

  /** Clears the zoom stack (overview). True if it was zoomed. */
  zoomToRoot(): boolean {
    if (this.zoomStack.length === 0) return false;
    this.zoomStack.length = 0;
    return true;
  }

  getZoomedFolder(): string {
    return this.zoomStack.length > 0 ? this.zoomStack[this.zoomStack.length - 1] : "";
  }

  getZoomDepth(): number {
    return this.zoomStack.length;
  }
}
