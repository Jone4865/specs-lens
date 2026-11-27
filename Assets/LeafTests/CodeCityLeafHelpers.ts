/**
 * CodeCityLeafHelpers.ts — shared helpers for the 코드 도시 (Code City) LEAF scenarios.
 *
 * Test-only module. Reads the Lens through its public test surface (CodeCityMain.getState /
 * getBuildingInfo, CodeCityPlacementController.computeGhostCenter / isLaptopScreenClear) and the
 * deterministic SceneObject names from CodeCitySceneContracts. Never mutates Lens state except
 * through simulated pinches.
 */
import {DefaultLeafInteractor} from "Leaf.lspkg/Interactors/interactor/DefaultLeafInteractor"
import {findInteractableByName} from "Leaf.lspkg/Interactors/InteractableUtils"
import {findSceneObjectByName, findSceneObjects, sleep, waitUntil} from "Leaf.lspkg/Utils/common/Utils"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {CodeCityMain} from "../Scripts/CodeCityMain"
import {CodeCityPlacementController} from "../Scripts/CodeCityPlacementController"
import {SNAPSHOT_SLAB_OR_SKIP} from "../Scripts/CodeCity/Data/SnapshotSlabOrSkip"
import {RepoFile} from "../Scripts/CodeCity/Data/RepoSnapshot"

export const TAG = "[CodeCityLeaf]"
/** riseDurationSec is 1.2 s; pinches are ignored until phase === 'placed'. */
export const RISE_TIMEOUT_MS = 6000
/** Relayout (zoom) tween is 0.5 s and blocks pinches while it runs. */
export const ZOOM_SETTLE_MS = 800
/** Per-event timeout for simulated pinches, so a missing event fails instead of hanging. */
export const EVENT_TIMEOUT_MS = 3000
export const START_TIMEOUT_MS = 20000

export function log(msg: string): void {
  print(TAG + " " + msg)
}

export function snapshotFiles(): RepoFile[] {
  return SNAPSHOT_SLAB_OR_SKIP.files
}

export function changedFiles(): RepoFile[] {
  return SNAPSHOT_SLAB_OR_SKIP.files.filter((f) => f.status !== "unchanged")
}

export function unchangedFiles(): RepoFile[] {
  return SNAPSHOT_SLAB_OR_SKIP.files.filter((f) => f.status === "unchanged")
}

export function fileByPath(path: string): RepoFile {
  const f = SNAPSHOT_SLAB_OR_SKIP.files.find((x) => x.path === path)
  if (!f) throw new Error(`snapshot has no file "${path}"`)
  return f
}

export function req(name: string): SceneObject {
  const so = findSceneObjectByName(name)
  if (!so) throw new Error(`SceneObject "${name}" not found`)
  return so
}

/** All SceneObjects whose name starts with `prefix` (whole scene, enabled or not). */
export function findByPrefix(prefix: string): SceneObject[] {
  return findSceneObjects((so: SceneObject) => (so.name.indexOf(prefix) === 0 ? so : undefined))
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

/** Waits until CodeCityMain finished its OnStart build (desk, ghost and hidden city exist). */
export async function waitForCityReady(): Promise<CodeCityMain> {
  await waitUntil(
    () => {
      const so = findSceneObjectByName("CodeCity")
      if (!so) return false
      const main = so.getComponent(CodeCityMain.getTypeName()) as CodeCityMain
      if (!main || isNull(main)) return false
      return main.getBuildingInfo("README.md") !== null && findSceneObjectByName("PlateGhost") !== undefined
    },
    START_TIMEOUT_MS,
    () => "CodeCityMain never finished its OnStart build",
  )
  return getMain()
}

export function makeInteractor(): DefaultLeafInteractor {
  const it = new DefaultLeafInteractor("CodeCityLeafInteractor")
  it.eventTimeoutMs = EVENT_TIMEOUT_MS
  return it
}

/**
 * Simulated pinch (hover -> trigger start -> trigger end) on the enabled Interactable named `name`.
 * `selfHides`: the Lens hides or destroys the target in its own trigger-end handler (PlateGhost,
 * District/* plates are destroyed on relayout, InfoCard, OverviewButton). LEAF's post-trigger
 * hover-exit bookkeeping can then time out or touch the destroyed object. An error is tolerated ONLY
 * if the target's onTriggerEnd has already fired (the pinch itself completed); the caller then
 * asserts on Lens state.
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
 * A point on the top face of `districtName` (world space) where a pinch ray from the user's eye
 * would count as a district pinch under the Lens's own rules: the camera->point segment must not
 * pass through any unchanged building box (CodeCityCityView.rayHitsUnchanged rejects those) nor any
 * changed building's pinch collider (footprint + 0.4 cm; the ray would select that building instead).
 * Searches a fine grid, nearest-to-center first, and logs how the floor samples were blocked.
 * Returns null if no such point exists from the current eye position.
 */
export function findExposedFloorPoint(districtName: string): vec3 | null {
  const main = getMain()
  const city = req("City")
  const ext = boxExtents(req(districtName), city)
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
  const pts: vec3[] = []
  const n = 40
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= n; j++) {
      const x = ext.min.x + 0.05 + ((ext.max.x - ext.min.x - 0.1) * i) / n
      const z = ext.min.z + 0.05 + ((ext.max.z - ext.min.z - 0.1) * j) / n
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
    `${districtName} floor x[${ext.min.x.toFixed(1)}, ${ext.max.x.toFixed(1)}] z[${ext.min.z.toFixed(1)}, ${ext.max.z.toFixed(1)}], ` +
      `eye (City-local) ${cam.toString()}: ${pts.length} samples, ${byUnchanged} behind unchanged buildings, ` +
      `${byChanged} behind changed buildings, ${pts.length - byUnchanged - byChanged} pinchable`,
  )
  return found === null ? null : toWorld(city, found)
}

/** Enabled District/* plates of the current layout (old ones are renamed '~old' before destroy). */
export function liveDistricts(): SceneObject[] {
  return findByPrefix("District/").filter((so) => so.isEnabledInHierarchy && so.name.indexOf("~old") < 0)
}
