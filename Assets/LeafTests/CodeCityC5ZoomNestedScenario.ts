/**
 * Done criterion 5 (two levels) — "하위 폴더가 있으면 한 번에 한 단계씩 들어간다", then "전체" goes
 * straight back to the whole city.
 *
 * Data-agnostic: picks the nested folder (top-level folder -> one of its child folders) with the
 * most changed files of the active snapshot, zooms in one level at a time through the DistrictHandle
 * strips, checks each level (visible buildings, sub-districts, plate fill, "<folder>/" label), then
 * pinches "전체" once and checks the whole city is restored.
 */
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {changedCountIn, log, nestedZoomPath, waitForCityReady} from "./CodeCityLeafHelpers"
import {runZoomFlow} from "./CodeCityZoomFlow"

@component
export class CodeCityC5ZoomNestedScenario extends Scenario {
  async run(): Promise<void> {
    await waitForCityReady()
    const path = nestedZoomPath()
    expect(path !== null, "active snapshot has a nested folder (folder/subfolder)").toBe(true)
    log(`nested zoom path: ${path.map((p) => `${p}/ (${changedCountIn(p)} changed)`).join(" -> ")}`)
    await runZoomFlow(path)
  }
}
