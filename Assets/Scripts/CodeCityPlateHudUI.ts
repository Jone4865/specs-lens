/**
 * CodeCityPlateHudUI — passive view for the three plate-anchored HUD surfaces under CityUI:
 * RemainingCounter (pending/done counter), OverviewButton (return to overview), FolderLabel
 * (zoomed folder path). It renders what is pushed and reports intent (onOverviewPressed);
 * it holds no domain state. Each surface root gets a Canvas, a backing at z -0.05 and one content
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
import Event, {PublicApi} from "InteractionKit.lspkg/Utils/Event"
import {
  ACCENT_AMBER,
  ACCENT_DONE,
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

    this.counterRoot = this.findSurfaceRoot(ROOT_COUNTER)
    this.overviewRoot = this.findSurfaceRoot(ROOT_OVERVIEW)
    this.folderRoot = this.findSurfaceRoot(ROOT_FOLDER)

    const font = this.font && !isNull(this.font) ? this.font : undefined
    this.tryBuild(this.counterRoot, ROOT_COUNTER, (r) => this.buildCounter(r, font))
    this.tryBuild(this.overviewRoot, ROOT_OVERVIEW, (r) => this.buildOverview(r, font))
    this.tryBuild(this.folderRoot, ROOT_FOLDER, (r) => this.buildFolder(r, font))

    this.layoutForPlate(DEFAULT_PLATE_SIDE_CM, "left")

    // All surfaces start hidden; one host toggle per surface.
    setShown(this.counterRoot, false)
    setShown(this.overviewRoot, false)
    setShown(this.folderRoot, false)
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
      setLocalPos(this.folderRoot, new vec3(0, 13.5, -(half + 1.5)))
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

  /** The resolved surface roots (RemainingCounter, OverviewButton, FolderLabel; missing ones omitted). */
  public getSurfaceRoots(): SceneObject[] {
    const roots: SceneObject[] = []
    for (const root of [this.counterRoot, this.overviewRoot, this.folderRoot]) {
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
      isShown(this.counterRoot) || isShown(this.overviewRoot) || isShown(this.folderRoot)
  }

  /** Rotation only: never writes positions. */
  private billboardTick(): void {
    try {
      const camT = this.camera.get()
      if (!camT) return
      const camPos = camT.getWorldPosition()
      for (const root of [this.counterRoot, this.overviewRoot, this.folderRoot]) {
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
