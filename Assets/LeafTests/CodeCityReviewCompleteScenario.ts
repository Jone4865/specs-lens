/**
 * Extra (brief "When things show", not a done criterion): checking all six changed buildings drives
 * the counter to "리뷰 완료" with every marker gone; re-opening an already-checked building shows the
 * card with the "확인함" badge, and pinching it again does not change the count.
 */
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {sleep, waitUntil} from "Leaf.lspkg/Utils/common/Utils"
import {changedFiles, log, makeInteractor, pinch, placeCity, req, shown, textOf} from "./CodeCityLeafHelpers"

@component
export class CodeCityReviewCompleteScenario extends Scenario {
  async run(): Promise<void> {
    const interactor = makeInteractor()
    const main = await placeCity(interactor)
    const files = changedFiles()

    for (const f of files) {
      const before = main.getState().remaining
      await pinch(interactor, "Building/" + f.path)
      await waitUntil(() => req("InfoCard").isEnabledInHierarchy && main.getState().selectedPath === f.path, 2000, () => `card for ${f.path}`)
      await sleep(100)
      await pinch(interactor, "InfoCard", true)
      await waitUntil(() => main.getState().remaining === before - 1, 2000, () => `remaining after checking ${f.path}`)
      await sleep(100)
      const counter = textOf("RemainingCounterText")
      log(`checked ${f.path}: remaining ${main.getState().remaining}, counter "${counter}"`)
      if (before - 1 > 0) {
        expect(counter, "counter text").toBe("남은 공사 " + (before - 1))
      }
    }
    expect(main.getState().remaining, "remaining after all checks").toBe(0)
    expect(textOf("RemainingCounterText"), "counter at zero").toBe("리뷰 완료")
    expect(shown("RemainingCounter"), "counter still visible at zero").toBe(true)
    for (const f of files) {
      expect(req("Marker/" + f.path).isEnabledInHierarchy, `Marker/${f.path} gone`).toBe(false)
    }

    // Re-open an already-checked building.
    await pinch(interactor, "Building/src/App.tsx")
    await waitUntil(() => req("InfoCard").isEnabledInHierarchy, 2000, () => "card for a checked building never appeared")
    await sleep(150)
    expect(shown("InfoCardBadge"), "확인함 badge shown on a checked building's card").toBe(true)
    expect(shown("InfoCardHint"), "check hint hidden on a checked building's card").toBe(false)
    expect(textOf("InfoCardBadgeText"), "badge text").toBe("확인함")
    await pinch(interactor, "InfoCard", true)
    await sleep(200)
    expect(main.getState().remaining, "remaining unchanged by re-pinching a checked card").toBe(0)
    expect(req("InfoCard").isEnabledInHierarchy, "card closes").toBe(false)
  }
}
