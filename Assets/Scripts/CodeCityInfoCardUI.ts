/**
 * CodeCityInfoCardUI — passive world-space info card for one CodeCity building.
 *
 * Lives on CityUI (CodeCity/DeskRoot/CityAnchor/CityUI). Resolves the scene-authored surface root
 * `InfoCard` (direct child of this.sceneObject) and builds its content at onAwake:
 *   InfoCard (Canvas 12x6.5, UIKit Button "Ghost" = body Interactable -> onInfoCardPinched = "fold")
 *     ├─ InfoCardBacking   RoundedRectangle 12x6.5 (z -0.05)
 *     └─ InfoCardContent   outer column FlexLayout (z +0.1)
 *          ├─ InfoCardHeader  row: InfoCardTitle | InfoCardStats
 *          ├─ InfoCardPath
 *          ├─ InfoCardCommit
 *          └─ InfoCardFooter  row: InfoCardConfirm  XOR  InfoCardBadge (InfoCardBadgeIcon + InfoCardBadgeText)
 *               ├─ InfoCardHint     legacy, always hidden + never registered (kept for name lookups)
 *               └─ InfoCardConfirm  UIKit Button "Ghost" = 2nd Interactable -> onConfirmPressed
 *                    ├─ InfoCardConfirmBacking  amber RoundedRectangle 10.8x1.3 (local z -0.05)
 *                    └─ InfoCardConfirmLabel    "확인하기" (local z +0.05)
 *
 * The confirm collider sits in FRONT of the body collider (body: card z -1.0..0.0; confirm: card z
 * +0.05..+0.85), so a pinch on the button hits it first. UIKit Elements act only on the Target phase,
 * so the bubbled-up event never reaches the body's onTriggerUp: one pinch = one event.
 *
 * Passive view: renders what is pushed via showInfoCard / hideInfoCard and reports intent through
 * onInfoCardPinched (fold) and onConfirmPressed (review). It holds no domain state. Shared builders +
 * palette: CodeCitySharedUI.ts.
 * Targets UIKit 4.0.0 / InteractionKit 4.0.0 / LS 5.25.
 * Size (>400 lines): one surface with four nested Flex layouts, a nested 확인하기 Button, the confirm/badge footer swap, anchored
 * billboard placement and commit fitting (size step-down + ellipsizing); the 10-arg builder calls are
 * wrapped one arg per line.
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
  makeFlexItem,
  makeIcon,
  makeRow,
  makeText,
  setAccentHover,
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
  /** True for binary files (png/wav/jpg…): stats show the binary label instead of "+0 / -0". */
  binary?: boolean
}

// ─── Constants ──────────────────────────────────────────────────────────────

const LOG_TAG = "[CodeCityInfoCardUI]"
const ROOT_NAME = "InfoCard"

const CONFIRM_NAME = "InfoCardConfirm"

const CARD_W = 12
const CARD_H = 6.5 // +0.5 cm over the original 6 cm to fit the 1.3 cm 확인하기 button
const CARD_RADIUS = 0.6
const PAD_X = 0.6
const PAD_Y = 0.35
const ROW_GAP = 0.1
const INNER_W = CARD_W - 2 * PAD_X // 10.8

// Column budget: 1.1 + 0.75 + 2.3 + 1.3 + 3 * 0.1 = 5.75 <= CARD_H - 2 * PAD_Y = 5.8
const HEADER_H = 1.1
const HEADER_GAP = 0.3
const TITLE_W = 7.4
const STATS_W = 3.1
const PATH_H = 0.75
const COMMIT_H = 2.3
const FOOTER_H = 1.3
const BADGE_ROW_H = 0.8
const BADGE_W = 3.6
const BADGE_GAP = 0.25
const BADGE_ICON_CM = 0.7
const BADGE_TEXT_W = 2.65

// 확인하기 button: full inner width, own collider in front of the body collider.
// InfoCardConfirm sits in the content layer (card z +0.1); collider center local +0.35 => card z +0.45,
// depth 0.8 => card z +0.05..+0.85. Body collider: center -0.5, depth 1 => card z -1.0..0.0.
const CONFIRM_W = INNER_W
const CONFIRM_H = FOOTER_H
const CONFIRM_RADIUS = 0.45
const CONFIRM_COLLIDER_Z = 0.35
const CONFIRM_COLLIDER_DEPTH = 0.8
const CONFIRM_LABEL_Z = 0.05
const CONFIRM_LABEL_INSET = 0.3

const SIZE_TITLE = 32
const SIZE_STATS = 28
const SIZE_CAPTION = 24
const SIZE_BADGE = 24
const SIZE_CONFIRM = 30

// Commit fitting. em (cm) = size / 43.886; ~0.55 em per ASCII glyph (1 unit), ~1 em otherwise (2 units).
// Line advance ~1.45 em, so in COMMIT_H = 2.3 cm: 24 holds 2 lines (1.58 cm), 21 and 19 hold 3 (2.08 / 1.88 cm).
// First step whose greedy word-wrap fits wins; past the last step the line is ellipsized to 3 lines at 19.
const EM_CM_PER_SIZE = 1 / 43.886
const ASCII_EM = 0.55
const WRAP_SAFETY = 0.94
const COMMIT_STEPS: ReadonlyArray<{size: number; lines: number}> = [
  {size: 24, lines: 2},
  {size: 21, lines: 3},
  {size: 19, lines: 3}
]
const ELLIPSIS = "…"

const DEFAULT_CONFIRM_TEXT = "확인하기"
const DEFAULT_BADGE_TEXT = "확인함"
const DEFAULT_BINARY_TEXT = "이진 파일"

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

function textUnits(s: string): number {
  let u = 0
  for (const ch of Array.from(s)) u += glyphUnits(ch)
  return u
}

/** Glyph units that fit on one INNER_W line at this Text.size (with a safety margin). */
function unitsPerLine(size: number): number {
  return Math.max(1, Math.floor((INNER_W / (ASCII_EM * size * EM_CM_PER_SIZE)) * WRAP_SAFETY))
}

/** Greedy word-wrap line count; words longer than a line are hard-broken. */
function wrappedLineCount(text: string, perLine: number): number {
  let lines = 1
  let used = 0
  for (const word of text.split(/\s+/)) {
    if (word.length === 0) continue
    let w = textUnits(word)
    const need = used === 0 ? w : used + 1 + w
    if (need <= perLine) {
      used = need
      continue
    }
    if (used > 0) lines += 1
    while (w > perLine) {
      lines += 1
      w -= perLine
    }
    used = w
  }
  return lines
}

function firstLine(message: string): string {
  for (const l of message.split(/\r\n|\r|\n/)) {
    const trimmed = l.trim()
    if (trimmed.length > 0) return trimmed
  }
  return ""
}

/** Longest prefix (+ ellipsis) that wraps within maxLines. */
function ellipsizeToLines(line: string, perLine: number, maxLines: number): string {
  const chars = Array.from(line)
  const cut = (n: number): string => chars.slice(0, n).join("").replace(/\s+$/, "") + ELLIPSIS
  let lo = 0
  let hi = chars.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (wrappedLineCount(cut(mid), perLine) <= maxLines) lo = mid
    else hi = mid - 1
  }
  return cut(lo)
}

/** First non-empty line of the message at the largest step size that fits; ellipsized only past the last step. */
function fitCommit(message: string): {text: string; size: number} {
  const line = firstLine(message)
  for (const step of COMMIT_STEPS) {
    if (wrappedLineCount(line, unitsPerLine(step.size)) <= step.lines) return {text: line, size: step.size}
  }
  const last = COMMIT_STEPS[COMMIT_STEPS.length - 1]
  return {text: ellipsizeToLines(line, unitsPerLine(last.size), last.lines), size: last.size}
}

// ─── Component ──────────────────────────────────────────────────────────────

@component
export class CodeCityInfoCardUI extends BaseScriptComponent {
  @input
  @hint("Legacy, unused: the footer now shows the 확인하기 button. InfoCardHint stays hidden and empty.")
  hintText: string = ""

  @input
  @hint("Label of the 확인하기 button shown in the footer while the file is not yet checked.")
  confirmText: string = "확인하기"

  @input
  @hint("Footer badge label shown once the file is checked.")
  badgeText: string = "확인함"

  @input
  @hint("Stats label shown instead of \"+A / -D\" for binary files.")
  binaryText: string = "이진 파일"

  @input
  @allowUndefined
  @hint(
    "Hangul-capable font for every Text in this module (e.g. Noto Sans KR). Unset = engine default font with its built-in Noto CJK fallback."
  )
  font: Font

  private readonly pinchedEvent = new Event<void>()
  /** Pinch on the card body (InfoCard) — means "fold the card". */
  public readonly onInfoCardPinched: PublicApi<void> = this.pinchedEvent.publicApi()

  private readonly confirmPressedEvent = new Event<void>()
  /** Pinch released on the 확인하기 button (InfoCardConfirm); once per pinch, only while it is visible. */
  public readonly onConfirmPressed: PublicApi<void> = this.confirmPressedEvent.publicApi()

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
  private badgeItem: FlexItem | null = null
  private footerShowsBadge: boolean = false

  private confirmObject: SceneObject | null = null
  private confirmItem: FlexItem | null = null
  private confirmButton: Button | null = null
  private confirmBacking: RoundedRectangle | null = null
  private confirmLabel: Text | null = null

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
      if (wasHidden) {
        setBackingHover(this.backing, false)
        setAccentHover(this.confirmBacking, false)
      }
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
      setAccentHover(this.confirmBacking, false)
    } catch (e) {
      print(LOG_TAG + " hideInfoCard failed: " + e)
    }
  }

  public isInfoCardVisible(): boolean {
    const root = this.liveRoot()
    return root !== null && root.enabled
  }

  /** True while the card is shown AND its 확인하기 button is shown (i.e. the file is not yet checked). */
  public isConfirmVisible(): boolean {
    const root = this.liveRoot()
    const confirm = this.confirmObject
    if (!root || !root.enabled || !this.built) return false
    return confirm !== null && !isNull(confirm) && confirm.enabled
  }

  /** The resolved InfoCard surface root, or null when the scene wiring is missing. */
  public getInfoCardRoot(): SceneObject | null {
    return this.liveRoot()
  }

  /** Card frame size in cm (width, height). */
  public getCardSizeCm(): vec2 {
    return new vec2(CARD_W, CARD_H)
  }

  /** Current InfoCardCommit Text.size (24, 21 or 19), or 0 before the card is built. */
  public getCommitTextSize(): number {
    return this.commitText ? this.commitText.size : 0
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

    // Commit (wraps to 2-3 lines, top-aligned; size stepped per message in writeContent).
    const commit = makeText(
      content,
      "InfoCardCommit",
      "",
      COMMIT_STEPS[0].size,
      INNER_W,
      COMMIT_H,
      TEXT_PRIMARY,
      L,
      HorizontalOverflow.Wrap,
      font
    )
    commit.text.verticalAlignment = VerticalAlignment.Top
    // Safety net only: fitCommit picks the size; Shrink keeps an underestimated wrap from losing a line.
    commit.text.verticalOverflow = VerticalOverflow.Shrink
    this.commitText = commit.text

    // Footer row: 확인하기 button XOR badge (exactly one registered at a time).
    const footer = makeRow(content, "InfoCardFooter", INNER_W, FOOTER_H, 0, FlexJustify.Start, FlexAlign.Center)
    this.footerFlex = footer.flex

    // Legacy hint line: kept as a named object for lookups, always hidden, empty, never registered.
    const hint = makeText(
      footer.so,
      "InfoCardHint",
      "",
      SIZE_CAPTION,
      INNER_W,
      BADGE_ROW_H,
      TEXT_HINT,
      L,
      HorizontalOverflow.Ellipsis,
      font
    )
    this.hintLabel = hint.text
    this.hintObject = hint.text.getSceneObject()
    this.hintObject.enabled = false

    this.buildConfirm(footer.so, font)

    const badge = makeRow(footer.so, "InfoCardBadge", BADGE_W, BADGE_ROW_H, BADGE_GAP, FlexJustify.Start, FlexAlign.Center)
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
      BADGE_ROW_H,
      ACCENT_DONE,
      L,
      shrink,
      font
    )
    badgeItems.push(badgeText.item)
    badge.flex.addItems(badgeItems)
    this.badgeLabel = badgeText.text

    if (this.confirmItem) footer.flex.addItems([this.confirmItem])
    this.footerShowsBadge = false
    badge.so.enabled = false
    if (this.confirmObject) this.confirmObject.enabled = true

    outer.addItems([header.item, path.item, commit.item, footer.item])
  }

  /**
   * InfoCardConfirm: full-width amber 확인하기 button in the footer, its own UIKit Button (2nd Interactable).
   * Paint order under the root Canvas: backing (local z -0.05) -> Button visual -> label (local z +0.05).
   */
  private buildConfirm(parent: SceneObject, font: Font | undefined): void {
    const so = createChildSceneObjectWithParentLayer(CONFIRM_NAME, parent)
    this.confirmObject = so

    this.confirmBacking = makeBacking(so, CONFIRM_NAME + "Backing", CONFIRM_W, CONFIRM_H, CONFIRM_RADIUS)
    setAccentHover(this.confirmBacking, false)

    try {
      const btn = so.createComponent(Button.getTypeName()) as Button
      btn.setVariant({theme: "System3", shape: "Rectangle", style: "Ghost"})
      btn.size = new vec3(CONFIRM_W, CONFIRM_H, 1)
      btn.colliderFitElement = false
      btn.colliderSize = new vec3(CONFIRM_W, CONFIRM_H, CONFIRM_COLLIDER_DEPTH)
      btn.colliderCenter = new vec3(0, 0, CONFIRM_COLLIDER_Z)
      btn.playAudio = false
      btn.initialize()
      btn.onTriggerUp.add(() => this.fireConfirm())
      btn.onHoverEnter.add(() => setAccentHover(this.confirmBacking, true))
      btn.onHoverExit.add(() => setAccentHover(this.confirmBacking, false))
      this.confirmButton = btn
    } catch (e) {
      print(LOG_TAG + " " + CONFIRM_NAME + ": Button setup failed (" + e + "); label renders but is not interactive.")
    }

    const labelSo = createChildSceneObjectWithParentLayer(CONFIRM_NAME + "Label", so)
    labelSo.getTransform().setLocalPosition(new vec3(0, 0, CONFIRM_LABEL_Z))
    const label = labelSo.createComponent("Component.Text") as Text
    if (font) label.font = font
    label.text = this.resolveConfirmText()
    label.size = SIZE_CONFIRM
    label.depthTest = true
    label.horizontalAlignment = HorizontalAlignment.Center
    label.verticalAlignment = VerticalAlignment.Center
    label.horizontalOverflow = HorizontalOverflow.Shrink
    label.verticalOverflow = VerticalOverflow.Truncate
    const halfW = CONFIRM_W / 2 - CONFIRM_LABEL_INSET
    label.layoutRect = Rect.create(-halfW, halfW, -CONFIRM_H / 2, CONFIRM_H / 2)
    label.textFill.color = copy4(TEXT_PRIMARY)
    this.confirmLabel = label

    this.confirmItem = makeFlexItem(so, CONFIRM_W, CONFIRM_H)
  }

  private fireConfirm(): void {
    if (!this.isConfirmVisible()) return
    try {
      this.confirmPressedEvent.invoke()
    } catch (e) {
      print(LOG_TAG + " onConfirmPressed listener threw (" + e + ").")
    }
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
    if (this.statsText) {
      this.statsText.text = data.binary === true ? this.resolveBinaryText() : formatStats(data.additions, data.deletions)
    }
    if (this.pathText) this.pathText.text = String(data.path ?? "")
    if (this.commitText) {
      const fitted = fitCommit(String(data.commitMessage ?? ""))
      this.commitText.size = fitted.size
      this.commitText.text = fitted.text
    }
    if (this.confirmLabel) this.confirmLabel.text = this.resolveConfirmText()
    if (this.badgeLabel) this.badgeLabel.text = this.resolveBadgeText()
    this.applyChecked(data.checked === true)
  }

  /**
   * Unchecked: InfoCardConfirm shown + registered, badge hidden. Checked: badge shown + registered,
   * InfoCardConfirm hidden. Swaps registration because disabled items still take layout space.
   */
  private applyChecked(checked: boolean): void {
    const footer = this.footerFlex
    const confirmItem = this.confirmItem
    const badgeItem = this.badgeItem
    const confirmObject = this.confirmObject
    const badgeObject = this.badgeObject
    if (!footer || !confirmItem || !badgeItem || !confirmObject || !badgeObject) return
    try {
      if (checked !== this.footerShowsBadge) {
        if (checked) {
          footer.removeItems([confirmItem])
          footer.addItems([badgeItem])
        } else {
          footer.removeItems([badgeItem])
          footer.addItems([confirmItem])
        }
        this.footerShowsBadge = checked
      }
      if (this.hintObject) this.hintObject.enabled = false
      confirmObject.enabled = !checked
      badgeObject.enabled = checked
      setAccentHover(this.confirmBacking, false)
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

  private resolveConfirmText(): string {
    return this.confirmText && this.confirmText.length > 0 ? this.confirmText : DEFAULT_CONFIRM_TEXT
  }

  private resolveBadgeText(): string {
    return this.badgeText && this.badgeText.length > 0 ? this.badgeText : DEFAULT_BADGE_TEXT
  }

  private resolveBinaryText(): string {
    return this.binaryText && this.binaryText.length > 0 ? this.binaryText : DEFAULT_BINARY_TEXT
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
