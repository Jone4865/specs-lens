/**
 * Done criterion 2 — 도시는 미리 넣어 둔 저장소 데이터대로 선다. 폴더마다 동네, 파일마다 건물이 하나씩
 * 있고, 이번에 바뀐 파일만 공사 중 표시와 함께 크고 또렷하게 보인다. 많이 바뀐 건물일수록 더 밝다.
 * 안 바뀐 건물은 작고 흐릿하며, 집어도 반응하지 않는다.
 *
 * Checks (after the drop + rise): one Building/<path> per snapshot file (42) inside its folder's
 * District plate; one District per top-level folder plus (root); Marker/<path> exactly on the 6
 * changed files and visible; changed footprint >= 3 cm and larger than any unchanged one; changed
 * bodies opaque, unchanged translucent; brightness ordered by churn (getter and rendered marker
 * colour); unchanged buildings have no Interactable and no collider and report interactive=false.
 */
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {findInteractablesByName} from "Leaf.lspkg/Interactors/InteractableUtils"
import {findSceneObjectsByName} from "Leaf.lspkg/Utils/common/Utils"
import {
  boxExtents,
  changedFiles,
  findByPrefix,
  liveDistricts,
  log,
  makeInteractor,
  placeCity,
  req,
  snapshotFiles,
  toLocal,
  unchangedFiles,
} from "./CodeCityLeafHelpers"

function childNamed(parent: SceneObject, name: string): SceneObject {
  for (let i = 0; i < parent.getChildrenCount(); i++) {
    if (parent.getChild(i).name === name) return parent.getChild(i)
  }
  throw new Error(`"${parent.name}" has no child "${name}"`)
}

function bodyAlpha(path: string): number {
  const body = childNamed(req("Building/" + path), "Body")
  const rmv = body.getComponent("Component.RenderMeshVisual") as RenderMeshVisual
  return rmv.mainMaterial.mainPass.baseColor.w
}

function markerLuma(path: string): number {
  const marker = req("Marker/" + path)
  const stripe = childNamed(marker, "Stripe")
  const c = (stripe.getComponent("Component.RenderMeshVisual") as RenderMeshVisual).mainMaterial.mainPass.baseColor
  return c.x + c.y + c.z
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
    const interactor = makeInteractor()
    const main = await placeCity(interactor)
    const files = snapshotFiles()
    const changed = changedFiles()
    const unchanged = unchangedFiles()
    expect(files.length, "snapshot file count").toBe(42)
    expect(changed.length, "snapshot changed count").toBe(6)
    expect(main.getState().snapshotId, "snapshot id").toBe("slab-or-skip")
    expect(main.getState().totalChanged, "totalChanged").toBe(6)

    // --- One building per file ---
    const buildings = findByPrefix("Building/")
    expect(buildings.length, "Building/* objects").toBe(files.length)
    for (const f of files) {
      expect(findSceneObjectsByName("Building/" + f.path).length, `exactly one Building/${f.path}`).toBe(1)
      const info = main.getBuildingInfo(f.path)
      expect(info !== null, `getBuildingInfo(${f.path}) not null`).toBe(true)
      expect(info.visible, `Building/${f.path} visible`).toBe(true)
    }

    // --- One district per top-level folder (+ the root loose-files district) ---
    const expected: string[] = []
    for (const f of files) {
      const i = f.path.indexOf("/")
      const name = i < 0 ? "District/(root)" : "District/" + f.path.substring(0, i)
      if (expected.indexOf(name) < 0) expected.push(name)
    }
    expected.sort()
    const districts = liveDistricts().map((d) => d.name).sort()
    log(`districts: ${districts.join(", ")}`)
    expect(districts.join("|"), "district set = top-level folders + (root)").toBe(expected.join("|"))
    for (const name of expected) {
      const its = findInteractablesByName(name, undefined, true)
      if (name === "District/(root)") {
        expect(its.length, "District/(root) is not zoomable").toBe(0)
      } else {
        expect(its.length, `${name} has one enabled Interactable`).toBe(1)
      }
    }

    // Every building stands inside its folder's district plate (City-local xz).
    const city = req("City")
    let outside = 0
    for (const f of files) {
      const i = f.path.indexOf("/")
      const dName = i < 0 ? "District/(root)" : "District/" + f.path.substring(0, i)
      const ext = boxExtents(req(dName), city)
      const c = toLocal(city, req("Building/" + f.path).getTransform().getWorldPosition())
      if (c.x < ext.min.x - 0.01 || c.x > ext.max.x + 0.01 || c.z < ext.min.z - 0.01 || c.z > ext.max.z + 0.01) {
        outside++
        log(`Building/${f.path} at (${c.x.toFixed(2)}, ${c.z.toFixed(2)}) is outside ${dName}`)
      }
    }
    expect(outside, "buildings outside their folder district").toBe(0)

    // --- Construction markers only on the changed files ---
    const markers = findByPrefix("Marker/")
    expect(markers.length, "Marker/* objects").toBe(changed.length)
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

    // --- Changed: big and clear; unchanged: small and dim ---
    let minChangedFp = Infinity
    let maxUnchangedFp = 0
    for (const f of changed) {
      const info = main.getBuildingInfo(f.path)
      minChangedFp = Math.min(minChangedFp, info.footprintCm)
      expect(info.footprintCm >= 3, `${f.path} footprint ${info.footprintCm} >= 3 cm`).toBe(true)
      expect(bodyAlpha(f.path), `${f.path} body opaque`).toBe(1)
    }
    for (const f of unchanged) {
      const info = main.getBuildingInfo(f.path)
      maxUnchangedFp = Math.max(maxUnchangedFp, info.footprintCm)
      expect(bodyAlpha(f.path) < 1, `${f.path} body translucent (dim)`).toBe(true)
      expect(info.brightness, `${f.path} brightness`).toBe(0)
    }
    log(`footprints: changed min ${minChangedFp}, unchanged max ${maxUnchangedFp}`)
    expect(maxUnchangedFp < minChangedFp, "every unchanged building is smaller than every changed one").toBe(true)

    // --- Brighter with more change (additions + deletions) ---
    const byChurn = changed.slice().sort((a, b) => b.additions + b.deletions - (a.additions + a.deletions))
    for (let i = 0; i + 1 < byChurn.length; i++) {
      const a = byChurn[i]
      const b = byChurn[i + 1]
      const ca = a.additions + a.deletions
      const cb = b.additions + b.deletions
      const ba = main.getBuildingInfo(a.path).brightness
      const bb = main.getBuildingInfo(b.path).brightness
      log(`${a.path} churn ${ca} brightness ${ba.toFixed(3)} marker ${markerLuma(a.path).toFixed(3)}`)
      if (ca > cb) {
        expect(ba > bb, `brightness(${a.path}, ${ca}) > brightness(${b.path}, ${cb})`).toBe(true)
        expect(markerLuma(a.path) > markerLuma(b.path), `rendered marker(${a.path}) brighter than marker(${b.path})`).toBe(true)
      }
    }
    expect(
      main.getBuildingInfo("src/components/CardDetail.tsx").brightness > main.getBuildingInfo("src/App.tsx").brightness,
      "CardDetail.tsx (72 lines) brighter than App.tsx (8 lines)",
    ).toBe(true)

    // --- Unchanged buildings do not react to pinches ---
    for (const f of unchanged) {
      const root = req("Building/" + f.path)
      expect(findInteractablesByName("Building/" + f.path).length, `Building/${f.path} has no Interactable`).toBe(0)
      expect(hasColliderInSubtree(root), `Building/${f.path} has no collider`).toBe(false)
      expect(main.getBuildingInfo(f.path).interactive, `${f.path} interactive`).toBe(false)
    }
    for (const f of changed) {
      expect(findInteractablesByName("Building/" + f.path, undefined, true).length, `Building/${f.path} pinchable`).toBe(1)
      expect(main.getBuildingInfo(f.path).interactive, `${f.path} interactive`).toBe(true)
    }
    expect(main.getBuildingInfo("docs/screenshot.png").interactive, "docs/screenshot.png interactive").toBe(false)
  }
}
