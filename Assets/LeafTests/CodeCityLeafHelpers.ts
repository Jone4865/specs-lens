/**
 * CodeCityLeafHelpers.ts — shared helpers for the 코드 도시 (Code City) LEAF scenarios.
 *
 * Test-only module. Reads the Lens through its public test surface (CodeCityMain.getState /
 * getBuildingInfo, CodeCityPlacementController.computeGhostCenter / isLaptopScreenClear) and the
 * deterministic SceneObject names from CodeCitySceneContracts. Never mutates Lens state except
 * through simulated pinches.
 *
 * Data-agnostic: every expectation is derived from the snapshot the running Lens actually shows
 * (CodeCityMain.getState().snapshotId resolved through the CodeCitySnapshots registry), never from
 * hard-coded file names or counts.
 */
import {DefaultLeafInteractor} from "Leaf.lspkg/Interactors/interactor/DefaultLeafInteractor"
import {findInteractableByName} from "Leaf.lspkg/Interactors/InteractableUtils"
import {findSceneObjectByName, findSceneObjects, sleep, waitUntil} from "Leaf.lspkg/Utils/common/Utils"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {CodeCityMain} from "../Scripts/CodeCityMain"
import {CodeCityPlacementController} from "../Scripts/CodeCityPlacementController"
import {changedPathsOf, getSnapshot, resolveSnapshotId} from "../Scripts/CodeCitySnapshots"
import {RepoFile, RepoSnapshot} from "../Scripts/CodeCity/Data/RepoSnapshot"

export const TAG = "[CodeCityLeaf]"
/** riseDurationSec is 1.2 s; pinches are ignored until phase === 'placed'. */
export const RISE_TIMEOUT_MS = 6000
/** Relayout (zoom) tween is 0.5 s and blocks pinches while it runs. */
export const ZOOM_SETTLE_MS = 800
/** Per-event timeout for simulated pinches, so a missing event fails instead of hanging. */
export const EVENT_TIMEOUT_MS = 3000
export const START_TIMEOUT_MS = 20000
/** The brief's minimum footprint of a changed building ("바닥이 최소 약 3cm"). */
export const MIN_CHANGED_FOOTPRINT_CM = 3

export function log(msg: string): void {
  print(TAG + " " + msg)
}

// ---------------------------------------------------------------------------
// Scene lookups
// ---------------------------------------------------------------------------

export function req(name: string): SceneObject {
  const so = findSceneObjectByName(name)
  if (!so) throw new Error(`SceneObject "${name}" not found`)
  return so
}

/** All SceneObjects whose name starts with `prefix` (whole scene, enabled or not). */
export function findByPrefix(prefix: string): SceneObject[] {
  return findSceneObjects((so: SceneObject) => (so.name.indexOf(prefix) === 0 ? so : undefined))
}

export function childNamed(parent: SceneObject, name: string): SceneObject {
  for (let i = 0; i < parent.getChildrenCount(); i++) {
    if (parent.getChild(i).name === name) return parent.getChild(i)
  }
  throw new Error(`"${parent.name}" has no child "${name}"`)
}

export function getMain(): CodeCityMain {
  const main = req("CodeCity").getComponent(CodeCityMain.getTypeName()) as CodeCityMain
  if (!main || isNull(main)) throw new Error("CodeCityMain component not found on SceneObject 'CodeCity'")
  return main
}

export function getPlacement(): CodeCityPlacementController {
  const p = req("CityAnchor").getComponent(CodeCityPlacementController.getTypeName()) as CodeCityPlacementController
  if (!p || isNull(p)) throw new Error("CodeCityPlacementController not found on 'CityAnchor'")
  return p
}

export function cameraPos(): vec3 {
  return WorldCameraFinderProvider.getInstance().getWorldPosition()
}

export function cameraForward(): vec3 {
  return WorldCameraFinderProvider.getInstance().getTransform().getWorldRotation().multiplyVec3(new vec3(0, 0, -1))
}

// ---------------------------------------------------------------------------
// Active snapshot (the data the running Lens shows)
// ---------------------------------------------------------------------------

/** Snapshot id the running Lens resolved (unknown ids fall back exactly like the Lens does). */
export function activeSnapshotId(main?: CodeCityMain): string {
  return resolveSnapshotId((main ? main : getMain()).getState().snapshotId)
}

export function activeSnapshot(main?: CodeCityMain): RepoSnapshot {
  return getSnapshot(activeSnapshotId(main))
}

export function snapshotFiles(): RepoFile[] {
  return activeSnapshot().files
}

export function isChanged(f: RepoFile): boolean {
  return f.status !== "unchanged"
}

/** Changed files in snapshot order (same rule as the Lens: changedPathsOf). */
export function changedFiles(): RepoFile[] {
  const snap = activeSnapshot()
  const paths = changedPathsOf(snap)
  return snap.files.filter((f) => paths.indexOf(f.path) >= 0)
}

export function unchangedFiles(): RepoFile[] {
  return activeSnapshot().files.filter((f) => !isChanged(f))
}

export function fileByPath(path: string): RepoFile {
  const f = activeSnapshot().files.find((x) => x.path === path)
  if (!f) throw new Error(`active snapshot has no file "${path}"`)
  return f
}

export function churnOf(f: RepoFile): number {
  return f.additions + f.deletions
}

/** Changed files sorted by churn desc, then path asc (deterministic choice of "the most changed"). */
export function changedByChurn(): RepoFile[] {
  return changedFiles()
    .slice()
    .sort((a, b) => (churnOf(b) !== churnOf(a) ? churnOf(b) - churnOf(a) : a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

export function fileNameOf(path: string): string {
  const i = path.lastIndexOf("/")
  return i < 0 ? path : path.substring(i + 1)
}

/** True when `path` lies anywhere under `folder` ('' contains everything). */
export function inFolder(path: string, folder: string): boolean {
  return folder === "" || path.indexOf(folder + "/") === 0
}

/** Direct child folder of `folder` containing `path`; null when the file is loose in `folder` (or outside it). */
export function childFolderOf(path: string, folder: string): string | null {
  if (!inFolder(path, folder)) return null
  const rel = folder === "" ? path : path.substring(folder.length + 1)
  const slash = rel.indexOf("/")
  if (slash < 0) return null
  return (folder ? folder + "/" : "") + rel.substring(0, slash)
}

/** Direct child folders of `folder` that contain files, sorted asc. */
export function childFoldersOf(folder: string): string[] {
  const out: string[] = []
  for (const f of snapshotFiles()) {
    const c = childFolderOf(f.path, folder)
    if (c !== null && out.indexOf(c) < 0) out.push(c)
  }
  return out.sort()
}

export function hasLooseFiles(folder: string): boolean {
  return snapshotFiles().some((f) => inFolder(f.path, folder) && childFolderOf(f.path, folder) === null)
}

/** District SceneObject name a file stands in when the view shows `folder`. */
export function districtNameFor(path: string, folder: string): string {
  const c = childFolderOf(path, folder)
  if (c !== null) return "District/" + c
  return folder === "" ? "District/(root)" : "District/" + folder + "/*"
}

/** Expected District/* names of the view of `folder`: one per child folder + the loose district. */
export function expectedDistrictNames(folder: string): string[] {
  const out = childFoldersOf(folder).map((c) => "District/" + c)
  if (hasLooseFiles(folder)) out.push(folder === "" ? "District/(root)" : "District/" + folder + "/*")
  return out.sort()
}

export function changedCountIn(folder: string): number {
  return changedFiles().filter((f) => inFolder(f.path, folder)).length
}

/** Child folder of `folder` with the most changed files (ties: name asc); null if none has a changed file. */
export function busiestChildFolder(folder: string): string | null {
  let best: string | null = null
  let bestN = 0
  for (const c of childFoldersOf(folder)) {
    const n = changedCountIn(c)
    if (n > bestN) {
      best = c
      bestN = n
    }
  }
  return best
}

/**
 * A two-level zoom path [outer, inner] with the most changed files in `inner`, where outer is a
 * top-level folder and inner one of its child folders. Null when the snapshot has no nested folder.
 */
export function nestedZoomPath(): string[] | null {
  let best: string[] | null = null
  let bestN = -1
  for (const outer of childFoldersOf("")) {
    for (const inner of childFoldersOf(outer)) {
      const n = changedCountIn(inner)
      if (n > bestN) {
        best = [outer, inner]
        bestN = n
      }
    }
  }
  return best
}

// ---------------------------------------------------------------------------
// Lens lifecycle
// ---------------------------------------------------------------------------

/** Waits until CodeCityMain finished its OnStart build (desk, ghost and hidden city exist). */
export async function waitForCityReady(): Promise<CodeCityMain> {
  await waitUntil(
    () => {
      const so = findSceneObjectByName("CodeCity")
      if (!so) return false
      const main = so.getComponent(CodeCityMain.getTypeName()) as CodeCityMain
      if (!main || isNull(main)) return false
      const files = getSnapshot(resolveSnapshotId(main.getState().snapshotId)).files
      return files.length > 0 && main.getBuildingInfo(files[0].path) !== null && findSceneObjectByName("PlateGhost") !== undefined
    },
    START_TIMEOUT_MS,
    () => "CodeCityMain never finished its OnStart build",
  )
  const main = getMain()
  const snap = activeSnapshot(main)
  log(`active snapshot '${activeSnapshotId(main)}' (${snap.repo} ${snap.base}..${snap.head}): ${snap.files.length} files, ${changedPathsOf(snap).length} changed`)
  return main
}

export function makeInteractor(): DefaultLeafInteractor {
  const it = new DefaultLeafInteractor("CodeCityLeafInteractor")
  it.eventTimeoutMs = EVENT_TIMEOUT_MS
  return it
}

/**
 * Simulated pinch (hover -> trigger start -> trigger end) on the enabled Interactable named `name`.
 * `selfHides`: the Lens hides or destroys the target in its own trigger-end handler (PlateGhost,
 * District/* plates and their DistrictHandle strips are destroyed on relayout, InfoCard,
 * OverviewButton). LEAF's post-trigger hover-exit bookkeeping can then time out or touch the
 * destroyed object. An error is tolerated ONLY if the target's onTriggerEnd has already fired (the
 * pinch itself completed); the caller then asserts on Lens state.
 */
export async function pinch(interactor: DefaultLeafInteractor, name: string, selfHides: boolean = false): Promise<void> {
  const target = findInteractableByName(name, undefined, true)
  if (!target) throw new Error(`No enabled Interactable on "${name}"`)
  log(`pinch "${name}"`)
  let triggerEnded = false
  let unsubscribe: (() => void) | null = null
  try {
    unsubscribe = target.onTriggerEnd.add(() => {
      triggerEnded = true
    })
    await interactor.trigger(target)
  } catch (e) {
    if (selfHides && triggerEnded) {
      log(`tolerated post-trigger error on self-hiding "${name}" (trigger end already fired): ${e}`)
      return
    }
    throw e
  } finally {
    try {
      if (unsubscribe && !isNull(target)) unsubscribe()
    } catch (e) {
      // target destroyed by the Lens; nothing to unsubscribe from
    }
  }
}

/** Drops the plate by pinching PlateGhost and waits for phase 'placed' (rise finished). */
export async function placeCity(interactor: DefaultLeafInteractor): Promise<CodeCityMain> {
  const main = await waitForCityReady()
  await sleep(400)
  await pinch(interactor, "PlateGhost", true)
  await waitUntil(() => main.getState().phase === "placed", RISE_TIMEOUT_MS, () => "phase=" + main.getState().phase)
  await sleep(150)
  return main
}

export function textOf(name: string): string {
  const t = req(name).getComponent("Component.Text") as Text
  if (!t) throw new Error(`SceneObject "${name}" has no Text component`)
  return t.text
}

export function shown(name: string): boolean {
  const so = findSceneObjectByName(name)
  return !!so && so.isEnabledInHierarchy
}

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

export interface Extents {
  min: vec3
  max: vec3
}

export function toLocal(frame: SceneObject, world: vec3): vec3 {
  return frame.getTransform().getInvertedWorldTransform().multiplyPoint(world)
}

export function toWorld(frame: SceneObject, local: vec3): vec3 {
  return frame.getTransform().getWorldTransform().multiplyPoint(local)
}

/** Extents in `frame`-local space of a box built by makeBox (unit cube scaled by the transform). */
export function boxExtents(box: SceneObject, frame: SceneObject): Extents {
  const w = box.getTransform().getWorldTransform()
  const inv = frame.getTransform().getInvertedWorldTransform()
  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
  for (let i = 0; i < 8; i++) {
    const p = new vec3(i & 1 ? 0.5 : -0.5, i & 2 ? 0.5 : -0.5, i & 4 ? 0.5 : -0.5)
    const l = inv.multiplyPoint(w.multiplyPoint(p))
    minX = Math.min(minX, l.x); minY = Math.min(minY, l.y); minZ = Math.min(minZ, l.z)
    maxX = Math.max(maxX, l.x); maxY = Math.max(maxY, l.y); maxZ = Math.max(maxZ, l.z)
  }
  return {min: new vec3(minX, minY, minZ), max: new vec3(maxX, maxY, maxZ)}
}

export function unionExtents(list: Extents[]): Extents | null {
  if (list.length === 0) return null
  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
  for (const e of list) {
    minX = Math.min(minX, e.min.x); minY = Math.min(minY, e.min.y); minZ = Math.min(minZ, e.min.z)
    maxX = Math.max(maxX, e.max.x); maxY = Math.max(maxY, e.max.y); maxZ = Math.max(maxZ, e.max.z)
  }
  return {min: new vec3(minX, minY, minZ), max: new vec3(maxX, maxY, maxZ)}
}

/** Ray/segment vs AABB: true when the segment o + d*t, t in [tMin, tMax], overlaps the box. */
export function segmentHitsBox(o: vec3, d: vec3, min: vec3, max: vec3, tMin: number, tMax: number): boolean {
  let tNear = tMin
  let tFar = tMax
  const os = [o.x, o.y, o.z]
  const ds = [d.x, d.y, d.z]
  const mins = [min.x, min.y, min.z]
  const maxs = [max.x, max.y, max.z]
  for (let i = 0; i < 3; i++) {
    if (Math.abs(ds[i]) < 1e-9) {
      if (os[i] < mins[i] || os[i] > maxs[i]) return false
      continue
    }
    let t1 = (mins[i] - os[i]) / ds[i]
    let t2 = (maxs[i] - os[i]) / ds[i]
    if (t1 > t2) {
      const tmp = t1
      t1 = t2
      t2 = tmp
    }
    tNear = Math.max(tNear, t1)
    tFar = Math.min(tFar, t2)
    if (tNear > tFar) return false
  }
  return true
}

export interface OcclusionResult {
  blocked: number
  total: number
  blockers: string[]
}

/**
 * Independent check of "the laptop screen is not covered": casts segments from the camera to an
 * (steps+1)^2 grid on the LaptopScreen front face and tests them against every enabled
 * RenderMeshVisual under `contentRoot` (exact oriented box from the mesh AABB in that object's space).
 */
export function laptopScreenOcclusion(contentRoot: SceneObject, steps: number = 10, eye?: vec3): OcclusionResult {
  const cam = eye ? eye : cameraPos()
  const meshes: {name: string; inv: mat4; min: vec3; max: vec3}[] = []
  const collect = (so: SceneObject) => {
    if (!so.enabled) return
    const rmvs = so.getComponents("Component.RenderMeshVisual") as RenderMeshVisual[]
    for (const rmv of rmvs) {
      if (rmv && rmv.enabled && rmv.mesh) {
        meshes.push({name: so.name, inv: so.getTransform().getInvertedWorldTransform(), min: rmv.mesh.aabbMin, max: rmv.mesh.aabbMax})
      }
    }
    for (let i = 0; i < so.getChildrenCount(); i++) collect(so.getChild(i))
  }
  collect(contentRoot)
  const screenW = req("LaptopScreen").getTransform().getWorldTransform()
  let blocked = 0
  let total = 0
  const blockers: string[] = []
  for (let iu = 0; iu <= steps; iu++) {
    for (let iv = 0; iv <= steps; iv++) {
      const p = screenW.multiplyPoint(new vec3(-0.49 + (0.98 * iu) / steps, -0.49 + (0.98 * iv) / steps, 0.5))
      total++
      for (const m of meshes) {
        const o = m.inv.multiplyPoint(cam)
        const e = m.inv.multiplyPoint(p)
        if (segmentHitsBox(o, e.sub(o), m.min, m.max, 0, 0.995)) {
          blocked++
          if (blockers.indexOf(m.name) < 0) blockers.push(m.name)
          break
        }
      }
    }
  }
  return {blocked, total, blockers}
}

/**
 * A point on the top face of the box SceneObject `boxName` (a District/* plate or a
 * DistrictHandle/* strip; world space) where a pinch ray from the user's eye would count as a
 * district pinch under the Lens's own rules: the camera->point segment must not pass through any
 * unchanged building box (CodeCityCityView.rayHitsUnchanged rejects those) nor any changed
 * building's pinch collider (footprint + 0.4 cm; the ray would select that building instead).
 * Searches a fine grid, nearest-to-center first, and logs how the samples were blocked.
 * Returns null if no such point exists from the current eye position.
 */
export function findExposedFloorPoint(boxName: string): vec3 | null {
  const main = getMain()
  const city = req("City")
  const ext = boxExtents(req(boxName), city)
  const cam = toLocal(city, cameraPos())
  const boxes: {box: Extents; changed: boolean}[] = []
  for (const f of snapshotFiles()) {
    const info = main.getBuildingInfo(f.path)
    if (!info || !info.visible) continue
    const c = toLocal(city, req("Building/" + f.path).getTransform().getWorldPosition())
    const half = info.footprintCm / 2 + (info.changed ? 0.2 : 0)
    boxes.push({
      box: {min: new vec3(c.x - half, c.y - info.heightCm / 2, c.z - half), max: new vec3(c.x + half, c.y + info.heightCm / 2, c.z + half)},
      changed: info.changed,
    })
  }
  const cx = (ext.min.x + ext.max.x) / 2
  const cz = (ext.min.z + ext.max.z) / 2
  const insetX = Math.min(0.05, (ext.max.x - ext.min.x) / 4)
  const insetZ = Math.min(0.05, (ext.max.z - ext.min.z) / 4)
  const pts: vec3[] = []
  const n = 40
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= n; j++) {
      const x = ext.min.x + insetX + ((ext.max.x - ext.min.x - 2 * insetX) * i) / n
      const z = ext.min.z + insetZ + ((ext.max.z - ext.min.z - 2 * insetZ) * j) / n
      pts.push(new vec3(x, ext.max.y, z))
    }
  }
  pts.sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz))
  let byUnchanged = 0
  let byChanged = 0
  let found: vec3 | null = null
  for (const p of pts) {
    const d = p.sub(cam)
    let blocker: {box: Extents; changed: boolean} | null = null
    for (const b of boxes) {
      if (segmentHitsBox(cam, d, b.box.min, b.box.max, 0, 0.999)) {
        blocker = b
        if (!b.changed) break
      }
    }
    if (blocker === null) {
      if (found === null) found = p
    } else if (blocker.changed) {
      byChanged++
    } else {
      byUnchanged++
    }
  }
  log(
    `${boxName} top x[${ext.min.x.toFixed(1)}, ${ext.max.x.toFixed(1)}] z[${ext.min.z.toFixed(1)}, ${ext.max.z.toFixed(1)}], ` +
      `eye (City-local) ${cam.toString()}: ${pts.length} samples, ${byUnchanged} behind unchanged buildings, ` +
      `${byChanged} behind changed buildings, ${pts.length - byUnchanged - byChanged} pinchable`,
  )
  return found === null ? null : toWorld(city, found)
}

/** Enabled District/* plates of the current layout (old ones are renamed '~old' before destroy). */
export function liveDistricts(): SceneObject[] {
  return findByPrefix("District/").filter((so) => so.isEnabledInHierarchy && so.name.indexOf("~old") < 0)
}

// ---------------------------------------------------------------------------
// Footprint / overflow report of the current view
// ---------------------------------------------------------------------------

export interface FootprintLevelReport {
  folder: string
  /** The Lens's own claim (CodeCityCityView.getCurrentLayout().fits); null if unavailable. */
  layoutFits: boolean | null
  changedVisible: number
  unchangedVisible: number
  /** getBuildingInfo().footprintCm extremes over the visible buildings. */
  minChangedFp: number
  maxUnchangedFp: number
  /** Rendered Body footprint (City-local xz extents, min of both axes) extremes. */
  minChangedRendered: number
  maxUnchangedRendered: number
  /** Changed buildings whose rendered footprint overlaps another visible building's footprint. */
  changedOverlapping: number
  /** Changed buildings whose rendered footprint overlaps another CHANGED building (cannot be told apart / pinched separately). */
  crowded: string[]
  /** Visible buildings whose center lies outside their district plate. */
  outsideDistrict: number
  samples: string[]
}

/**
 * Independent overflow check of the current view of `folder`: rendered footprints (Body boxes in
 * City-local xz) of every visible building, overlap between footprints, and containment in the
 * district the file belongs to at this zoom level.
 */
export function footprintReport(main: CodeCityMain, folder: string): FootprintLevelReport {
  const city = req("City")
  const rects: {path: string; changed: boolean; ext: Extents}[] = []
  const r: FootprintLevelReport = {
    folder,
    layoutFits: null,
    changedVisible: 0,
    unchangedVisible: 0,
    minChangedFp: Infinity,
    maxUnchangedFp: 0,
    minChangedRendered: Infinity,
    maxUnchangedRendered: 0,
    changedOverlapping: 0,
    crowded: [],
    outsideDistrict: 0,
    samples: [],
  }
  try {
    const layout = main.cityView.getCurrentLayout()
    r.layoutFits = layout ? layout.fits : null
  } catch (e) {
    r.layoutFits = null
  }
  for (const f of snapshotFiles()) {
    const info = main.getBuildingInfo(f.path)
    if (!info || !info.visible) continue
    const body = childNamed(req("Building/" + f.path), "Body")
    const ext = boxExtents(body, city)
    const rendered = Math.min(ext.max.x - ext.min.x, ext.max.z - ext.min.z)
    rects.push({path: f.path, changed: info.changed, ext})
    if (info.changed) {
      r.changedVisible++
      r.minChangedFp = Math.min(r.minChangedFp, info.footprintCm)
      r.minChangedRendered = Math.min(r.minChangedRendered, rendered)
    } else {
      r.unchangedVisible++
      r.maxUnchangedFp = Math.max(r.maxUnchangedFp, info.footprintCm)
      r.maxUnchangedRendered = Math.max(r.maxUnchangedRendered, rendered)
    }
    const dName = districtNameFor(f.path, folder)
    const d = findSceneObjectByName(dName)
    const c = toLocal(city, req("Building/" + f.path).getTransform().getWorldPosition())
    if (!d) {
      r.outsideDistrict++
      if (r.samples.length < 8) r.samples.push(`${f.path}: district ${dName} missing`)
    } else {
      const de = boxExtents(d, city)
      if (c.x < de.min.x - 0.01 || c.x > de.max.x + 0.01 || c.z < de.min.z - 0.01 || c.z > de.max.z + 0.01) {
        r.outsideDistrict++
        if (r.samples.length < 8) r.samples.push(`${f.path} center (${c.x.toFixed(2)}, ${c.z.toFixed(2)}) outside ${dName}`)
      }
    }
  }
  const EPS = 0.01
  for (const a of rects) {
    if (!a.changed) continue
    let any = false
    let crowded = false
    for (const b of rects) {
      if (a === b) continue
      const ox = Math.min(a.ext.max.x, b.ext.max.x) - Math.max(a.ext.min.x, b.ext.min.x)
      const oz = Math.min(a.ext.max.z, b.ext.max.z) - Math.max(a.ext.min.z, b.ext.min.z)
      if (ox > EPS && oz > EPS) {
        if (!any && r.samples.length < 8) r.samples.push(`${a.path} overlaps ${b.changed ? "changed" : "unchanged"} ${b.path} by ${ox.toFixed(2)} x ${oz.toFixed(2)} cm`)
        any = true
        if (b.changed) crowded = true
      }
    }
    if (any) r.changedOverlapping++
    if (crowded) r.crowded.push(a.path)
  }
  log(
    `view '${folder || "(whole city)"}': layout.fits=${r.layoutFits}, ${r.changedVisible} changed / ${r.unchangedVisible} unchanged visible; ` +
      `changed fp min ${r.minChangedFp.toFixed(2)} (rendered ${r.minChangedRendered.toFixed(2)}), ` +
      `unchanged fp max ${r.maxUnchangedFp.toFixed(2)} (rendered ${r.maxUnchangedRendered.toFixed(2)}); ` +
      `${r.changedOverlapping} changed buildings overlap another (${r.crowded.length} overlap another changed one), ${r.outsideDistrict} outside their district` +
      (r.samples.length ? "; e.g. " + r.samples.join(" | ") : ""),
  )
  return r
}
