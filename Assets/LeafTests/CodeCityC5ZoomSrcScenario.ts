/**
 * Done criterion 5 (src) — the busiest folder. The pinch ray is aimed at a patch of the District/src
 * floor the user can actually see (not at the plate's origin, which sits under buildings), then the
 * zoom, folder label and "전체" return are checked.
 */
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {runZoomFlow} from "./CodeCityZoomFlow"

@component
export class CodeCityC5ZoomSrcScenario extends Scenario {
  async run(): Promise<void> {
    await runZoomFlow("src", true)
  }
}
