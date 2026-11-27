/**
 * Done criterion 5 (one level) — 동네 바닥 판을 집으면 그 폴더만 받침판 크기로 커지고 폴더 이름이
 * 뜬다. "전체" 버튼을 집으면 원래 도시로 돌아온다.
 *
 * Data-agnostic: zooms into the top-level folder with the most changed files of the active snapshot
 * (pinching its DistrictHandle strip at a patch visible from the eye), checks that only that
 * folder's buildings and sub-districts remain and fill the plate with "<folder>/" shown, then
 * pinches "전체" and checks the whole city is back.
 */
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {busiestChildFolder, changedCountIn, log, waitForCityReady} from "./CodeCityLeafHelpers"
import {runZoomFlow} from "./CodeCityZoomFlow"

@component
export class CodeCityC5ZoomBusiestScenario extends Scenario {
  async run(): Promise<void> {
    await waitForCityReady()
    const folder = busiestChildFolder("")
    expect(folder !== null, "active snapshot has a top-level folder with changed files").toBe(true)
    log(`busiest top-level folder: ${folder}/ (${changedCountIn(folder)} changed files)`)
    await runZoomFlow([folder])
  }
}
