/**
 * CodeCityMain.ts — entry component of 코드 도시 (Code City), on the authored SceneObject `CodeCity`.
 *
 * Owns:
 *   - The orchestration table: in OnStartEvent (every child component has awoken by then)
 *     standIns.build -> placement.begin -> cityView.build -> HUD/card reset -> event routing.
 *   - Routing view events (desk/ghost drop, building pinch, district pinch, folder-tab press, card
 *     pinch, card confirm, overview) into CodeCityState and pushing results to the views, UI modules
 *     and audio. Folder tabs (plateHud.setDistrictTabs) mirror the current view's zoomable districts:
 *     hidden ([]) while placing / rising, refreshed after the rise and on every zoom / overview.
 *   - Card flow: pinch a changed building -> card opens above it; pinch the same building again or the
 *     card body -> card folds (selection cleared); pinch another changed building -> card moves there.
 *     Only the card's 확인하기 button (infoCard.onConfirmPressed) marks the file checked, then folds.
 *   - The single readable test surface: getState() and getBuildingInfo(path).
 *   - Optional live data (liveFetch, default OFF): the city is always built from the bundled snapshot
 *     first; CodeCityLiveFetch then refreshes it from the public GitHub API in the background. The
 *     result is swapped in (relayout + rebuild exactly as at start) ONLY while the plate is still being
 *     placed; afterwards, or on any failure / 8 s timeout, the bundled data stays (one print line).
 *
 * Expects @inputs (wired by bootstrap): standIns, placement, cityView, audio (optional),
 * infoCard, plateHud, opaqueMaterial, translucentMaterial; plus layout settings.
 *
 * Must not: create Text or UIKit components (UI lives in *UI.ts), build geometry itself,
 * or touch any sibling component inside onAwake (siblings may not have awoken yet).
 *
 * size reason: ~15 Inspector inputs with hints, the two test-surface getters and the live-data swap;
 * the logic itself is a short orchestration table — every subsystem lives in its own module.
 */
import { RepoFile, RepoSnapshot } from "./CodeCity/Data/RepoSnapshot";
import { CodeCityAudio } from "./CodeCityAudio";
import { CodeCityCityView } from "./CodeCityCityView";
import { initGeometry } from "./CodeCityGeometry";
import { CodeCityInfoCardData, CodeCityInfoCardUI } from "./CodeCityInfoCardUI";
import { computeCityLayout } from "./CodeCityLayout";
import { LIVE_FETCH_TIMEOUT_SEC, LiveFetchResult, fetchLiveSnapshot } from "./CodeCityLiveFetch";
import { CodeCityPlacementController } from "./CodeCityPlacementController";
import { CodeCityPlateHudUI } from "./CodeCityPlateHudUI";
import {
  BuildingInfo,
  CARD_SIZE_CM,
  CityStateSnapshot,
  DataSource,
  DEFAULT_LAYOUT_CONFIG,
  LiveFetchStatus,
  LayoutConfig,
  LayoutResult,
  fileNameOf,
} from "./CodeCitySceneContracts";
import { changedPathsOf, getSnapshot, resolveSnapshotId } from "./CodeCitySnapshots";
import { CodeCityStandIns } from "./CodeCityStandIns";
import { CodeCityState } from "./CodeCityState";
import { PublicApi } from "InteractionKit.lspkg/Utils/Event";

/** One folder tab on the HUD tab row (ui contract). */
interface DistrictTab {
  folder: string;
  label: string;
}

/**
 * Folder-tab surface of CodeCityPlateHudUI (ui contract). Typed structurally and resolved at runtime,
 * so a HUD build without the tab row still compiles and runs (tabs simply absent).
 */
interface DistrictTabsHud {
  setDistrictTabs(tabs: DistrictTab[], plateSideCm: number, citySide: string): void;
  readonly onDistrictTabPressed: PublicApi<string>;
  getDistrictTabFolders(): string[];
}

/** Flip to true to wireframe every collider (takes effect on preview restart). */
const DEBUG_COLLIDERS = false;
/** Unchanged buildings are this fraction of the log height (in-code constant since liveFetch took its Inspector slot). */
const UNCHANGED_HEIGHT_SCALE = 0.6;

@component
export class CodeCityMain extends BaseScriptComponent {
  // ----- References (wired by bootstrap) -----
  @input
  @hint("CodeCityStandIns on CodeCity/DeskRoot")
  standIns: CodeCityStandIns;

  @input
  @hint("CodeCityPlacementController on CodeCity/DeskRoot/CityAnchor")
  placement: CodeCityPlacementController;

  @input
  @hint("CodeCityCityView on CodeCity/DeskRoot/CityAnchor/City")
  cityView: CodeCityCityView;

  @input
  @allowUndefined
  @hint("CodeCityAudio on CodeCity/Audio (optional: silent when unwired)")
  audio: CodeCityAudio;

  @input
  @hint("CodeCityInfoCardUI on CodeCity/DeskRoot/CityAnchor/CityUI")
  infoCard: CodeCityInfoCardUI;

  @input
  @hint("CodeCityPlateHudUI on CodeCity/DeskRoot/CityAnchor/CityUI")
  plateHud: CodeCityPlateHudUI;

  @input
  @hint("Assets/Materials/CodeCityUnlitOpaque (Unlit, white)")
  opaqueMaterial: Material;

  @input
  @hint("Assets/Materials/CodeCityUnlitTranslucent (Unlit, Normal blend, depth write off)")
  translucentMaterial: Material;

  // ----- Settings -----
  @input
  @hint("Bundled snapshot id (see CodeCitySnapshots.ts)")
  snapshotId: string = "specs-lens-build";

  @input
  @widget(new SliderWidget(3, 6, 0.1))
  @hint("Footprint of a changed building (cm, never below 3)")
  changedFootprintCm: number = 3.2;

  @input
  @hint("Smallest plate side (cm)")
  minPlateSideCm: number = 20;

  @input
  @hint("Largest plate side (cm)")
  maxPlateSideCm: number = 35;

  @input
  @hint("Building height range min/max (cm)")
  heightRangeCm: vec2 = new vec2(1, 12);

  @input
  @hint("Also fetch this range live from the public GitHub API and swap it in if it arrives before the plate is placed (off = bundled snapshot only)")
  liveFetch: boolean = false;

  /** Dev-only collider wireframe toggle (Hard Rule 6.7). In-code constant, not an Inspector knob (exposure cap). */
  private readonly debugColliders: boolean = DEBUG_COLLIDERS;

  // ----- Runtime state -----
  private started = false;
  /** True only while the info card is shown for state.getSelectedPath(). */
  private cardOpen = false;
  /** Path + getTime() of the last fold caused by a card-body pinch (same-frame confirm grace). */
  private lastBodyFoldPath = "";
  private lastBodyFoldTime = -1;
  private snapshot: RepoSnapshot | null = null;
  private resolvedSnapshotId = "";
  private layoutConfig: LayoutConfig = DEFAULT_LAYOUT_CONFIG;
  private rootLayout: LayoutResult | null = null;
  private state: CodeCityState | null = null;
  private filesByPath: { [path: string]: RepoFile } = {};
  private dataSource: DataSource = "snapshot";
  private liveFetchStatus: LiveFetchStatus = "off";

  onAwake(): void {
    if (!this.validateInputs()) {
      return;
    }
    initGeometry(this.opaqueMaterial, this.translucentMaterial);
    // Every cross-component call waits for OnStartEvent: sibling components have not awoken yet.
    this.createEvent("OnStartEvent").bind(() => this.onStart());
  }

  // ---------------------------------------------------------------------------
  // Test surface
  // ---------------------------------------------------------------------------

  getState(): CityStateSnapshot {
    const st = this.state;
    return {
      phase: st ? st.getPhase() : "placing",
      snapshotId: this.resolvedSnapshotId !== "" ? this.resolvedSnapshotId : this.snapshotId,
      totalChanged: st ? st.getTotalChanged() : 0,
      remaining: st ? st.getRemaining() : 0,
      checkedPaths: st ? st.getCheckedPaths() : [],
      selectedPath: st ? st.getSelectedPath() : "",
      cardOpen: this.cardOpen,
      zoomedFolder: st ? st.getZoomedFolder() : "",
      zoomDepth: st ? st.getZoomDepth() : 0,
      plateSideCm: this.rootLayout ? this.rootLayout.plateSideCm : 0,
      citySide: this.started ? this.placement.getCitySide() : "left",
      laptopScreenClear: this.started ? this.placement.isLaptopScreenClear() : true,
      dataSource: this.dataSource,
      liveFetchStatus: this.liveFetchStatus,
    };
  }

  getBuildingInfo(path: string): BuildingInfo | null {
    if (!this.started || !this.state) {
      return null;
    }
    const v = this.cityView.getBuildingVisualInfo(path);
    if (!v) {
      return null;
    }
    return {
      changed: v.changed,
      interactive: v.interactive,
      checked: this.state.isChecked(path),
      markerVisible: v.markerVisible,
      visible: v.visible,
      brightness: v.brightness,
      heightCm: v.heightCm,
      footprintCm: v.footprintCm,
    };
  }

  // ---------------------------------------------------------------------------
  // Startup
  // ---------------------------------------------------------------------------

  private validateInputs(): boolean {
    const missing: string[] = [];
    if (this.isMissing(this.standIns)) missing.push("standIns");
    if (this.isMissing(this.placement)) missing.push("placement");
    if (this.isMissing(this.cityView)) missing.push("cityView");
    if (this.isMissing(this.infoCard)) missing.push("infoCard");
    if (this.isMissing(this.plateHud)) missing.push("plateHud");
    if (this.isMissing(this.opaqueMaterial)) missing.push("opaqueMaterial");
    if (this.isMissing(this.translucentMaterial)) missing.push("translucentMaterial");
    if (missing.length > 0) {
      print("CodeCityMain: required @input not wired: " + missing.join(", ") + " — check the bootstrap wiring.");
      return false;
    }
    if (this.isMissing(this.audio)) {
      print("CodeCityMain: audio not wired — running silent.");
    }
    return true;
  }

  private isMissing(ref: any): boolean {
    return ref === undefined || ref === null || isNull(ref);
  }

  /** Sets the data set: snapshot, path index, root layout and a fresh review state. */
  private loadData(snapshot: RepoSnapshot): void {
    this.snapshot = snapshot;
    this.filesByPath = {};
    for (let i = 0; i < snapshot.files.length; i++) {
      this.filesByPath[snapshot.files[i].path] = snapshot.files[i];
    }
    this.rootLayout = computeCityLayout(snapshot, "", this.layoutConfig);
    this.state = new CodeCityState(changedPathsOf(snapshot));
  }

  private onStart(): void {
    this.resolvedSnapshotId = resolveSnapshotId(this.snapshotId);
    this.layoutConfig = this.buildLayoutConfig();
    this.loadData(getSnapshot(this.snapshotId));
    const side = this.rootLayout.plateSideCm;

    // 1. Stand-in desk + laptop (sets DeskRoot from the camera pose, yaw only).
    const desk = this.standIns.build();
    // 2. Placement ghost on the desk, side-locked next to the laptop.
    this.placement.begin(desk, side);
    this.placement.setCityVolume(side, this.rootLayout.maxHeightCm);
    // 3. City built hidden; it rises after the drop.
    this.cityView.build(this.rootLayout);
    this.cityView.setInteractive(false);
    // 4. UI surfaces reset.
    this.plateHud.layoutForPlate(side, this.placement.getCitySide());
    this.plateHud.setRemaining(this.state.getRemaining(), this.state.getTotalChanged());
    this.plateHud.setCounterVisible(false);
    this.plateHud.setZoomedFolder("");
    this.pushDistrictTabs(false);
    this.infoCard.hideInfoCard();

    // 5. Event routing.
    this.standIns.onDeskPinched.add(() => {
      this.placement.drop();
    });
    this.placement.onPlaced.add(() => this.onPlaced());
    this.cityView.onBuildingPinched.add((path: string) => this.onBuildingPinched(path));
    this.cityView.onDistrictPinched.add((folder: string) => this.onDistrictPinched(folder));
    this.infoCard.onInfoCardPinched.add(() => this.onInfoCardPinched());
    this.infoCard.onConfirmPressed.add(() => this.onConfirmPressed());
    this.plateHud.onOverviewPressed.add(() => this.onOverviewPressed());
    const tabsHud = this.getTabsHud();
    if (tabsHud) {
      tabsHud.onDistrictTabPressed.add((folder: string) => this.onDistrictTabPressed(folder));
    } else {
      print("CodeCityMain: plateHud has no folder-tab row (setDistrictTabs/onDistrictTabPressed) — districts zoom by pinch only.");
    }
    // The tab row (and any future HUD surface) joins the laptop-screen occlusion test.
    this.placement.setHudSurfaceProvider(() => this.plateHud.getSurfaceRoots());

    if (this.debugColliders) {
      this.setColliderDebugAll(this.getSceneObject(), true);
    }
    this.started = true;
    print(
      "CodeCityMain: snapshot '" + this.resolvedSnapshotId + "' — " + this.snapshot.files.length + " files, " +
        this.state.getTotalChanged() + " changed, plate " + side + " cm, side " + this.placement.getCitySide() +
        this.densitySuffix(this.rootLayout)
    );
    if (this.liveFetch) {
      this.startLiveFetch();
    }
  }

  // ---------------------------------------------------------------------------
  // Live data (optional)
  // ---------------------------------------------------------------------------

  private startLiveFetch(): void {
    this.liveFetchStatus = "pending";
    const timer = this.createEvent("DelayedCallbackEvent") as DelayedCallbackEvent;
    timer.bind(() => {
      if (this.liveFetchStatus === "pending") {
        this.liveFetchStatus = "failed";
        print("CodeCityMain: live fetch timed out after " + LIVE_FETCH_TIMEOUT_SEC + " s — keeping the bundled snapshot.");
      }
    });
    timer.reset(LIVE_FETCH_TIMEOUT_SEC);
    fetchLiveSnapshot(this.snapshot as RepoSnapshot).then(
      (res: LiveFetchResult) => this.onLiveFetchDone(res),
      (err: any) => this.onLiveFetchDone({ ok: false, snapshot: null, reason: String(err), requests: 0, commits: 0, commitLookups: 0 })
    );
  }

  private onLiveFetchDone(res: LiveFetchResult): void {
    if (this.liveFetchStatus !== "pending") {
      return; // timed out already: the bundled snapshot stays
    }
    if (!res.ok || !res.snapshot) {
      this.liveFetchStatus = "failed";
      print("CodeCityMain: live fetch failed (" + res.reason + ", " + res.requests + " requests) — keeping the bundled snapshot.");
      return;
    }
    const live = res.snapshot;
    const changed = changedPathsOf(live).length;
    const counts = live.files.length + " files, " + changed + " changed, " + res.requests + " requests";
    if (!this.state || this.state.getPhase() !== "placing" || !this.placement.isPlacing()) {
      this.liveFetchStatus = "late";
      print("CodeCityMain: live data arrived after the plate was placed (" + counts + ") — keeping the bundled snapshot.");
      return;
    }
    // Same steps as onStart, minus the desk and event wiring (already in place).
    this.loadData(live);
    const side = this.rootLayout.plateSideCm;
    this.placement.resizePlate(side);
    this.placement.setCityVolume(side, this.rootLayout.maxHeightCm);
    this.cityView.rebuild(this.rootLayout);
    this.cityView.setInteractive(false);
    this.plateHud.layoutForPlate(side, this.placement.getCitySide());
    this.plateHud.setRemaining(this.state.getRemaining(), this.state.getTotalChanged());
    this.plateHud.setCounterVisible(false);
    this.plateHud.setZoomedFolder("");
    this.pushDistrictTabs(false);
    this.infoCard.hideInfoCard();
    this.cardOpen = false;
    this.placement.setCardBox(null);
    if (this.debugColliders) {
      this.setColliderDebugAll(this.getSceneObject(), true);
    }
    this.dataSource = "live";
    this.liveFetchStatus = "ok";
    print("CodeCityMain: live data from GitHub swapped in — " + counts + ", plate " + side + " cm" + this.densitySuffix(this.rootLayout));
  }

  /** Accurate startup note when the overview had to shrink footprints to keep one cell per building. */
  private densitySuffix(layout: LayoutResult): string {
    const cfg = this.layoutConfig;
    const c = layout.changedFootprintCm;
    const u = layout.unchangedFootprintCm;
    if (cfg && c >= cfg.changedFootprintCm - 1e-6 && u >= cfg.unchangedFootprintCm - 1e-6) {
      return "";
    }
    const sizes = "changed " + c.toFixed(1) + " cm / unchanged " + u.toFixed(1) + " cm";
    return layout.fits
      ? " (dense: overview footprints shrunk to " + sizes + "; zoom in for full size)"
      : " (very dense: overview packed into per-district grids, smallest " + sizes + "; zoom in for full size)";
  }

  private buildLayoutConfig(): LayoutConfig {
    const base = DEFAULT_LAYOUT_CONFIG;
    const minSide = Math.max(10, this.minPlateSideCm);
    const maxSide = Math.max(minSide, this.maxPlateSideCm);
    const lo = Math.min(this.heightRangeCm.x, this.heightRangeCm.y);
    const hi = Math.max(this.heightRangeCm.x, this.heightRangeCm.y);
    return {
      changedFootprintCm: Math.max(base.minChangedFootprintCm, this.changedFootprintCm),
      minChangedFootprintCm: base.minChangedFootprintCm,
      unchangedFootprintCm: base.unchangedFootprintCm,
      minUnchangedFootprintCm: base.minUnchangedFootprintCm,
      minPlateSideCm: minSide,
      maxPlateSideCm: maxSide,
      minHeightCm: Math.max(0.2, lo),
      maxHeightCm: Math.max(Math.max(0.2, lo), hi),
      unchangedHeightScale: UNCHANGED_HEIGHT_SCALE,
      plateMarginCm: base.plateMarginCm,
      districtGapCm: base.districtGapCm,
      districtPaddingCm: base.districtPaddingCm,
      buildingGapCm: base.buildingGapCm,
    };
  }

  // ---------------------------------------------------------------------------
  // Event handlers
  // ---------------------------------------------------------------------------

  private onPlaced(): void {
    if (!this.state || !this.state.place()) {
      return;
    }
    this.standIns.setDeskInteractable(false);
    this.pushDistrictTabs(false);
    this.playSfx("rise");
    this.cityView.playRise(() => this.onRiseFinished());
  }

  private onRiseFinished(): void {
    if (!this.state || !this.state.finishRise()) {
      return;
    }
    this.cityView.setInteractive(true);
    this.refreshCounter();
    this.plateHud.setCounterVisible(true);
    this.pushDistrictTabs(true);
  }

  private onBuildingPinched(path: string): void {
    if (!this.isPlaced()) {
      return;
    }
    const file = this.filesByPath[path];
    if (!file || file.status === "unchanged") {
      return;
    }
    // Same building while its card is open -> fold (checked or not).
    if (this.cardOpen && this.state.getSelectedPath() === path) {
      this.closeCard();
      this.playSfx("select");
      return;
    }
    // Closed, or a different building -> open / move the card here.
    this.state.select(path);
    this.cityView.setSelected(path);
    this.playSfx("select");
    this.showCardFor(file);
  }

  /** Card body pinch = fold. It never marks anything checked. */
  private onInfoCardPinched(): void {
    if (!this.isPlaced() || !this.cardOpen) {
      return;
    }
    this.lastBodyFoldPath = this.state.getSelectedPath();
    this.lastBodyFoldTime = getTime();
    this.closeCard();
    this.playSfx("select");
  }

  /** 확인하기 button: mark the selected file checked, then fold. No-op for an already-checked file. */
  private onConfirmPressed(): void {
    if (!this.isPlaced()) {
      return;
    }
    let path = this.cardOpen ? this.state.getSelectedPath() : "";
    // If the button press also bubbled to the card body and that fold ran first this frame,
    // still honour the confirm for the file the card was showing.
    if (path === "" && this.lastBodyFoldPath !== "" && this.lastBodyFoldTime === getTime()) {
      path = this.lastBodyFoldPath;
      this.state.select(path);
    }
    this.lastBodyFoldPath = "";
    if (path === "" || this.state.isChecked(path)) {
      if (!this.cardOpen) {
        this.state.clearSelection();
      }
      return;
    }
    if (this.state.checkSelected()) {
      this.cityView.setChecked(path, true);
      this.playSfx("check");
      this.refreshCounter();
    }
    this.closeCard();
  }

  private onDistrictPinched(folder: string): void {
    if (!this.isPlaced() || !this.state.zoomInto(folder)) {
      return;
    }
    this.closeCard();
    this.applyZoom(folder);
    this.playSfx("select");
  }

  /**
   * Folder tab = pinching that district's floor / handle strip: same guards (placed, no rise or zoom
   * tween in progress) and the same path (zoom one level, card folds, FolderLabel / 전체, SelectTick).
   */
  private onDistrictTabPressed(folder: string): void {
    if (!this.isPlaced() || !this.cityView.canAcceptPinch()) {
      return;
    }
    if (typeof folder !== "string" || this.cityView.getZoomableDistrictFolders().indexOf(folder) < 0) {
      return;
    }
    this.onDistrictPinched(folder);
  }

  private onOverviewPressed(): void {
    if (!this.isPlaced() || !this.state.zoomToRoot()) {
      return;
    }
    this.closeCard();
    this.applyZoom("");
    this.playSfx("select");
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private isPlaced(): boolean {
    return this.started && this.state !== null && this.state.getPhase() === "placed";
  }

  private showCardFor(file: RepoFile): void {
    const raw = this.cityView.getCardAnchorLocal(file.path);
    if (!raw) {
      return;
    }
    const w = CARD_SIZE_CM.width;
    const h = CARD_SIZE_CM.height;
    const anchor = this.placement.clampCardAnchor(raw, w, h);
    this.placement.setCardBox({
      min: new vec3(anchor.x - w / 2, anchor.y, anchor.z - 0.3),
      max: new vec3(anchor.x + w / 2, anchor.y + h, anchor.z + 0.3),
    });
    const data: CodeCityInfoCardData = {
      fileName: fileNameOf(file.path),
      path: file.path,
      additions: file.additions,
      deletions: file.deletions,
      commitMessage: file.lastCommit,
      status: file.status,
      checked: this.state.isChecked(file.path),
      binary: !!file.binary,
    };
    this.infoCard.showInfoCard(data, anchor);
    this.cardOpen = true;
  }

  private closeCard(): void {
    this.cardOpen = false;
    this.infoCard.hideInfoCard();
    this.state.clearSelection();
    this.cityView.setSelected("");
    this.placement.setCardBox(null);
  }

  private applyZoom(folder: string): void {
    const side = this.rootLayout.plateSideCm;
    const layout = folder === "" ? this.rootLayout : computeCityLayout(this.snapshot, folder, this.layoutConfig, side);
    this.cityView.applyLayout(layout, true);
    this.placement.setCityVolume(side, layout.maxHeightCm);
    this.plateHud.setZoomedFolder(folder);
    this.pushDistrictTabs(true);
    if (this.debugColliders) {
      this.setColliderDebugAll(this.getSceneObject(), true);
    }
  }

  /** The HUD's folder-tab surface, or null when this CodeCityPlateHudUI build has none. */
  private getTabsHud(): DistrictTabsHud | null {
    if (this.isMissing(this.plateHud)) {
      return null;
    }
    const h = this.plateHud as unknown as Partial<DistrictTabsHud>;
    if (typeof h.setDistrictTabs !== "function" || !h.onDistrictTabPressed) {
      return null;
    }
    return h as DistrictTabsHud;
  }

  /**
   * Pushes the current view's zoomable child folders (exactly the District/<folder> +
   * DistrictHandle/<folder> set, layout order; label = last path segment). show=false hides the row.
   */
  private pushDistrictTabs(show: boolean): void {
    const hud = this.getTabsHud();
    if (!hud) {
      return;
    }
    const tabs: DistrictTab[] = [];
    if (show) {
      const folders = this.cityView.getZoomableDistrictFolders();
      for (let i = 0; i < folders.length; i++) {
        tabs.push({ folder: folders[i], label: fileNameOf(folders[i]) });
      }
    }
    const side = this.rootLayout ? this.rootLayout.plateSideCm : 0;
    hud.setDistrictTabs(tabs, side, this.placement.getCitySide());
  }

  private refreshCounter(): void {
    this.plateHud.setRemaining(this.state.getRemaining(), this.state.getTotalChanged());
  }

  private playSfx(kind: string): void {
    if (this.isMissing(this.audio)) {
      return;
    }
    if (kind === "select") {
      this.audio.playSelect();
    } else if (kind === "check") {
      this.audio.playCheck();
    } else if (kind === "rise") {
      this.audio.playRise();
    }
  }

  // Walks the tree from `obj` and toggles debugDrawEnabled on every collider / body.
  // BodyComponent is checked separately: getComponent('Physics.ColliderComponent') does not return it.
  private setColliderDebugAll(obj: SceneObject, enable: boolean): void {
    const c = obj.getComponent("Physics.ColliderComponent") as ColliderComponent;
    if (c) {
      c.debugDrawEnabled = enable;
    }
    const b = obj.getComponent("Physics.BodyComponent") as ColliderComponent;
    if (b) {
      b.debugDrawEnabled = enable;
    }
    for (let i = 0; i < obj.getChildrenCount(); i++) {
      this.setColliderDebugAll(obj.getChild(i), enable);
    }
  }
}
