/**
 * CodeCityPlateHudUI — passive view for the plate-anchored HUD surfaces under CityUI:
 * RemainingCounter (pending/done counter), OverviewButton (return to overview), FolderLabel
 * (zoomed folder path) and DistrictTabs (runtime row of folder tabs floating above the plate's back
 * edge, one UIKit Button "DistrictTab/<folder>" each, so a district is zoomable even when its floor
 * handle strip is hidden behind taller buildings). It renders what is pushed and reports intent
 * (onOverviewPressed, onDistrictTabPressed); it holds no domain state. Each surface root gets a Canvas, a backing at z -0.05 and one content
 * layer at z +0.1. Shared builders + palette: CodeCitySharedUI.ts.
 * Targets UIKit 4.0.0 / InteractionKit 4.0.0 / LS 5.25.
 * Size (>400 lines): three independent surfaces (counter, button, label), each with its own
 * Canvas/backing/content/Flex build; the 10-arg builder calls are wrapped one arg per line.
 */
import {Button} from "UIKit.lspkg/Scripts/Components/Button/Button"
import {RoundedRectangle} from "UIKit.lspkg/Scripts/Visuals/RoundedRectangle/RoundedRectangle"
import {FlexLayout} from "UIKit.lspkg/Scripts/Components/Layout2D/Flex/FlexLayout"
import {FlexItem} from "UIKit.lspkg/Scripts/Components/Layout2D/Flex/FlexItem"
import {FlexDirection, FlexJustify, FlexAlign} from "UIKit.lspkg/Scripts/Components/Layout2D/Flex/FlexTypes"
import {CanvasController} from "UIKit.lspkg/Scripts/Utility/CanvasController"
import {createChildSceneObjectWithParentLayer} from "UIKit.lspkg/Scripts/Utility/SceneUtilities"
import Event, {PublicApi} from "InteractionKit.lspkg/Utils/Event"
import {
  ACCENT_AMBER,
  ACCENT_DONE,
  CONTENT_Z,
  ICON_DEFAULT,
  TEXT_HINT,
  TEXT_PRIMARY,
  WorldCameraLookup,
  billboardRotation,
  copy4,
  ensureCanvas,
  findDirectChild,
  forceLayoutSafe,
  makeBacking,
  makeContent,
  makeFlex,
  makeIcon,
  makeText,
  setBackingHover
} from "./CodeCitySharedUI"

const TAG = "[CodeCityPlateHudUI]"

// Surface roots (scene-authored, direct children of CityUI).
const ROOT_COUNTER = "RemainingCounter"
const ROOT_OVERVIEW = "OverviewButton"
const ROOT_FOLDER = "FolderLabel"

// Input defaults (used when a serialized input arrives empty).
const DEFAULT_COUNTER_LABEL = "남은 공사"
const DEFAULT_DONE_LABEL = "리뷰 완료"
const DEFAULT_OVERVIEW_LABEL = "전체"

const DEFAULT_PLATE_SIDE_CM = 24

// Surface metrics (cm).
const COUNTER_W = 9
const COUNTER_H = 3.2
const OVERVIEW_W = 4.5
const OVERVIEW_H = 4.5
const FOLDER_W = 11
const FOLDER_H = 2.6

// DistrictTabs (runtime row root under CityUI; one Button child per tab).
const ROOT_TABS = "DistrictTabs"
const TAB_PREFIX = "DistrictTab/"
const TAB_H = 1.8
const TAB_GAP = 0.4 // between tabs in a row
const TAB_ROW_GAP = 0.4 // between rows
const TAB_MAX_W = 7
const TAB_MIN_W = 3.5 // below this, wrap into another row
const TAB_MAX_ROWS = 3 // 2 rows cover the realistic <= ~12 tabs; a 3rd only for pathological counts
const TAB_RADIUS = 0.5
const TAB_LABEL_INSET = 0.25
const TAB_TEXT_SIZE = 24
const TABS_BOTTOM_ROW_Y = 13 // bottom row center; tallest building is 12 cm
const TABS_Z_OFFSET = 1 // row sits at z = -(plateSide/2 + 1): just past the plate's back edge
const FOLDER_Y_MIN = 16
const FOLDER_CLEARANCE = 0.4 // gap between the top tab row and the FolderLabel's bottom edge
const FOLDER_Z_OFFSET = 1.5

type DistrictTabInput = {folder: string; label: string}
type DistrictTab = {folder: string; so: SceneObject}
type TabGrid = {rows: number; perRow: number; tabW: number}

/** Rows/width for n tabs across the plate width: one row while tabs stay >= TAB_MIN_W, else wrap. */
function computeTabGrid(n: number, plateSide: number): TabGrid {
  const widthFor = (perRow: number): number => (plateSide - TAB_GAP * (perRow - 1)) / perRow
  let rows = 1
  let perRow = n
  let w = widthFor(perRow)
  while (w < TAB_MIN_W && rows < TAB_MAX_ROWS && perRow > 1) {
    rows++
    perRow = Math.ceil(n / rows)
    w = widthFor(perRow)
  }
  rows = Math.ceil(n / perRow)
  return {rows: rows, perRow: perRow, tabW: Math.max(1, Math.min(TAB_MAX_W, w))}
}

function lastSegment(path: string): string {
  const parts = path.split("/").filter((p) => p.length > 0)
  return parts.length > 0 ? parts[parts.length - 1] : path
}

/** Drops entries without a folder, dedupes by folder, falls back to the last path segment for labels. */
function sanitizeTabs(tabs: DistrictTabInput[]): DistrictTabInput[] {
  const out: DistrictTabInput[] = []
  if (!Array.isArray(tabs)) return out
  const seen: {[folder: string]: boolean} = {}
  for (const t of tabs) {
    if (!t || typeof t.folder !== "string") continue
    const folder = t.folder.trim()
    if (folder.length === 0 || seen[folder]) continue
    seen[folder] = true
    const label = typeof t.label === "string" && t.label.trim().length > 0 ? t.label.trim() : lastSegment(folder)
    out.push({folder: folder, label: label})
  }
  return out
}

function nonEmpty(value: string, fallback: string): string {
  return typeof value === "string" && value.length > 0 ? value : fallback
}

function isShown(root: SceneObject | null): root is SceneObject {
  return !!root && !isNull(root) && root.enabled
}

function setShown(root: SceneObject | null, shown: boolean): void {
  if (root && !isNull(root)) root.enabled = shown
}

function setLocalPos(root: SceneObject | null, pos: vec3): void {
  if (root && !isNull(root)) root.getTransform().setLocalPosition(pos)
}

@component
export class CodeCityPlateHudUI extends BaseScriptComponent {
  @input
  @hint("Counter label shown before the remaining count, e.g. '남은 공사 3'.")
  counterLabel: string = "남은 공사"

  @input
  @hint("Counter text shown when nothing remains (with the verified icon).")
  doneLabel: string = "리뷰 완료"

  @input
  @hint("Label under the overview (exit zoom) button icon.")
  overviewLabel: string = "전체"

  @input
  @allowUndefined
  @hint(
    "Hangul-capable font for every Text in this module (e.g. Noto Sans KR). Unset = engine default font with its built-in Noto CJK fallback."
  )
  font: Font

  private readonly overviewPressedEvent = new Event<void>()
  /** Fires when the user pinches the OverviewButton. */
  public readonly onOverviewPressed: PublicApi<void> = this.overviewPressedEvent.publicApi()

  private readonly districtTabPressedEvent = new Event<string>()
  /** Fires with the tab's full folder path (e.g. "Assets/Scripts") when a DistrictTab is pinched (once per pinch). */
  public readonly onDistrictTabPressed: PublicApi<string> = this.districtTabPressedEvent.publicApi()

  // Resolved surface roots (null = missing in the scene; that surface is a guarded no-op).
  private counterRoot: SceneObject | null = null
  private overviewRoot: SceneObject | null = null
  private folderRoot: SceneObject | null = null

  private counterCanvas: CanvasController | null = null
  private overviewCanvas: CanvasController | null = null
  private folderCanvas: CanvasController | null = null

  // RemainingCounter
  private counterBacking: RoundedRectangle | null = null
  private counterFlex: FlexLayout | null = null
  private counterIcon: Image | null = null
  private counterText: Text | null = null
  private pendingTex: Texture | null = null
  private verifiedTex: Texture | null = null

  // OverviewButton
  private overviewBacking: RoundedRectangle | null = null
  private overviewButton: Button | null = null
  private overviewFlex: FlexLayout | null = null
  private overviewIcon: Image | null = null
  private overviewText: Text | null = null

  // FolderLabel
  private folderBacking: RoundedRectangle | null = null
  private folderFlex: FlexLayout | null = null
  private folderIcon: Image | null = null
  private folderText: Text | null = null

  // DistrictTabs
  private tabsRoot: SceneObject | null = null
  private tabsCanvas: CanvasController | null = null
  private tabs: DistrictTab[] = []
  private tabRows: number = 0
  private pendingTabDestroy: SceneObject[] = []
  private tabDestroyEvent: DelayedCallbackEvent | null = null
  private uiFont: Font | undefined = undefined

  // Placement (last applied by layoutForPlate).
  private plateSideCm: number = DEFAULT_PLATE_SIDE_CM
  private sideSign: number = -1

  // Billboard
  private billboardEvent: LateUpdateEvent | null = null
  private readonly camera = new WorldCameraLookup(TAG, "surfaces will not billboard.")
  private billboardWarned: boolean = false

  onAwake(): void {
    this.billboardEvent = this.createEvent("LateUpdateEvent")
    this.billboardEvent.bind(() => this.billboardTick())
    this.billboardEvent.enabled = false

    this.tabDestroyEvent = this.createEvent("DelayedCallbackEvent") as DelayedCallbackEvent
    this.tabDestroyEvent.bind(() => this.flushTabDestroy())

    this.counterRoot = this.findSurfaceRoot(ROOT_COUNTER)
    this.overviewRoot = this.findSurfaceRoot(ROOT_OVERVIEW)
    this.folderRoot = this.findSurfaceRoot(ROOT_FOLDER)

    const font = this.font && !isNull(this.font) ? this.font : undefined
    this.uiFont = font
    this.tabsRoot = this.ensureTabsRoot()
    this.tryBuild(this.counterRoot, ROOT_COUNTER, (r) => this.buildCounter(r, font))
    this.tryBuild(this.overviewRoot, ROOT_OVERVIEW, (r) => this.buildOverview(r, font))
    this.tryBuild(this.folderRoot, ROOT_FOLDER, (r) => this.buildFolder(r, font))

    this.layoutForPlate(DEFAULT_PLATE_SIDE_CM, "left")

    // All surfaces start hidden; one host toggle per surface.
    setShown(this.counterRoot, false)
    setShown(this.overviewRoot, false)
    setShown(this.folderRoot, false)
    setShown(this.tabsRoot, false)
    this.refreshBillboard()
  }

  // ─── Public API (declared contract) ──────────────────────────────────────

  /** Positions the three roots in CityAnchor(=CityUI)-local cm; 'right' mirrors the overview button's x. */
  public layoutForPlate(plateSideCm: number, citySide: string): void {
    try {
      const s =
        typeof plateSideCm === "number" && isFinite(plateSideCm) && plateSideCm > 0
          ? plateSideCm
          : DEFAULT_PLATE_SIDE_CM
      const side = citySide === "right" ? 1 : -1
      this.plateSideCm = s
      this.sideSign = side
      const half = s / 2
      setLocalPos(this.counterRoot, new vec3(0, 1.6, half + 3.5))
      setLocalPos(this.overviewRoot, new vec3(side * (half + 3), 2.0, half + 3))
      this.positionFolder()
    } catch (e) {
      print(`${TAG} layoutForPlate failed (${e}).`)
    }
  }

  /** Pending icon + "<counterLabel> N" while N > 0; verified icon + doneLabel at 0. Works while hidden. */
  public setRemaining(remaining: number, total: number): void {
    try {
      void total
      const rounded = typeof remaining === "number" && isFinite(remaining) ? Math.round(remaining) : 0
      const r = Math.max(0, rounded)
      const done = !(r > 0)
      if (this.counterText && !isNull(this.counterText)) {
        this.counterText.text = done
          ? nonEmpty(this.doneLabel, DEFAULT_DONE_LABEL)
          : `${nonEmpty(this.counterLabel, DEFAULT_COUNTER_LABEL)} ${r}`
        this.counterText.textFill.color = copy4(done ? ACCENT_DONE : TEXT_PRIMARY)
      }
      this.applyCounterIcon(done)
    } catch (e) {
      print(`${TAG} setRemaining failed (${e}).`)
    }
  }

  public setCounterVisible(visible: boolean): void {
    try {
      setShown(this.counterRoot, !!visible)
    } catch (e) {
      print(`${TAG} setCounterVisible failed (${e}).`)
    }
    this.refreshBillboard()
  }

  /** '' (or whitespace) hides FolderLabel + OverviewButton; otherwise shows both with "<folderPath>/". */
  public setZoomedFolder(folderPath: string): void {
    try {
      const path = typeof folderPath === "string" ? folderPath : ""
      if (path.trim().length === 0) {
        setShown(this.folderRoot, false)
        setShown(this.overviewRoot, false)
        setBackingHover(this.overviewBacking, false)
      } else {
        let base = path
        while (base.length > 0 && base.charAt(base.length - 1) === "/") {
          base = base.substring(0, base.length - 1)
        }
        if (this.folderText && !isNull(this.folderText)) {
          this.folderText.text = base + "/"
        }
        setShown(this.folderRoot, true)
        setShown(this.overviewRoot, true)
      }
    } catch (e) {
      print(`${TAG} setZoomedFolder failed (${e}).`)
    }
    this.refreshBillboard()
  }

  // ─── Public API (added) ──────────────────────────────────────────────────

  public isCounterVisible(): boolean {
    try {
      return isShown(this.counterRoot)
    } catch (e) {
      return false
    }
  }

  /** True while the FolderLabel root is enabled. */
  public isZoomedFolderVisible(): boolean {
    try {
      return isShown(this.folderRoot)
    } catch (e) {
      return false
    }
  }

  /**
   * Rebuilds the DistrictTabs row: one Button "DistrictTab/<folder>" per entry (label = short name,
   * ellipsized). Single row centered over the plate's back edge at y 13 (CityAnchor-local), widths split
   * evenly across the plate width (max 7 cm, 0.4 cm gaps); wraps to more rows when tabs would be < 3.5 cm.
   * An empty array hides the row. citySide is accepted for contract symmetry (the row is centered).
   */
  public setDistrictTabs(tabs: {folder: string; label: string}[], plateSideCm: number, citySide: string): void {
    try {
      void citySide
      const s =
        typeof plateSideCm === "number" && isFinite(plateSideCm) && plateSideCm > 0
          ? plateSideCm
          : DEFAULT_PLATE_SIDE_CM
      this.clearTabs()
      const list = sanitizeTabs(tabs)
      const root = this.tabsRoot && !isNull(this.tabsRoot) ? this.tabsRoot : this.ensureTabsRoot()
      this.tabsRoot = root
      if (!root || list.length === 0) {
        this.tabRows = 0
        setShown(root, false)
      } else {
        this.buildTabs(root, list, s)
      }
      this.positionFolder()
    } catch (e) {
      print(`${TAG} setDistrictTabs failed (${e}).`)
    }
    this.refreshBillboard()
  }

  /** Folder paths of the live tabs, in display order (empty when the row is hidden/cleared). */
  public getDistrictTabFolders(): string[] {
    const out: string[] = []
    for (const t of this.tabs) {
      if (t.so && !isNull(t.so)) out.push(t.folder)
    }
    return out
  }

  /** The resolved surface roots (RemainingCounter, OverviewButton, FolderLabel, DistrictTabs; missing ones omitted). */
  public getSurfaceRoots(): SceneObject[] {
    const roots: SceneObject[] = []
    for (const root of [this.counterRoot, this.overviewRoot, this.folderRoot, this.tabsRoot]) {
      if (root && !isNull(root)) roots.push(root)
    }
    return roots
  }

  // ─── Build ───────────────────────────────────────────────────────────────

  private findSurfaceRoot(name: string): SceneObject | null {
    try {
      const child = findDirectChild(this.sceneObject, name)
      if (child) return child
    } catch (e) {
      print(`${TAG} ${name}: lookup failed (${e}).`)
    }
    print(`${TAG} ${name} not found under CityUI. Check scene wiring.`)
    return null
  }

  private tryBuild(root: SceneObject | null, name: string, build: (root: SceneObject) => void): void {
    if (!root) return
    try {
      root.enabled = true
      build(root)
    } catch (e) {
      print(`${TAG} ${name}: build failed (${e}).`)
    }
  }

  private loadIcon(load: () => Texture, path: string): Texture | null {
    try {
      const tex = load()
      if (tex && !isNull(tex)) return tex
    } catch (e) {
      // fall through to the single log line below
    }
    print(`${TAG} icon missing: ${path} (text-only fallback).`)
    return null
  }

  private buildCounter(root: SceneObject, font: Font | undefined): void {
    this.counterCanvas = ensureCanvas(root, COUNTER_W, COUNTER_H, TAG)
    this.counterBacking = makeBacking(root, ROOT_COUNTER + "Backing", COUNTER_W, COUNTER_H, 0.6)
    const content = makeContent(root, ROOT_COUNTER + "Content")
    const flex = makeFlex(
      content,
      FlexDirection.Row,
      COUNTER_W,
      COUNTER_H,
      0.35,
      0.6,
      0.3,
      FlexJustify.Center,
      FlexAlign.Center
    )
    this.counterFlex = flex

    this.pendingTex = this.loadIcon(() => requireAsset("../Icons/pending.png") as Texture, "../Icons/pending.png")
    this.verifiedTex = this.loadIcon(() => requireAsset("../Icons/verified.png") as Texture, "../Icons/verified.png")

    const items: FlexItem[] = []
    const firstTex = this.pendingTex ? this.pendingTex : this.verifiedTex
    if (firstTex) {
      const icon = makeIcon(content, ROOT_COUNTER + "Icon", firstTex, 1.6, ACCENT_AMBER)
      this.counterIcon = icon.image
      items.push(icon.item)
    }
    const text = makeText(
      content,
      ROOT_COUNTER + "Text",
      nonEmpty(this.counterLabel, DEFAULT_COUNTER_LABEL),
      34,
      5.85,
      1.6,
      TEXT_PRIMARY,
      HorizontalAlignment.Left,
      HorizontalOverflow.Shrink,
      font
    )
    this.counterText = text.text
    items.push(text.item)
    flex.addItems(items)

    this.applyCounterIcon(false)
    forceLayoutSafe(flex, ROOT_COUNTER, TAG)
  }

  private buildOverview(root: SceneObject, font: Font | undefined): void {
    this.overviewCanvas = ensureCanvas(root, OVERVIEW_W, OVERVIEW_H, TAG)
    this.overviewBacking = makeBacking(root, ROOT_OVERVIEW + "Backing", OVERVIEW_W, OVERVIEW_H, 0.8)

    try {
      const btn = root.createComponent(Button.getTypeName()) as Button
      btn.setVariant({theme: "System3", shape: "Rectangle", style: "Ghost"})
      btn.size = new vec3(OVERVIEW_W, OVERVIEW_H, 1)
      btn.colliderFitElement = false
      btn.colliderSize = new vec3(OVERVIEW_W, OVERVIEW_H, 1)
      btn.colliderCenter = new vec3(0, 0, -0.5)
      btn.playAudio = false
      btn.initialize()
      btn.onTriggerUp.add(() => this.firePressed())
      btn.onHoverEnter.add(() => setBackingHover(this.overviewBacking, true))
      btn.onHoverExit.add(() => setBackingHover(this.overviewBacking, false))
      this.overviewButton = btn
    } catch (e) {
      print(`${TAG} ${ROOT_OVERVIEW}: Button setup failed (${e}); label renders but is not interactive.`)
    }

    const content = makeContent(root, ROOT_OVERVIEW + "Content")
    const flex = makeFlex(
      content,
      FlexDirection.Column,
      OVERVIEW_W,
      OVERVIEW_H,
      0.2,
      0,
      0.4,
      FlexJustify.Center,
      FlexAlign.Center
    )
    this.overviewFlex = flex

    const items: FlexItem[] = []
    const tex = this.loadIcon(
      () => requireAsset("../Icons/fullscreen_exit.png") as Texture,
      "../Icons/fullscreen_exit.png"
    )
    if (tex) {
      const icon = makeIcon(content, ROOT_OVERVIEW + "Icon", tex, 2.0, ICON_DEFAULT)
      this.overviewIcon = icon.image
      items.push(icon.item)
    }
    const text = makeText(
      content,
      ROOT_OVERVIEW + "Text",
      nonEmpty(this.overviewLabel, DEFAULT_OVERVIEW_LABEL),
      30,
      3.7,
      0.9,
      TEXT_PRIMARY,
      HorizontalAlignment.Center,
      HorizontalOverflow.Shrink,
      font
    )
    this.overviewText = text.text
    items.push(text.item)
    flex.addItems(items)

    forceLayoutSafe(flex, ROOT_OVERVIEW, TAG)
  }

  private buildFolder(root: SceneObject, font: Font | undefined): void {
    this.folderCanvas = ensureCanvas(root, FOLDER_W, FOLDER_H, TAG)
    this.folderBacking = makeBacking(root, ROOT_FOLDER + "Backing", FOLDER_W, FOLDER_H, 0.6)
    const content = makeContent(root, ROOT_FOLDER + "Content")
    const flex = makeFlex(
      content,
      FlexDirection.Row,
      FOLDER_W,
      FOLDER_H,
      0.35,
      0.6,
      0,
      FlexJustify.Start,
      FlexAlign.Center
    )
    this.folderFlex = flex

    const items: FlexItem[] = []
    const tex = this.loadIcon(() => requireAsset("../Icons/folder_open.png") as Texture, "../Icons/folder_open.png")
    if (tex) {
      const icon = makeIcon(content, ROOT_FOLDER + "Icon", tex, 1.4, TEXT_HINT)
      this.folderIcon = icon.image
      items.push(icon.item)
    }
    const text = makeText(
      content,
      ROOT_FOLDER + "Text",
      "",
      30,
      8.05,
      1.4,
      TEXT_PRIMARY,
      HorizontalAlignment.Left,
      HorizontalOverflow.EllipsisFront,
      font
    )
    this.folderText = text.text
    items.push(text.item)
    flex.addItems(items)

    forceLayoutSafe(flex, ROOT_FOLDER, TAG)
  }

  // ─── DistrictTabs ────────────────────────────────────────────────────────

  /** Finds an authored DistrictTabs under CityUI or creates it at runtime (Canvas ensured while enabled). */
  private ensureTabsRoot(): SceneObject | null {
    try {
      let root = findDirectChild(this.sceneObject, ROOT_TABS)
      if (!root) root = createChildSceneObjectWithParentLayer(ROOT_TABS, this.sceneObject)
      root.enabled = true
      this.tabsCanvas = ensureCanvas(root, DEFAULT_PLATE_SIDE_CM, TAB_H, TAG)
      return root
    } catch (e) {
      print(`${TAG} ${ROOT_TABS}: create failed (${e}); district tabs disabled.`)
      return null
    }
  }

  private buildTabs(root: SceneObject, list: DistrictTabInput[], plateSide: number): void {
    const grid = computeTabGrid(list.length, plateSide)
    const pitch = TAB_H + TAB_ROW_GAP
    const blockH = grid.rows * TAB_H + (grid.rows - 1) * TAB_ROW_GAP
    root.enabled = true
    // Root = billboard pivot at the tab block's center; bottom row center stays at TABS_BOTTOM_ROW_Y.
    root
      .getTransform()
      .setLocalPosition(
        new vec3(0, TABS_BOTTOM_ROW_Y + ((grid.rows - 1) * pitch) / 2, -(plateSide / 2 + TABS_Z_OFFSET))
      )
    if (this.tabsCanvas) {
      try {
        this.tabsCanvas.setSize(new vec2(plateSide, blockH))
      } catch (e) {
        print(`${TAG} ${ROOT_TABS}: Canvas resize failed (${e}).`)
      }
    }
    for (let i = 0; i < list.length; i++) {
      const r = Math.floor(i / grid.perRow)
      const c = i % grid.perRow
      const inRow = Math.min(grid.perRow, list.length - r * grid.perRow)
      const rowW = inRow * grid.tabW + (inRow - 1) * TAB_GAP
      const x = -rowW / 2 + grid.tabW / 2 + c * (grid.tabW + TAB_GAP)
      const y = ((grid.rows - 1) / 2 - r) * pitch
      try {
        const so = this.buildTab(root, list[i], grid.tabW, new vec3(x, y, 0))
        this.tabs.push({folder: list[i].folder, so: so})
      } catch (e) {
        print(`${TAG} ${TAB_PREFIX}${list[i].folder}: build failed (${e}).`)
      }
    }
    this.tabRows = grid.rows
  }

  /**
   * One tab: backing (local z -0.05, slate-teal + light-cyan border) -> UIKit Button (Ghost, own
   * Interactable + collider) -> white label at z +0.1. Paint order = hierarchy order under the row Canvas.
   */
  private buildTab(root: SceneObject, tab: DistrictTabInput, w: number, pos: vec3): SceneObject {
    const so = createChildSceneObjectWithParentLayer(TAB_PREFIX + tab.folder, root)
    so.getTransform().setLocalPosition(pos)
    const backing = makeBacking(so, "DistrictTabBacking", w, TAB_H, TAB_RADIUS)
    const folder = tab.folder

    try {
      const btn = so.createComponent(Button.getTypeName()) as Button
      btn.setVariant({theme: "System3", shape: "Rectangle", style: "Ghost"})
      btn.size = new vec3(w, TAB_H, 1)
      btn.colliderFitElement = false
      btn.colliderSize = new vec3(w, TAB_H, 1)
      btn.colliderCenter = new vec3(0, 0, -0.5)
      btn.playAudio = false
      btn.initialize()
      btn.onTriggerUp.add(() => this.fireTab(so, folder))
      btn.onHoverEnter.add(() => setBackingHover(backing, true))
      btn.onHoverExit.add(() => setBackingHover(backing, false))
    } catch (e) {
      print(`${TAG} ${TAB_PREFIX}${folder}: Button setup failed (${e}); label renders but is not interactive.`)
    }

    const labelSo = createChildSceneObjectWithParentLayer("DistrictTabLabel", so)
    labelSo.getTransform().setLocalPosition(new vec3(0, 0, CONTENT_Z))
    const label = labelSo.createComponent("Component.Text") as Text
    if (this.uiFont) label.font = this.uiFont
    label.text = tab.label
    label.size = TAB_TEXT_SIZE
    label.depthTest = true
    label.horizontalAlignment = HorizontalAlignment.Center
    label.verticalAlignment = VerticalAlignment.Center
    label.horizontalOverflow = HorizontalOverflow.Ellipsis
    label.verticalOverflow = VerticalOverflow.Truncate
    const halfW = Math.max(0.2, w / 2 - TAB_LABEL_INSET)
    label.layoutRect = Rect.create(-halfW, halfW, -TAB_H / 2, TAB_H / 2)
    label.textFill.color = copy4(TEXT_PRIMARY)
    return so
  }

  /**
   * Retires the current tabs: disabled now (they may be mid-dispatch: a tab pinch often triggers the
   * rebuild from inside its own onTriggerUp), destroyed on the next frame.
   */
  private clearTabs(): void {
    for (const t of this.tabs) {
      if (!t.so || isNull(t.so)) continue
      t.so.enabled = false
      this.pendingTabDestroy.push(t.so)
    }
    this.tabs = []
    this.tabRows = 0
    if (this.pendingTabDestroy.length > 0 && this.tabDestroyEvent) this.tabDestroyEvent.reset(0)
  }

  private flushTabDestroy(): void {
    const pending = this.pendingTabDestroy
    this.pendingTabDestroy = []
    for (const so of pending) {
      try {
        if (so && !isNull(so)) so.destroy()
      } catch (e) {
        print(`${TAG} tab destroy failed (${e}).`)
      }
    }
  }

  private fireTab(so: SceneObject, folder: string): void {
    if (!isShown(this.tabsRoot) || !so || isNull(so) || !so.enabled) return
    try {
      this.districtTabPressedEvent.invoke(folder)
    } catch (e) {
      print(`${TAG} onDistrictTabPressed listener threw (${e}).`)
    }
  }

  /** FolderLabel above the tab block: y = max(16, top of tabs + clearance + half label height). */
  private positionFolder(): void {
    const half = this.plateSideCm / 2
    let y = FOLDER_Y_MIN
    if (this.tabRows > 0) {
      const tabsTop = TABS_BOTTOM_ROW_Y + (this.tabRows - 1) * (TAB_H + TAB_ROW_GAP) + TAB_H / 2
      y = Math.max(FOLDER_Y_MIN, tabsTop + FOLDER_CLEARANCE + FOLDER_H / 2)
    }
    setLocalPos(this.folderRoot, new vec3(0, y, -(half + FOLDER_Z_OFFSET)))
  }

  // ─── State helpers ───────────────────────────────────────────────────────

  private applyCounterIcon(done: boolean): void {
    const img = this.counterIcon
    if (!img || isNull(img)) return
    const tex = done ? this.verifiedTex : this.pendingTex
    if (!tex) {
      // That state's glyph is missing: keep the slot blank rather than show the wrong glyph.
      img.enabled = false
      return
    }
    img.mainPass.baseTex = tex
    img.mainPass.baseColor = copy4(done ? ACCENT_DONE : ACCENT_AMBER)
    img.enabled = true
  }

  private firePressed(): void {
    if (!isShown(this.overviewRoot)) return
    try {
      this.overviewPressedEvent.invoke()
    } catch (e) {
      print(`${TAG} onOverviewPressed listener threw (${e}).`)
    }
  }

  // ─── Billboard ───────────────────────────────────────────────────────────

  private refreshBillboard(): void {
    if (!this.billboardEvent) return
    this.billboardEvent.enabled =
      isShown(this.counterRoot) || isShown(this.overviewRoot) || isShown(this.folderRoot) || isShown(this.tabsRoot)
  }

  /** Rotation only: never writes positions. */
  private billboardTick(): void {
    try {
      const camT = this.camera.get()
      if (!camT) return
      const camPos = camT.getWorldPosition()
      for (const root of [this.counterRoot, this.overviewRoot, this.folderRoot, this.tabsRoot]) {
        if (!isShown(root)) continue
        const t = root.getTransform()
        const rot = billboardRotation(t.getWorldPosition(), camPos)
        if (rot) t.setWorldRotation(rot)
      }
    } catch (e) {
      if (!this.billboardWarned) {
        this.billboardWarned = true
        print(`${TAG} billboard tick failed (${e}).`)
      }
    }
  }
}
