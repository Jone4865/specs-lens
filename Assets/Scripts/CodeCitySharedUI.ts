/**
 * CodeCitySharedUI — shared composition helpers + palette for the CodeCity UI modules
 * (CodeCityInfoCardUI, CodeCityPlateHudUI). Plain module, no @component.
 *
 * Owns: the surface palette (deep slate-teal backing so white text is the brightest element),
 * Text / Image / Flex / RoundedRectangle builders, Canvas ensure, and the world-camera lookup used
 * by both modules' billboarding. Asset loading (requireAsset) stays in the calling module so icon
 * paths resolve relative to that file. Targets UIKit 4.0.0 / InteractionKit 4.0.0 / LS 5.25.
 */
import {RoundedRectangle} from "UIKit.lspkg/Scripts/Visuals/RoundedRectangle/RoundedRectangle"
import {FlexLayout} from "UIKit.lspkg/Scripts/Components/Layout2D/Flex/FlexLayout"
import {FlexItem} from "UIKit.lspkg/Scripts/Components/Layout2D/Flex/FlexItem"
import {FlexDirection, FlexJustify, FlexAlign} from "UIKit.lspkg/Scripts/Components/Layout2D/Flex/FlexTypes"
import {CanvasController} from "UIKit.lspkg/Scripts/Utility/CanvasController"
import {createChildSceneObjectWithParentLayer} from "UIKit.lspkg/Scripts/Utility/SceneUtilities"
import {IMAGE_MATERIAL_ASSET} from "UIKit.lspkg/Scripts/Utility/Assets"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"

// ─── Depth layers (Canvas per root + one absolute +Z content layer) ───────────

export const BACKING_Z = -0.05
export const CONTENT_Z = 0.1
const BORDER_CM = 0.06

// ─── Palette ──────────────────────────────────────────────────────────────────
// Deep translucent slate-teal backing + thin light-cyan border. On the additive display the dim
// fill renders faint; the text stays the brightest element on every surface.

export const FRAME_FILL = new vec4(0.1, 0.22, 0.3, 0.85)
export const FRAME_BORDER = new vec4(0.62, 0.92, 1.0, 0.7)
export const FRAME_FILL_HOVER = new vec4(0.16, 0.3, 0.38, 0.9)
export const FRAME_BORDER_HOVER = new vec4(1.0, 0.78, 0.35, 1.0)
export const TEXT_PRIMARY = new vec4(1.0, 1.0, 1.0, 1.0)
export const TEXT_SECONDARY = new vec4(0.9, 0.97, 1.0, 1.0)
export const TEXT_HINT = new vec4(0.68, 0.94, 1.0, 1.0)
export const TEXT_DELETED = new vec4(1.0, 0.8, 0.84, 1.0)
export const ACCENT_AMBER = new vec4(1.0, 0.8, 0.4, 1.0)
export const ACCENT_DONE = new vec4(0.62, 1.0, 0.78, 1.0)
export const ICON_DEFAULT = new vec4(0.94, 0.98, 1.0, 1.0)

/** RoundedRectangle / textFill keep the vec4 by reference: hand out copies so constants stay immutable. */
export function copy4(c: vec4): vec4 {
  return new vec4(c.x, c.y, c.z, c.w)
}

// ─── Builders ─────────────────────────────────────────────────────────────────

export type TextCell = {text: Text; item: FlexItem}
export type IconCell = {image: Image; item: FlexItem}
export type FlexRow = {so: SceneObject; item: FlexItem; flex: FlexLayout}

export function makeFlexItem(so: SceneObject, w: number, h: number): FlexItem {
  const item = so.createComponent(FlexItem.getTypeName()) as FlexItem
  item.overrideWidth = w
  item.overrideHeight = h
  item.flexShrink = 0
  return item
}

export function makeText(
  parent: SceneObject,
  name: string,
  value: string,
  size: number,
  w: number,
  h: number,
  color: vec4,
  align: HorizontalAlignment,
  overflow: HorizontalOverflow,
  font: Font | undefined
): TextCell {
  const so = createChildSceneObjectWithParentLayer(name, parent)
  const t = so.createComponent("Component.Text") as Text
  if (font) t.font = font
  t.text = value
  t.size = size
  t.depthTest = true
  t.horizontalAlignment = align
  t.verticalAlignment = VerticalAlignment.Center
  t.horizontalOverflow = overflow
  t.verticalOverflow = VerticalOverflow.Truncate
  t.layoutRect = Rect.create(-w / 2, w / 2, -h / 2, h / 2)
  t.textFill.color = copy4(color)
  return {text: t, item: makeFlexItem(so, w, h)}
}

export function makeIcon(parent: SceneObject, name: string, tex: Texture, sizeCm: number, tint: vec4): IconCell {
  const so = createChildSceneObjectWithParentLayer(name, parent)
  const img = so.createComponent("Component.Image") as Image
  img.mainMaterial = IMAGE_MATERIAL_ASSET.clone()
  img.mainPass.baseTex = tex
  img.mainPass.baseColor = copy4(tint)
  img.mainPass.depthTest = true
  img.mainPass.depthWrite = false
  so.getTransform().setLocalScale(new vec3(sizeCm, sizeCm, 1))
  return {image: img, item: makeFlexItem(so, sizeCm, sizeCm)}
}

export function makeFlex(
  so: SceneObject,
  dir: FlexDirection,
  w: number,
  h: number,
  gap: number,
  padX: number,
  padY: number,
  justify: FlexJustify,
  align: FlexAlign
): FlexLayout {
  const flex = so.createComponent(FlexLayout.getTypeName()) as FlexLayout
  flex.autoDiscoverItemsOnStart = false
  flex.direction = dir
  flex.width = w
  flex.height = h
  if (dir === FlexDirection.Row) flex.columnGap = gap
  else flex.rowGap = gap
  flex.paddingLeft = padX
  flex.paddingRight = padX
  flex.paddingTop = padY
  flex.paddingBottom = padY
  flex.justifyContent = justify
  flex.alignItems = align
  return flex
}

/** Nested row: its own FlexItem (sized in the parent layout) + a Row FlexLayout for its children. */
export function makeRow(
  parent: SceneObject,
  name: string,
  w: number,
  h: number,
  gap: number,
  justify: FlexJustify,
  align: FlexAlign
): FlexRow {
  const so = createChildSceneObjectWithParentLayer(name, parent)
  const item = makeFlexItem(so, w, h)
  const flex = makeFlex(so, FlexDirection.Row, w, h, gap, 0, 0, justify, align)
  return {so: so, item: item, flex: flex}
}

/** Content layer: the single absolute +Z node every surface's content hangs from. */
export function makeContent(parent: SceneObject, name: string): SceneObject {
  const so = createChildSceneObjectWithParentLayer(name, parent)
  so.getTransform().setLocalPosition(new vec3(0, 0, CONTENT_Z))
  return so
}

/** Backing plate at BACKING_Z with the shared palette (paints first under the root Canvas). */
export function makeBacking(parent: SceneObject, name: string, w: number, h: number, radius: number): RoundedRectangle {
  const so = createChildSceneObjectWithParentLayer(name, parent)
  so.getTransform().setLocalPosition(new vec3(0, 0, BACKING_Z))
  const rr = so.createComponent(RoundedRectangle.getTypeName()) as RoundedRectangle
  rr.size = new vec2(w, h)
  rr.cornerRadius = radius
  rr.gradient = false
  rr.backgroundColor = copy4(FRAME_FILL)
  rr.border = true
  rr.borderSize = BORDER_CM
  rr.borderColor = copy4(FRAME_BORDER)
  rr.initialize()
  return rr
}

/** Amber hover highlight (border + slightly brighter fill) on a backing made by makeBacking. */
export function setBackingHover(rr: RoundedRectangle | null, hover: boolean): void {
  if (!rr || isNull(rr)) return
  rr.backgroundColor = copy4(hover ? FRAME_FILL_HOVER : FRAME_FILL)
  rr.borderColor = copy4(hover ? FRAME_BORDER_HOVER : FRAME_BORDER)
}

// Amber call-to-action face (InfoCard 확인하기). Warm mid-tone fill so the white label stays the brightest
// element on the additive display; hover brightens fill + border like the 전체 button's amber highlight.
export const ACCENT_FILL = new vec4(0.42, 0.27, 0.05, 0.9)
export const ACCENT_FILL_HOVER = new vec4(0.6, 0.4, 0.1, 0.95)
export const ACCENT_BORDER = new vec4(0.95, 0.72, 0.3, 0.85)
export const ACCENT_BORDER_HOVER = new vec4(1.0, 0.88, 0.5, 1.0)

/** Idle/hover colors for an amber call-to-action backing made by makeBacking. */
export function setAccentHover(rr: RoundedRectangle | null, hover: boolean): void {
  if (!rr || isNull(rr)) return
  rr.backgroundColor = copy4(hover ? ACCENT_FILL_HOVER : ACCENT_FILL)
  rr.borderColor = copy4(hover ? ACCENT_BORDER_HOVER : ACCENT_BORDER)
}

/** World-unit Canvas on a surface root (hierarchy sorting = paint order). Null + log on failure. */
export function ensureCanvas(root: SceneObject, w: number, h: number, tag: string): CanvasController | null {
  try {
    const controller = new CanvasController(root)
    controller.ensure(new vec2(w, h))
    return controller
  } catch (e) {
    print(`${tag} ${root.name}: Canvas ensure failed (${e}). Continuing without a local Canvas.`)
    return null
  }
}

/** Returns false (and logs once per caller-held flag) when forceLayout throws. */
export function forceLayoutSafe(flex: FlexLayout | null, label: string, tag: string): boolean {
  if (!flex || isNull(flex)) return true
  try {
    flex.forceLayout()
    return true
  } catch (e) {
    print(`${tag} ${label}: forceLayout failed (${e}).`)
    return false
  }
}

// ─── Scene + camera ───────────────────────────────────────────────────────────

export function findDirectChild(parent: SceneObject, name: string): SceneObject | null {
  const count = parent.getChildrenCount()
  for (let i = 0; i < count; i++) {
    const child = parent.getChild(i)
    if (child && !isNull(child) && child.name === name) return child
  }
  return null
}

/** Cached world-camera Transform (InteractionKit WorldCameraFinderProvider); warns once when missing. */
export class WorldCameraLookup {
  private cached: Transform | null = null
  private warned: boolean = false

  constructor(
    private readonly tag: string,
    private readonly missingNote: string
  ) {}

  get(): Transform | null {
    if (this.cached && !isNull(this.cached)) return this.cached
    this.cached = null
    let err = ""
    try {
      const provider = WorldCameraFinderProvider.getInstance()
      const t = provider ? provider.getTransform() : null
      if (t && !isNull(t)) {
        this.cached = t
        return t
      }
    } catch (e) {
      err = ` (${e})`
    }
    if (!this.warned) {
      this.warned = true
      print(`${this.tag} world camera not found${err}; ${this.missingNote}`)
    }
    return null
  }
}

/** World rotation turning +Z from `from` toward `camPos` with world-up; null when degenerate. */
export function billboardRotation(from: vec3, camPos: vec3): quat | null {
  const toCam = camPos.sub(from)
  if (toCam.length <= 0.001) return null
  const dir = toCam.normalize()
  if (Math.abs(dir.y) > 0.999) return null // camera straight above/below: lookAt with world-up degenerates
  return quat.lookAt(dir, vec3.up())
}
