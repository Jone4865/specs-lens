/**
 * LeafIndex.ts — registers the 코드 도시 (Code City) LEAF scenarios, one per done criterion
 * (criterion 5 has two: one level and two levels), plus extras. Attached to the root SceneObject
 * "LeafIndex". All scenarios derive their expectations from the snapshot the Lens is showing.
 */
import {scenariosIndex} from "Leaf.lspkg/Scenarios/decorator/ScenarioIndexDecorator"
import {ScenarioMetadata} from "Leaf.lspkg/Scenarios/scenario/ScenarioMetadata"
import {CodeCityC1PlacementScenario} from "./CodeCityC1PlacementScenario"
import {CodeCityC2CityScenario} from "./CodeCityC2CityScenario"
import {CodeCityC3CardScenario} from "./CodeCityC3CardScenario"
import {CodeCityC4CheckScenario} from "./CodeCityC4CheckScenario"
import {CodeCityC5ZoomBusiestScenario} from "./CodeCityC5ZoomBusiestScenario"
import {CodeCityC5ZoomNestedScenario} from "./CodeCityC5ZoomNestedScenario"
import {CodeCityReviewCompleteScenario} from "./CodeCityReviewCompleteScenario"
import {CodeCityIKReachScenario} from "./CodeCityIKReachScenario"

@component
export class LeafIndex extends BaseScriptComponent {
  @scenariosIndex
  static scenariosIndex: ScenarioMetadata[] = [
    {id: "codecity-c1-place", typename: CodeCityC1PlacementScenario.getTypeName()},
    {id: "codecity-c2-city", typename: CodeCityC2CityScenario.getTypeName()},
    {id: "codecity-c3-card", typename: CodeCityC3CardScenario.getTypeName()},
    {id: "codecity-c4-check", typename: CodeCityC4CheckScenario.getTypeName()},
    {id: "codecity-c5-zoom-busiest", typename: CodeCityC5ZoomBusiestScenario.getTypeName()},
    {id: "codecity-c5-zoom-nested", typename: CodeCityC5ZoomNestedScenario.getTypeName()},
    {id: "codecity-extra-review-complete", typename: CodeCityReviewCompleteScenario.getTypeName()},
    {id: "codecity-extra-ik-reach", typename: CodeCityIKReachScenario.getTypeName()},
  ]
}
