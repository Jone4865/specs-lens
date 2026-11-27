/**
 * CodeCityInfoCardUI — passive world-space info card for one CodeCity building.
 *
 * Lives on CityUI (CodeCity/DeskRoot/CityAnchor/CityUI). Resolves the scene-authored surface root
 * `InfoCard` (direct child of this.sceneObject) and builds its content at onAwake:
 *   InfoCard (Canvas 12x6, UIKit Button "Ghost" = the single Interactable)
 *     ├─ InfoCardBacking   RoundedRectangle 12x6 (z -0.05)
 *     └─ InfoCardContent   outer column FlexLayout (z +0.1)
 *          ├─ InfoCardHeader  row: InfoCardTitle | InfoCardStats
 *          ├─ InfoCardPath
 *          ├─ InfoCardCommit
 *          └─ InfoCardFooter  row: InfoCardHint  XOR  InfoCardBadge (InfoCardBadgeIcon + InfoCardBadgeText)
 *
 * Passive view: renders what is pushed via showInfoCard / hideInfoCard and reports intent through
 * onInfoCardPinched. It holds no domain state. Shared builders + palette: CodeCitySharedUI.ts.
 * Targets UIKit 4.0.0 / InteractionKit 4.0.0 / LS 5.25.
 * Size (>400 lines): one surface with four nested Flex layouts, the hint/badge footer swap, anchored
 * billboard placement and commit ellipsizing; the 10-arg builder calls are wrapped one arg per line.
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
  TEXT_DELETED,
  TEXT_HINT,
  TEXT_PRIMARY,
  TEXT_SECONDARY,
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
  makeRow,
  makeText,
  setBackingHover
} from "./CodeCitySharedUI"

export interface CodeCityInfoCardData {
  fileName: string
  path: string
  additions: number
  deletions: number
  commitMessage: string
  status: string
  checked: boolean
}

// ─── Constants ──────────────────────────────────────────────────────────────

const LOG_TAG = "[CodeCityInfoCardUI]"
const ROOT_NAME = "InfoCard"

const CARD_W = 12
const CARD_H = 6
const CARD_RADIUS = 0.6
const PAD_X = 0.6
const PAD_Y = 0.45
const ROW_GAP = 0.15
const INNER_W = CARD_W - 2 * PAD_X // 10.8

// Column budget: 1.1 + 0.75 + 1.5 + 0.8 + 3 * 0.15 = 4.6 <= CARD_H - 2 * PAD_Y = 5.1
const HEADER_H = 1.1
const HEADER_GAP = 0.3
const TITLE_W = 7.4
const STATS_W = 3.1
const PATH_H = 0.75
const COMMIT_H = 1.5
const FOOTER_H = 0.8
const BADGE_W = 3.6
const BADGE_GAP = 0.25
const BADGE_ICON_CM = 0.7
const BADGE_TEXT_W = 2.65

const SIZE_TITLE = 32
const SIZE_STATS = 28
const SIZE_CAPTION = 24
const SIZE_BADGE = 24

// ~2 wrapped lines at SIZE_CAPTION across INNER_W (ASCII = 1 unit, other = 2 units).
const COMMIT_BUDGET_UNITS = 72
const COMMIT_CUT_UNITS = 68
const ELLIPSIS = "…"

const DEFAULT_HINT_TEXT = "한 번 더 집으면 확인"
const DEFAULT_BADGE_TEXT = "확인함"

// ─── Pure formatting ────────────────────────────────────────────────────────

function safeCount(n: unknown): number {
  const v = Math.round(Number(n))
  if (!isFinite(v)) return 0
  return Math.max(0, v)
}

function formatStats(additions: unknown, deletions: unknown): string {
  return "+" + safeCount(additions) + " / -" + safeCount(deletions)
}

function glyphUnits(ch: string): number {
  const cp = ch.codePointAt(0)
  return cp !== undefined && cp < 128 ? 1 : 2
}

/** First non-empty line of the message, ellipsized to ~2 wrapped lines. */
function formatCommit(message: string): string {
  let line = ""
  for (const l of message.split(/\r\n|\r|\n/)) {
    const trimmed = l.trim()
    if (trimmed.length > 0) {
      line = trimmed
      break
    }
  }
  const chars = Array.from(line)
  let total = 0
  for (const ch of chars) total += glyphUnits(ch)
  if (total <= COMMIT_BUDGET_UNITS) return line
  let used = 0
  let out = ""
  for (const ch of chars) {
    const w = glyphUnits(ch)
    if (used + w > COMMIT_CUT_UNITS) break
    out += ch
    used += w
  }
  return out.replace(/\s+$/, "") + ELLIPSIS
}

// ─── Component ──────────────────────────────────────────────────────────────

@component
export class CodeCityInfoCardUI extends BaseScriptComponent {
  @input
  @hint("Footer hint shown while the file is not yet checked.")
  hintText: string = "한 번 더 집으면 확인"

  @input
  @hint("Footer badge label shown once the file is checked.")
  badgeText: string = "확인함"

  @input
  @allowUndefined
  @hint(
    "Hangul-capable font for every Text in this module (e.g. Noto Sans KR). Unset = engine default font with its built-in Noto CJK fallback."
  )
  font: Font

  private readonly pinchedEvent = new Event<void>()
  public readonly onInfoCardPinched: PublicApi<void> = this.pinchedEvent.publicApi()

  private root: SceneObject | null = null
  private built: boolean = false

  private canvasController: CanvasController | null = null
  private backing: RoundedRectangle | null = null
  private button: Button | null = null

  private outerFlex: FlexLayout | null = null
  private headerFlex: FlexLayout | null = null
  private footerFlex: FlexLayout | null = null
  private badgeFlex: FlexLayout | null = null

  private titleText: Text | null = null
  private statsText: Text | null = null
  private pathText: Text | null = null
  private commitText: Text | null = null
  private hintLabel: Text | null = null
  private badgeLabel: Text | null = null

  private hintObject: SceneObject | null = null
  private badgeObject: SceneObject | null = null
  private hintItem: FlexItem | null = null
  private badgeItem: FlexItem | null = null
  private footerShowsBadge: boolean = false

  private anchorLocal: vec3 = vec3.zero()
  private hasAnchor: boolean = false

  private lateUpdate: LateUpdateEvent | null = null
  private readonly camera = new WorldCameraLookup(LOG_TAG, "InfoCard will not face the camera.")
  private placementWarned: boolean = false

  onAwake(): void {
    this.lateUpdate = this.createEvent("LateUpdateEvent")
    this.lateUpdate.bind(() => this.onLateUpdate())
    this.lateUpdate.enabled = false

    const root = findDirectChild(this.sceneObject, ROOT_NAME)
    if (!root) {
      print(LOG_TAG + " " + ROOT_NAME + " not found under CityUI. Check scene wiring.")
      return
    }
    this.root = root

    // Build while enabled, then start hidden.
    if (!root.enabled) root.enabled = true
    try {
      this.build(root)
      this.built = true
    } catch (e) {
      this.built = false
      print(LOG_TAG + " InfoCard build failed: " + e)
    }
    if (this.built) this.forceLayouts()
    root.enabled = false
  }

  // ─── Public API (frozen contract) ─────────────────────────────────────────

  /** Shows (or updates, when already visible) the card. anchorLocal = card bottom-center in CityUI-local cm. */
  public showInfoCard(data: CodeCityInfoCardData, anchorLocal: vec3): void {
    const root = this.liveRoot()
    if (!root || !this.built) return
    try {
      if (!data) {
        print(LOG_TAG + " showInfoCard called without data; ignored.")
        return
      }
      if (anchorLocal) {
        this.anchorLocal = new vec3(anchorLocal.x, anchorLocal.y, anchorLocal.z)
        this.hasAnchor = true
      } else if (!this.hasAnchor) {
        print(LOG_TAG + " showInfoCard called without an anchor; ignored.")
        return
      }

      this.writeContent(data)

      const wasHidden = !root.enabled
      if (wasHidden) root.enabled = true
      this.forceLayouts()
      if (wasHidden) setBackingHover(this.backing, false)
      if (this.lateUpdate) this.lateUpdate.enabled = true
      this.place()
    } catch (e) {
      print(LOG_TAG + " showInfoCard failed: " + e)
    }
  }

  public hideInfoCard(): void {
    const root = this.liveRoot()
    if (this.lateUpdate) this.lateUpdate.enabled = false
    if (!root) return
    try {
      root.enabled = false
      setBackingHover(this.backing, false)
    } catch (e) {
      print(LOG_TAG + " hideInfoCard failed: " + e)
    }
  }

  public isInfoCardVisible(): boolean {
    const root = this.liveRoot()
    return root !== null && root.enabled
  }

  /** The resolved InfoCard surface root, or null when the scene wiring is missing. */
  public getInfoCardRoot(): SceneObject | null {
    return this.liveRoot()
  }

  /** Card frame size in cm (width, height). */
  public getCardSizeCm(): vec2 {
    return new vec2(CARD_W, CARD_H)
  }

  // ─── Build ────────────────────────────────────────────────────────────────

  private build(root: SceneObject): void {
    const font = this.font && !isNull(this.font) ? this.font : undefined
    const L = HorizontalAlignment.Left

    // 1. Canvas first (World units, hierarchy sorting = paint order).
    this.canvasController = ensureCanvas(root, CARD_W, CARD_H, LOG_TAG)

    // 2. Backing frame (paints first, z -0.05).
    this.backing = makeBacking(root, "InfoCardBacking", CARD_W, CARD_H, CARD_RADIUS)

    // 3. UIKit Button on the root itself = the one and only Interactable.
    const btn = root.createComponent(Button.getTypeName()) as Button
    btn.setVariant({theme: "System3", shape: "Rectangle", style: "Ghost"})
    btn.size = new vec3(CARD_W, CARD_H, 1)
    btn.colliderFitElement = false
    btn.colliderSize = new vec3(CARD_W, CARD_H, 1)
    btn.colliderCenter = new vec3(0, 0, -0.5)
    btn.playAudio = false
    btn.initialize()
    btn.onTriggerUp.add(() => this.pinchedEvent.invoke())
    btn.onHoverEnter.add(() => setBackingHover(this.backing, true))
    btn.onHoverExit.add(() => setBackingHover(this.backing, false))
    this.button = btn

    // 4. Content layer (single absolute +Z) with the outer column.
    const content = makeContent(root, "InfoCardContent")
    const outer = makeFlex(
      content,
      FlexDirection.Column,
      CARD_W,
      CARD_H,
      ROW_GAP,
      PAD_X,
      PAD_Y,
      FlexJustify.Center,
      FlexAlign.Start
    )
    this.outerFlex = outer

    // Header row: title | stats.
    const header = makeRow(content, "InfoCardHeader", INNER_W, HEADER_H, HEADER_GAP, FlexJustify.Start, FlexAlign.Center)
    this.headerFlex = header.flex
    const shrink = HorizontalOverflow.Shrink
    const title = makeText(header.so, "InfoCardTitle", "", SIZE_TITLE, TITLE_W, HEADER_H, TEXT_PRIMARY, L, shrink, font)
    const stats = makeText(
      header.so,
      "InfoCardStats",
      formatStats(0, 0),
      SIZE_STATS,
      STATS_W,
      HEADER_H,
      ACCENT_AMBER,
      HorizontalAlignment.Right,
      shrink,
      font
    )
    header.flex.addItems([title.item, stats.item])
    this.titleText = title.text
    this.statsText = stats.text

    // Path (front-ellipsized so the file end stays visible).
    const path = makeText(
      content,
      "InfoCardPath",
      "",
      SIZE_CAPTION,
      INNER_W,
      PATH_H,
      TEXT_SECONDARY,
      L,
      HorizontalOverflow.EllipsisFront,
      font
    )
    this.pathText = path.text

    // Commit (wraps to 2 lines, top-aligned).
    const commit = makeText(
      content,
      "InfoCardCommit",
      "",
      SIZE_CAPTION,
      INNER_W,
      COMMIT_H,
      TEXT_PRIMARY,
      L,
      HorizontalOverflow.Wrap,
      font
    )
    commit.text.verticalAlignment = VerticalAlignment.Top
    this.commitText = commit.text

    // Footer row: hint XOR badge (exactly one registered at a time).
    const footer = makeRow(content, "InfoCardFooter", INNER_W, FOOTER_H, 0, FlexJustify.Start, FlexAlign.Center)
    this.footerFlex = footer.flex

    const hint = makeText(
      footer.so,
      "InfoCardHint",
      this.resolveHintText(),
      SIZE_CAPTION,
      INNER_W,
      FOOTER_H,
      TEXT_HINT,
      L,
      HorizontalOverflow.Ellipsis,
      font
    )
    this.hintLabel = hint.text
    this.hintObject = hint.text.getSceneObject()
    this.hintItem = hint.item

    const badge = makeRow(footer.so, "InfoCardBadge", BADGE_W, FOOTER_H, BADGE_GAP, FlexJustify.Start, FlexAlign.Center)
    this.badgeFlex = badge.flex
    this.badgeObject = badge.so
    this.badgeItem = badge.item
    const badgeItems: FlexItem[] = []
    const checkTex = this.loadCheckIcon()
    if (checkTex) {
      badgeItems.push(makeIcon(badge.so, "InfoCardBadgeIcon", checkTex, BADGE_ICON_CM, ACCENT_DONE).item)
    }
    const badgeText = makeText(
      badge.so,
      "InfoCardBadgeText",
      this.resolveBadgeText(),
      SIZE_BADGE,
      BADGE_TEXT_W,
      FOOTER_H,
      ACCENT_DONE,
      L,
      shrink,
      font
    )
    badgeItems.push(badgeText.item)
    badge.flex.addItems(badgeItems)
    this.badgeLabel = badgeText.text

    footer.flex.addItems([hint.item])
    this.footerShowsBadge = false
    badge.so.enabled = false
    hint.text.getSceneObject().enabled = true

    outer.addItems([header.item, path.item, commit.item, footer.item])
  }

  // ─── Content ──────────────────────────────────────────────────────────────

  private writeContent(data: CodeCityInfoCardData): void {
    const status = String(data.status ?? "")
      .trim()
      .toLowerCase()
    if (this.titleText) {
      this.titleText.text = String(data.fileName ?? "")
      this.titleText.textFill.color = copy4(status === "deleted" ? TEXT_DELETED : TEXT_PRIMARY)
    }
    if (this.statsText) this.statsText.text = formatStats(data.additions, data.deletions)
    if (this.pathText) this.pathText.text = String(data.path ?? "")
    if (this.commitText) this.commitText.text = formatCommit(String(data.commitMessage ?? ""))
    if (this.hintLabel) this.hintLabel.text = this.resolveHintText()
    if (this.badgeLabel) this.badgeLabel.text = this.resolveBadgeText()
    this.applyChecked(data.checked === true)
  }

  /** Swaps which footer cell is registered with the footer layout (disabled items still take space). */
  private applyChecked(checked: boolean): void {
    const footer = this.footerFlex
    const hintItem = this.hintItem
    const badgeItem = this.badgeItem
    const hintObject = this.hintObject
    const badgeObject = this.badgeObject
    if (!footer || !hintItem || !badgeItem || !hintObject || !badgeObject) return
    try {
      if (checked !== this.footerShowsBadge) {
        if (checked) {
          footer.removeItems([hintItem])
          footer.addItems([badgeItem])
        } else {
          footer.removeItems([badgeItem])
          footer.addItems([hintItem])
        }
        this.footerShowsBadge = checked
      }
      hintObject.enabled = !checked
      badgeObject.enabled = checked
    } catch (e) {
      print(LOG_TAG + " footer swap failed: " + e)
    }
  }

  /** Lays out outermost-first so the first shown frame is correct. */
  private forceLayouts(): void {
    const layouts = [this.outerFlex, this.headerFlex, this.footerFlex, this.badgeFlex]
    for (const layout of layouts) forceLayoutSafe(layout, ROOT_NAME, LOG_TAG)
  }

  // ─── Billboard placement ──────────────────────────────────────────────────

  private onLateUpdate(): void {
    const root = this.liveRoot()
    if (!root || !root.enabled) {
      if (this.lateUpdate) this.lateUpdate.enabled = false
      return
    }
    this.place()
  }

  /** Bottom-center of the card on the anchor, card +Z facing the camera. */
  private place(): void {
    const root = this.liveRoot()
    if (!root || !this.hasAnchor) return
    try {
      const t = root.getTransform()
      const worldAnchor = this.sceneObject.getTransform().getWorldTransform().multiplyPoint(this.anchorLocal)
      let rot = t.getWorldRotation()
      const camT = this.camera.get()
      if (camT) {
        const facing = billboardRotation(worldAnchor, camT.getWorldPosition())
        if (facing) {
          rot = facing
          t.setWorldRotation(rot)
        }
      }
      const lift = (CARD_H / 2) * t.getWorldScale().y
      t.setWorldPosition(worldAnchor.add(rot.multiplyVec3(vec3.up()).uniformScale(lift)))
    } catch (e) {
      if (!this.placementWarned) {
        print(LOG_TAG + " placement failed: " + e)
        this.placementWarned = true
      }
    }
  }

  // ─── Utilities ────────────────────────────────────────────────────────────

  private liveRoot(): SceneObject | null {
    const root = this.root
    if (!root || isNull(root)) return null
    return root
  }

  private resolveHintText(): string {
    return this.hintText && this.hintText.length > 0 ? this.hintText : DEFAULT_HINT_TEXT
  }

  private resolveBadgeText(): string {
    return this.badgeText && this.badgeText.length > 0 ? this.badgeText : DEFAULT_BADGE_TEXT
  }

  private loadCheckIcon(): Texture | null {
    try {
      const tex = requireAsset("../Icons/check_circle.png") as Texture
      if (tex) return tex
    } catch (e) {
      // logged below
    }
    print(LOG_TAG + " icon missing: ../Icons/check_circle.png (badge falls back to text only)")
    return null
  }
}
