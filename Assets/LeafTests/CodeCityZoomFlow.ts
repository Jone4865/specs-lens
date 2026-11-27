/**
 * CodeCityZoomFlow.ts — shared body of the done-criterion-5 scenarios (district zoom + "전체").
 *
 * 동네 바닥 판을 집으면 그 폴더만 받침판 크기로 커지고 폴더 이름이 뜬다. "전체" 버튼을 집으면 원래
 * 도시로 돌아온다.
 *
 * District pinches aim at the building-free front strip "DistrictHandle/<folder>" (a child of
 * District/<folder> that zooms exactly like the plate) when part of it is visible from the eye
 * (findExposedFloorPoint); when the strip is hidden behind the district in front, they pinch the
 * floating folder tab "DistrictTab/<folder>" instead, which every zoomable district has. All expectations (which buildings stay,
 * which districts appear, the folder label) are derived from the active snapshot.
 */
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {findInteractableByName} from "Leaf.lspkg/Interactors/InteractableUtils"
import {sleep, waitUntil} from "Leaf.lspkg/Utils/common/Utils"
import {CodeCityMain} from "../Scripts/CodeCityMain"
import {CodeCityAimedInteractor} from "./CodeCityAimedInteractor"
import {
  Extents,
  ZOOM_SETTLE_MS,
  boxExtents,
  expectedDistrictNames,
  findExposedFloorPoint,
  inFolder,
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
 * Zooms into `folder` the way a person would: every zoomable district has a floating folder tab
 * "DistrictTab/<folder>" above the plate's back edge (never hidden by buildings); its floor strip
 * "DistrictHandle/<folder>" is pinched when some of it is visible from the eye, otherwise the tab.
 */
export async function zoomIntoFolder(interactor: CodeCityAimedInteractor, main: CodeCityMain, folder: string): Promise<void> {
  const handleName = "DistrictHandle/" + folder
  const tabName = "DistrictTab/" + folder
  const handle = findInteractableByName(handleName, undefined, true)
  expect(handle !== undefined, `${handleName} exists with an enabled Interactable`).toBe(true)
  const tab = findInteractableByName(tabName, undefined, true)
  expect(tab !== undefined, `${tabName} folder tab exists with an enabled Interactable`).toBe(true)
  const p = findExposedFloorPoint(handleName)
  let used = ""
  if (p !== null) {
    interactor.aimWorld = p
    log(`aiming at exposed ${handleName} point ${p.toString()}`)
    try {
      await pinch(interactor, handleName, true)
    } finally {
      interactor.aimWorld = null
    }
    used = handleName
  } else {
    log(`${handleName} is hidden behind buildings from the eye; pinching the folder tab ${tabName}`)
    await pinch(interactor, tabName, true)
    used = tabName
  }
  await waitUntil(
    () => main.getState().zoomedFolder === folder,
    2000,
    () => `zoomedFolder='${main.getState().zoomedFolder}' after pinching ${used} (pinch ignored?)`,
  )
  await sleep(ZOOM_SETTLE_MS)
}

/** Asserts the view shows exactly `folder`, filling the plate, with its name label and "전체". */
export function checkZoomedView(main: CodeCityMain, folder: string, depth: number): void {
  const st = main.getState()
  const side = st.plateSideCm
  expect(st.zoomedFolder, "zoomedFolder").toBe(folder)
  expect(st.zoomDepth, "zoomDepth").toBe(depth)
  expect(shown("FolderLabel"), "FolderLabel shown while zoomed").toBe(true)
  expect(textOf("FolderLabelText"), "folder name label").toBe(folder + "/")
  expect(shown("OverviewButton"), "OverviewButton shown while zoomed").toBe(true)
  expect(textOf("OverviewButtonText"), "overview button label").toBe("전체")

  // Only this folder's buildings remain.
  let wrong = 0
  let kept = 0
  for (const f of snapshotFiles()) {
    const want = inFolder(f.path, folder)
    if (want) kept++
    if (main.getBuildingInfo(f.path).visible !== want) {
      wrong++
      if (wrong <= 8) log(`visibility wrong for ${f.path} (in ${folder}: ${want})`)
    }
  }
  log(`${folder}/: ${kept} buildings expected visible`)
  expect(wrong, "buildings whose visibility does not match the zoomed folder").toBe(0)

  // Districts = the folder's child folders + its loose-files district (from the snapshot).
  const districts = liveDistricts()
  const names = districts.map((d) => d.name).sort()
  const expected = expectedDistrictNames(folder)
  log(`zoomed districts: ${names.join(", ")}; expected ${expected.join(", ")}`)
  expect(names.join("|"), `districts of ${folder}/ = its child folders + loose files`).toBe(expected.join("|"))
  for (const n of expected) {
    if (n.charAt(n.length - 1) === "*") continue
    const sub = n.substring("District/".length)
    expect(findInteractableByName("DistrictHandle/" + sub, undefined, true) !== undefined, `DistrictHandle/${sub} pinchable`).toBe(true)
  }

  // The folder fills the plate.
  const city = req("City")
  const u = unionExtents(districts.map((d) => boxExtents(d, city)))
  expect(u !== null, "zoomed layout has district plates").toBe(true)
  const w = u.max.x - u.min.x
  const d = u.max.z - u.min.z
  log(`${folder}/ zoomed: districts span ${w.toFixed(1)} x ${d.toFixed(1)} cm, plate ${side} cm`)
  expect(w >= 0.8 * side && d >= 0.8 * side, "zoomed folder spans >= 80% of the plate in both directions").toBe(true)
}

/** Pinches "전체" and asserts the whole city (root districts, sizes, every building) is back. */
export async function returnToOverview(
  interactor: CodeCityAimedInteractor,
  main: CodeCityMain,
  rootDistricts: string,
  rootSizes: {[name: string]: Extents},
): Promise<void> {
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
  const city = req("City")
  for (const name of Object.keys(rootSizes)) {
    const was = rootSizes[name]
    const now = boxExtents(req(name), city)
    expect(
      Math.abs(now.min.x - was.min.x) < 0.05 && Math.abs(now.max.x - was.max.x) < 0.05 &&
        Math.abs(now.min.z - was.min.z) < 0.05 && Math.abs(now.max.z - was.max.z) < 0.05,
      `${name} back to its overview rect`,
    ).toBe(true)
  }
}

/**
 * Places the city, zooms one level per entry of `path` (each entry a child folder of the previous
 * one; path[0] top-level), checks every level, then pinches "전체" once and checks the whole city.
 */
export async function runZoomFlow(path: string[]): Promise<void> {
  expect(path.length > 0, "zoom path not empty").toBe(true)
  const interactor = new CodeCityAimedInteractor()
  const main = await placeCity(interactor)
  const city = req("City")
  const rootList = liveDistricts()
  const rootDistricts = rootList.map((d) => d.name).sort().join("|")
  const rootSizes: {[name: string]: Extents} = {}
  for (const d of rootList) rootSizes[d.name] = boxExtents(d, city)
  log(`zoom path: ${path.join(" -> ")}; root districts ${rootDistricts}`)

  expect(rootDistricts, "root districts = top-level folders + (root)").toBe(expectedDistrictNames("").join("|"))
  expect(main.getState().zoomedFolder, "whole city before zoom").toBe("")
  expect(shown("OverviewButton"), "OverviewButton hidden before zoom").toBe(false)
  expect(shown("FolderLabel"), "FolderLabel hidden before zoom").toBe(false)

  for (let i = 0; i < path.length; i++) {
    const folder = path[i]
    const before = boxExtents(req("District/" + folder), city)
    const beforeArea = (before.max.x - before.min.x) * (before.max.z - before.min.z)
    await zoomIntoFolder(interactor, main, folder)
    checkZoomedView(main, folder, i + 1)
    const u = unionExtents(liveDistricts().map((d) => boxExtents(d, city)))
    const area = (u.max.x - u.min.x) * (u.max.z - u.min.z)
    log(`District/${folder}: ${beforeArea.toFixed(0)} cm^2 before, ${area.toFixed(0)} cm^2 zoomed`)
    expect(area > beforeArea * 1.5, `${folder}/ area grew when zoomed`).toBe(true)
  }

  await returnToOverview(interactor, main, rootDistricts, rootSizes)
}
