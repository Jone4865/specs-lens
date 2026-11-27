/**
 * LeafIndex.ts — registers the 코드 도시 (Code City) LEAF scenarios, one per done criterion
 * (plus extras). Attached to the root SceneObject "LeafIndex".
 */
import {scenariosIndex} from "Leaf.lspkg/Scenarios/decorator/ScenarioIndexDecorator"
import {ScenarioMetadata} from "Leaf.lspkg/Scenarios/scenario/ScenarioMetadata"
import {CodeCityC1PlacementScenario} from "./CodeCityC1PlacementScenario"
import {CodeCityC2CityScenario} from "./CodeCityC2CityScenario"
import {CodeCityC3CardScenario} from "./CodeCityC3CardScenario"
import {CodeCityC4CheckScenario} from "./CodeCityC4CheckScenario"
import {CodeCityC5ZoomDocsScenario} from "./CodeCityC5ZoomDocsScenario"
import {CodeCityC5ZoomSrcScenario} from "./CodeCityC5ZoomSrcScenario"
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
    {id: "codecity-c5-zoom-docs", typename: CodeCityC5ZoomDocsScenario.getTypeName()},
    {id: "codecity-c5-zoom-src", typename: CodeCityC5ZoomSrcScenario.getTypeName()},
    {id: "codecity-extra-review-complete", typename: CodeCityReviewCompleteScenario.getTypeName()},
    {id: "codecity-extra-ik-reach", typename: CodeCityIKReachScenario.getTypeName()},
  ]
}
