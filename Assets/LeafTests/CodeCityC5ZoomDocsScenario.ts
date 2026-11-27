/**
 * Done criterion 5 (docs) — pinch District/docs with the stock LEAF ray, check the zoom fills the
 * plate and shows "docs/", then pinch "전체" (OverviewButton) and check the whole city is back.
 */
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {runZoomFlow} from "./CodeCityZoomFlow"

@component
export class CodeCityC5ZoomDocsScenario extends Scenario {
  async run(): Promise<void> {
    await runZoomFlow("docs", false)
  }
}
