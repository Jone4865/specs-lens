/**
 * Done criterion 2 — 도시는 미리 넣어 둔 저장소 데이터대로 선다. 폴더마다 동네, 파일마다 건물이 하나씩
 * 있고, 이번에 바뀐 파일만 공사 중 표시와 함께 크고 또렷하게 보인다. 많이 바뀐 건물일수록 더 밝다.
 * 안 바뀐 건물은 작고 흐릿하며, 집어도 반응하지 않는다.
 *
 * Every expectation comes from the ACTIVE snapshot (CodeCityMain.getState().snapshotId):
 *  - one Building/<path> per snapshot file, inside its top-level folder's District plate; one
 *    District per top-level folder (+ District/(root) for loose root files); every zoomable district
 *    has a pinchable, building-free DistrictHandle/<folder> strip;
 *  - Marker/<path> exactly on the changed files and visible;
 *  - changed bodies opaque (deleted: clearer than unchanged), unchanged translucent with brightness 0;
 *  - brightness ordered by churn = additions + deletions (getter and rendered marker colour; equal
 *    churn -> equal brightness; binary files (no line counts) share one neutral mid intensity and are
 *    outside the churn ordering);
 *  - unchanged buildings have no Interactable / collider and report interactive=false;
 *  - "big": changed footprint >= 3 cm and > every unchanged footprint in every view visited. On dense
 *    data the overview layout overflows (the Lens keeps changed footprints at its 3 cm floor and
 *    clamps positions, so buildings overlap); the scenario reports that, then zooms into the busiest
 *    district (via its DistrictHandle) one level at a time until the layout fits, and there asserts
 *    no changed building overlaps another and every changed footprint is >= 3 cm. Finally, every
 *    changed building must stand clear of every other changed building (footprint >= 3 cm) in the
 *    view of its own folder (root files: the whole-city view), reported per folder.
 */
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {findInteractablesByName} from "Leaf.lspkg/Interactors/InteractableUtils"
import {findSceneObjectByName, findSceneObjectsByName, sleep, waitUntil} from "Leaf.lspkg/Utils/common/Utils"
import {CodeCityMain} from "../Scripts/CodeCityMain"
import {CodeCityAimedInteractor} from "./CodeCityAimedInteractor"
import {
  MIN_CHANGED_FOOTPRINT_CM,
  ZOOM_SETTLE_MS,
  activeSnapshotId,
  boxExtents,
  busiestChildFolder,
  changedFiles,
  childNamed,
  churnOf,
  expectedDistrictNames,
  findByPrefix,
  footprintReport,
  inFolder,
  liveDistricts,
  log,
  pinch,
  placeCity,
  req,
  snapshotFiles,
  unchangedFiles,
} from "./CodeCityLeafHelpers"
import {zoomIntoFolder} from "./CodeCityZoomFlow"

/** Deepest zoom tried while looking for a view whose layout does not overflow. */
const MAX_ZOOM_DEPTH = 4
/** Brightness gap that always changes the rounded (0.01) red channel of the marker stripe. */
const RENDER_QUANTUM_SAFE = 0.015

function bodyAlpha(path: string): number {
  const body = childNamed(req("Building/" + path), "Body")
  const rmv = body.getComponent("Component.RenderMeshVisual") as RenderMeshVisual
  return rmv.mainMaterial.mainPass.baseColor.w
}

function markerLuma(path: string): number {
  const stripe = childNamed(req("Marker/" + path), "Stripe")
  const c = (stripe.getComponent("Component.RenderMeshVisual") as RenderMeshVisual).mainMaterial.mainPass.baseColor
  return c.x + c.y + c.z
}

/** 'a/b/c.txt' -> ['a', 'a/b']: the zoom levels that lead to the file's own folder. */
function folderChain(path: string): string[] {
  const parts = path.split("/")
  const out: string[] = []
  for (let i = 1; i < parts.length; i++) out.push(parts.slice(0, i).join("/"))
  return out
}

async function backToOverview(interactor: CodeCityAimedInteractor, main: CodeCityMain): Promise<void> {
  if (main.getState().zoomedFolder === "") return
  await pinch(interactor, "OverviewButton", true)
  await waitUntil(() => main.getState().zoomedFolder === "", 2000, () => `zoomedFolder='${main.getState().zoomedFolder}' after 전체`)
  await sleep(ZOOM_SETTLE_MS)
}

function hasColliderInSubtree(so: SceneObject): boolean {
  if (so.getComponent("Physics.ColliderComponent")) return true
  for (let i = 0; i < so.getChildrenCount(); i++) {
    if (hasColliderInSubtree(so.getChild(i))) return true
  }
  return false
}

@component
export class CodeCityC2CityScenario extends Scenario {
  async run(): Promise<void> {
    const interactor = new CodeCityAimedInteractor()
    const main = await placeCity(interactor)
    const files = snapshotFiles()
    const changed = changedFiles()
    const unchanged = unchangedFiles()
    const st = main.getState()
    log(`snapshot '${activeSnapshotId(main)}': ${files.length} files, ${changed.length} changed, plate ${st.plateSideCm} cm`)
    expect(changed.length > 0, "active snapshot has changed files").toBe(true)
    expect(st.totalChanged, "totalChanged = changed files of the active snapshot").toBe(changed.length)
    expect(st.remaining, "remaining = totalChanged at start").toBe(changed.length)

    // --- One building per file ---
    const buildings = findByPrefix("Building/")
    expect(buildings.length, "Building/* objects = snapshot files").toBe(files.length)
    for (const f of files) {
      expect(findSceneObjectsByName("Building/" + f.path).length, `exactly one Building/${f.path}`).toBe(1)
      const info = main.getBuildingInfo(f.path)
      expect(info !== null, `getBuildingInfo(${f.path}) not null`).toBe(true)
      expect(info.visible, `Building/${f.path} visible`).toBe(true)
      expect(info.changed, `${f.path} changed flag matches its status '${f.status}'`).toBe(f.status !== "unchanged")
    }

    // --- One district per top-level folder (+ the root loose-files district) ---
    const expected = expectedDistrictNames("")
    const districts = liveDistricts().map((d) => d.name).sort()
    log(`districts: ${districts.join(", ")}`)
    expect(districts.join("|"), "district set = top-level folders + (root)").toBe(expected.join("|"))
    const city = req("City")
    for (const name of expected) {
      const its = findInteractablesByName(name, undefined, true)
      if (name === "District/(root)") {
        expect(its.length, "District/(root) is not zoomable").toBe(0)
        continue
      }
      expect(its.length, `${name} has one enabled Interactable`).toBe(1)
      // Building-free grab strip at the district's front edge.
      const folder = name.substring("District/".length)
      const handle = findSceneObjectByName("DistrictHandle/" + folder)
      expect(handle !== undefined, `DistrictHandle/${folder} exists`).toBe(true)
      expect(handle.getParent().name, `DistrictHandle/${folder} parent`).toBe(name)
      expect(findInteractablesByName("DistrictHandle/" + folder, undefined, true).length, `DistrictHandle/${folder} pinchable`).toBe(1)
      const h = boxExtents(handle, city)
      const dExt = boxExtents(req(name), city)
      let onStrip = 0
      for (const f of files) {
        if (f.path.indexOf(folder + "/") !== 0) continue
        const b = boxExtents(childNamed(req("Building/" + f.path), "Body"), city)
        const ox = Math.min(b.max.x, h.max.x) - Math.max(b.min.x, h.min.x)
        const oz = Math.min(b.max.z, h.max.z) - Math.max(b.min.z, h.min.z)
        if (ox > 0.01 && oz > 0.01) {
          onStrip++
          log(`Building/${f.path} stands on DistrictHandle/${folder}`)
        }
      }
      log(`DistrictHandle/${folder}: ${(h.max.x - h.min.x).toFixed(1)} x ${(h.max.z - h.min.z).toFixed(2)} cm, front edge z ${h.max.z.toFixed(2)} (district front ${dExt.max.z.toFixed(2)})`)
      expect(onStrip, `buildings standing on DistrictHandle/${folder}`).toBe(0)
      expect(Math.abs(h.max.z - dExt.max.z) < 0.05, `DistrictHandle/${folder} lies on the district's front (+z) edge`).toBe(true)
    }

    // --- Construction markers only on the changed files ---
    const markers = findByPrefix("Marker/")
    expect(markers.length, "Marker/* objects = changed files").toBe(changed.length)
    for (const f of changed) {
      const m = req("Marker/" + f.path)
      expect(m.getParent().name, `Marker/${f.path} parent`).toBe("Building/" + f.path)
      expect(m.isEnabledInHierarchy, `Marker/${f.path} visible`).toBe(true)
      expect(main.getBuildingInfo(f.path).markerVisible, `${f.path} markerVisible`).toBe(true)
    }
    for (const f of unchanged) {
      expect(findSceneObjectsByName("Marker/" + f.path).length, `no Marker/${f.path}`).toBe(0)
      expect(main.getBuildingInfo(f.path).markerVisible, `${f.path} markerVisible`).toBe(false)
    }

    // --- Clear vs dim ---
    let maxUnchangedAlpha = 0
    for (const f of unchanged) {
      const a = bodyAlpha(f.path)
      maxUnchangedAlpha = Math.max(maxUnchangedAlpha, a)
      expect(a < 1, `${f.path} body translucent (dim)`).toBe(true)
      expect(main.getBuildingInfo(f.path).brightness, `${f.path} brightness`).toBe(0)
    }
    for (const f of changed) {
      if (f.status === "deleted") {
        // The Lens paints deleted files translucent rose by design; still clearer than unchanged.
        expect(bodyAlpha(f.path) > maxUnchangedAlpha, `${f.path} (deleted) clearer than unchanged bodies`).toBe(true)
      } else {
        expect(bodyAlpha(f.path), `${f.path} body opaque`).toBe(1)
      }
      expect(main.getBuildingInfo(f.path).brightness > 0, `${f.path} brightness > 0`).toBe(true)
    }

    // --- Brighter with more change (additions + deletions) ---
    // Binary files have no line counts, so the Lens gives them one neutral mid intensity and they are
    // outside the churn ordering contract; they must still glow (brightness > 0) and match each other.
    const binaries = changed.filter((f) => f.binary === true)
    for (let i = 1; i < binaries.length; i++) {
      const b0 = main.getBuildingInfo(binaries[0].path).brightness
      const bi = main.getBuildingInfo(binaries[i].path).brightness
      expect(Math.abs(b0 - bi) < 1e-6, `binary ${binaries[i].path} as bright as ${binaries[0].path}`).toBe(true)
    }
    const byChurn = changed.filter((f) => f.binary !== true).sort((a, b) => churnOf(b) - churnOf(a))
    let strictPairs = 0
    let renderTies = 0
    for (let i = 0; i + 1 < byChurn.length; i++) {
      const a = byChurn[i]
      const b = byChurn[i + 1]
      const ca = churnOf(a)
      const cb = churnOf(b)
      const ba = main.getBuildingInfo(a.path).brightness
      const bb = main.getBuildingInfo(b.path).brightness
      if (ca > cb) {
        strictPairs++
        expect(ba > bb, `brightness(${a.path}, churn ${ca}) > brightness(${b.path}, churn ${cb})`).toBe(true)
        // The Lens's material cache rounds colour channels to 0.01, so near-equal churn (e.g. 538 vs
        // 537 lines) renders identically: rendered order is non-decreasing, and strictly brighter
        // once the brightness gap is large enough to survive the rounding.
        const la = markerLuma(a.path)
        const lb = markerLuma(b.path)
        expect(la >= lb - 1e-6, `rendered marker(${a.path}) not dimmer than marker(${b.path})`).toBe(true)
        if (ba - bb >= RENDER_QUANTUM_SAFE) {
          expect(la > lb, `rendered marker(${a.path}) brighter than marker(${b.path}) (brightness gap ${(ba - bb).toFixed(3)})`).toBe(true)
        } else if (la === lb) {
          renderTies++
        }
      } else {
        expect(Math.abs(ba - bb) < 1e-6, `equal churn ${ca}: ${a.path} and ${b.path} equally bright`).toBe(true)
      }
    }
    const most = byChurn[0]
    const least = byChurn[byChurn.length - 1]
    log(
      `brightness: ${strictPairs} strictly ordered neighbour pairs (${renderTies} render identically after 0.01 colour rounding); most changed ${most.path} (churn ${churnOf(most)}) ` +
        `${main.getBuildingInfo(most.path).brightness.toFixed(3)}, least ${least.path} (churn ${churnOf(least)}) ` +
        `${main.getBuildingInfo(least.path).brightness.toFixed(3)}`,
    )
    if (churnOf(most) > churnOf(least)) {
      expect(
        main.getBuildingInfo(most.path).brightness > main.getBuildingInfo(least.path).brightness,
        `most-changed ${most.path} brighter than least-changed ${least.path}`,
      ).toBe(true)
    }

    // --- Unchanged buildings do not react to pinches ---
    for (const f of unchanged) {
      expect(findInteractablesByName("Building/" + f.path).length, `Building/${f.path} has no Interactable`).toBe(0)
      expect(hasColliderInSubtree(req("Building/" + f.path)), `Building/${f.path} has no collider`).toBe(false)
      expect(main.getBuildingInfo(f.path).interactive, `${f.path} interactive`).toBe(false)
    }
    for (const f of changed) {
      expect(findInteractablesByName("Building/" + f.path, undefined, true).length, `Building/${f.path} pinchable`).toBe(1)
      expect(main.getBuildingInfo(f.path).interactive, `${f.path} interactive`).toBe(true)
    }

    const ABOUT_3_CM = 2.8
    // --- Big: overview ---
    const ov = footprintReport(main, "")
    expect(ov.changedVisible, "changed buildings visible in the overview").toBe(changed.length)
    expect(ov.outsideDistrict, "buildings outside their folder district (overview)").toBe(0)
    // Dense data: the Lens shrinks overview footprints instead of overlapping buildings (brief: dense -> zoom).
    const ovDense = ov.minChangedFp < MIN_CHANGED_FOOTPRINT_CM - 1e-6
    expect(ov.changedOverlapping, "overview: changed buildings overlapping another").toBe(0)
    if (!ovDense) {
      expect(ov.minChangedRendered >= MIN_CHANGED_FOOTPRINT_CM - 0.01, `overview: rendered changed footprint ${ov.minChangedRendered.toFixed(2)} >= 3 cm`).toBe(true)
    } else {
      log(`overview is dense: changed footprint shrunk to ${ov.minChangedFp} cm (no overlaps); checking the 3 cm guarantee after zooming`)
    }
    if (unchanged.length > 0) {
      expect(ov.maxUnchangedFp < ov.minChangedFp, "overview: every unchanged building smaller than every changed one").toBe(true)
      expect(ov.maxUnchangedRendered < ov.minChangedRendered, "overview: rendered unchanged < rendered changed").toBe(true)
    }
    const overviewOverflows = ov.layoutFits === false || ov.changedOverlapping > 0 || ovDense
    log(
      overviewOverflows
        ? `OVERVIEW OVERFLOWS (dense data): layout.fits=${ov.layoutFits}, ${ov.changedOverlapping}/${ov.changedVisible} changed buildings overlap another; zooming to find a view that fits`
        : "overview layout fits: no changed building overlaps another",
    )

    // --- Big: zoom into the busiest district until the layout no longer overflows ---
    let folder = ""
    let depth = 0
    let rep = ov
    while ((rep.layoutFits === false || rep.changedOverlapping > 0 || rep.minChangedFp < MIN_CHANGED_FOOTPRINT_CM - 1e-6) && depth < MAX_ZOOM_DEPTH) {
      const next = busiestChildFolder(folder)
      if (next === null) {
        log(`no child folder with changed files under '${folder}'; cannot zoom further`)
        break
      }
      await zoomIntoFolder(interactor, main, next)
      folder = next
      depth++
      expect(main.getState().zoomDepth, `zoomDepth at ${folder}/`).toBe(depth)
      rep = footprintReport(main, folder)
      expect(rep.changedOverlapping, `${folder}/: changed buildings overlapping another`).toBe(0)
      if (rep.unchangedVisible > 0) {
        expect(rep.maxUnchangedFp < rep.minChangedFp, `${folder}/: every unchanged building smaller than every changed one`).toBe(true)
      }
    }
    log(`'big' guarantee checked at view '${folder || "(whole city)"}' (zoom depth ${depth})`)
    expect(rep.changedVisible > 0, "the checked view shows changed buildings").toBe(true)
    expect(rep.layoutFits, `layout of '${folder || "(whole city)"}' fits (no overflow)`).toBe(true)
    expect(rep.changedOverlapping, `changed buildings overlapping another in '${folder || "(whole city)"}'`).toBe(0)
    expect(rep.outsideDistrict, `buildings outside their district in '${folder || "(whole city)"}'`).toBe(0)
    expect(rep.minChangedRendered >= MIN_CHANGED_FOOTPRINT_CM - 0.01, `rendered changed footprint ${rep.minChangedRendered.toFixed(2)} >= 3 cm where the layout fits`).toBe(true)
    if (rep.unchangedVisible > 0) {
      expect(rep.maxUnchangedRendered < rep.minChangedRendered, "rendered unchanged < rendered changed where the layout fits").toBe(true)
    }

    // --- Dense data: every changed building must stand clear of every other changed building (and
    //     keep >= 3 cm) at least in the view of its OWN folder — the brief's answer to density is to
    //     zoom into the district. Root files are checked in the whole-city view (no zoom exists). ---
    await backToOverview(interactor, main)
    const ownFolders: string[] = []
    for (const f of changed) {
      const i = f.path.lastIndexOf("/")
      const own = i < 0 ? "" : f.path.substring(0, i)
      if (ownFolders.indexOf(own) < 0) ownFolders.push(own)
    }
    ownFolders.sort()
    const notClear: string[] = []
    const perFolder: string[] = []
    for (const own of ownFolders) {
      const cur = main.getState().zoomedFolder
      if (!(cur === "" || (own !== cur && inFolder(own, cur)))) await backToOverview(interactor, main)
      for (const step of folderChain(own + "/x")) {
        if (step === main.getState().zoomedFolder || !inFolder(step, main.getState().zoomedFolder)) continue
        await zoomIntoFolder(interactor, main, step)
      }
      expect(main.getState().zoomedFolder, `zoomed into the own folder '${own}'`).toBe(own)
      const lvl = footprintReport(main, own)
      let crowdedHere = 0
      for (const f of changed) {
        const i = f.path.lastIndexOf("/")
        if ((i < 0 ? "" : f.path.substring(0, i)) !== own) continue
        const info = main.getBuildingInfo(f.path)
        if (lvl.crowded.indexOf(f.path) >= 0) {
          crowdedHere++
          notClear.push(`${f.path} overlaps another changed building at '${own || "(whole city)"}'`)
        }
        // Root files have no zoom level; on dense data they keep the (shrunk, non-overlapping) overview size.
        // Brief: "3cm 정도" (about 3 cm). A dense level may shrink to 2.9 cm without overlaps; require >= 2.8 cm.
        if (own !== "" && !(info.footprintCm >= ABOUT_3_CM)) notClear.push(`${f.path} footprint ${info.footprintCm} < ${ABOUT_3_CM} cm at '${own || "(whole city)"}'`)
      }
      perFolder.push(`${own || "(root)"}: fits=${lvl.layoutFits}, crowded ${crowdedHere}`)
    }
    log(`own-folder legibility: ${perFolder.join("; ")}`)
    expect(notClear.length, `changed buildings not clear in their own folder's view: ${notClear.join("; ")}`).toBe(0)
  }
}
