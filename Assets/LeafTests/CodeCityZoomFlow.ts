/**
 * CodeCityZoomFlow.ts — shared body of the done-criterion-5 scenarios (district zoom + "전체").
 *
 * 동네 바닥 판을 집으면 그 폴더만 받침판 크기로 커지고 폴더 이름이 뜬다. "전체" 버튼을 집으면 원래
 * 도시로 돌아온다.
 */
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {sleep, waitUntil} from "Leaf.lspkg/Utils/common/Utils"
import {CodeCityAimedInteractor} from "./CodeCityAimedInteractor"
import {
  ZOOM_SETTLE_MS,
  boxExtents,
  findExposedFloorPoint,
  liveDistricts,
  log,
  pinch,
  placeCity,
  req,
  shown,
  snapshotFiles,
  textOf,
  unionExtents,
} from "./CodeCityLeafHelpers"

/**
 * @param folder top-level folder to zoom into ("docs", "src", ...).
 * @param aimAtVisibleFloor true: aim the pinch ray at a floor patch of the district the user can see
 *   (the way a person aims); false: stock LEAF ray at the district's transform origin.
 */
export async function runZoomFlow(folder: string, aimAtVisibleFloor: boolean): Promise<void> {
  const interactor = new CodeCityAimedInteractor()
  const main = await placeCity(interactor)
  const side = main.getState().plateSideCm
  const districtName = "District/" + folder
  const city = req("City")
  const rootDistricts = liveDistricts().map((d) => d.name).sort().join("|")
  const before = boxExtents(req(districtName), city)
  const beforeW = before.max.x - before.min.x
  const beforeD = before.max.z - before.min.z

  // Diagnostic only: how much of each zoomable district floor a pinch ray can reach from this eye.
  for (const name of ["District/docs", "District/public", "District/scripts", "District/src"]) {
    findExposedFloorPoint(name)
  }

  expect(main.getState().zoomedFolder, "whole city before zoom").toBe("")
  expect(shown("OverviewButton"), "OverviewButton hidden before zoom").toBe(false)
  expect(shown("FolderLabel"), "FolderLabel hidden before zoom").toBe(false)

  // --- Zoom into the folder ---
  if (aimAtVisibleFloor) {
    const p = findExposedFloorPoint(districtName)
    expect(p !== null, `some floor of ${districtName} is visible from the user's eye`).toBe(true)
    interactor.aimWorld = p
    log(`aiming at exposed ${districtName} floor ${p.toString()}`)
  }
  await pinch(interactor, districtName, true)
  interactor.aimWorld = null
  await waitUntil(
    () => main.getState().zoomedFolder === folder,
    2000,
    () => `zoomedFolder='${main.getState().zoomedFolder}' after pinching ${districtName} (pinch ignored?)`,
  )
  await sleep(ZOOM_SETTLE_MS)

  const zoomed = main.getState()
  expect(zoomed.zoomDepth, "zoomDepth").toBe(1)
  expect(shown("FolderLabel"), "FolderLabel shown while zoomed").toBe(true)
  expect(textOf("FolderLabelText"), "folder name label").toBe(folder + "/")
  expect(shown("OverviewButton"), "OverviewButton shown while zoomed").toBe(true)
  expect(textOf("OverviewButtonText"), "overview button label").toBe("전체")

  // Only this folder's buildings remain.
  let wrong = 0
  for (const f of snapshotFiles()) {
    const inFolder = f.path.indexOf(folder + "/") === 0
    if (main.getBuildingInfo(f.path).visible !== inFolder) {
      wrong++
      log(`visibility wrong for ${f.path} (inFolder ${inFolder})`)
    }
  }
  expect(wrong, "buildings whose visibility does not match the zoomed folder").toBe(0)

  // The folder fills the plate.
  const districts = liveDistricts()
  log(`zoomed districts: ${districts.map((d) => d.name).join(", ")}`)
  const u = unionExtents(districts.map((d) => boxExtents(d, city)))
  expect(u !== null, "zoomed layout has district plates").toBe(true)
  const w = u.max.x - u.min.x
  const d = u.max.z - u.min.z
  log(`${districtName}: ${beforeW.toFixed(1)} x ${beforeD.toFixed(1)} cm before, ${w.toFixed(1)} x ${d.toFixed(1)} cm zoomed, plate ${side} cm`)
  expect(w >= 0.8 * side && d >= 0.8 * side, "zoomed folder spans >= 80% of the plate in both directions").toBe(true)
  expect(w * d > beforeW * beforeD * 1.5, "zoomed folder area grew").toBe(true)
  for (const dist of districts) {
    const name = dist.name
    expect(name === "District/" + folder + "/*" || name.indexOf("District/" + folder + "/") === 0, `${name} belongs to ${folder}`).toBe(true)
  }

  // --- "전체" returns to the whole city ---
  await pinch(interactor, "OverviewButton", true)
  await waitUntil(() => main.getState().zoomedFolder === "", 2000, () => `zoomedFolder='${main.getState().zoomedFolder}' after 전체`)
  await sleep(ZOOM_SETTLE_MS)
  const back = main.getState()
  expect(back.zoomDepth, "zoomDepth after 전체").toBe(0)
  expect(shown("OverviewButton"), "OverviewButton hidden after 전체").toBe(false)
  expect(shown("FolderLabel"), "FolderLabel hidden after 전체").toBe(false)
  let hidden = 0
  for (const f of snapshotFiles()) {
    if (!main.getBuildingInfo(f.path).visible) hidden++
  }
  expect(hidden, "buildings hidden after 전체").toBe(0)
  expect(liveDistricts().map((dd) => dd.name).sort().join("|"), "root districts restored").toBe(rootDistricts)
  const restored = boxExtents(req(districtName), city)
  expect(
    Math.abs(restored.max.x - restored.min.x - beforeW) < 0.05 && Math.abs(restored.max.z - restored.min.z - beforeD) < 0.05,
    `${districtName} back to its overview size`,
  ).toBe(true)
}
