/**
 * CodeCityAimedInteractor.ts — test-only DefaultLeafInteractor whose ray can be aimed at an exact
 * world point (e.g. a visible patch of a district floor) instead of the target's transform origin.
 *
 * The stock DefaultLeafInteractor points its ray from the camera at the target's origin. For a
 * district plate, that origin can sit under a building, and CodeCityCityView deliberately ignores
 * district pinches whose ray passes through an unchanged building. A real user aims at floor they
 * can see, so the district scenarios aim at an exposed floor point found by findExposedFloorPoint().
 */
import {DefaultLeafInteractor} from "Leaf.lspkg/Interactors/interactor/DefaultLeafInteractor"
import {Interactable} from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {EVENT_TIMEOUT_MS} from "./CodeCityLeafHelpers"

export class CodeCityAimedInteractor extends DefaultLeafInteractor {
  /** World point the ray aims at for the next trigger; null = stock behaviour. */
  aimWorld: vec3 | null = null

  constructor() {
    super("CodeCityAimedInteractor")
    this.eventTimeoutMs = EVENT_TIMEOUT_MS
  }

  protected async setTarget(target: Interactable): Promise<void> {
    if (this.aimWorld === null) {
      await super.setTarget(target)
      return
    }
    if (isNull(target)) {
      throw new Error("Target is null.")
    }
    this.overrideInteractable = target
    this.startPoint = WorldCameraFinderProvider.getInstance().getWorldPosition()
    this.endPoint = this.aimWorld
  }
}
