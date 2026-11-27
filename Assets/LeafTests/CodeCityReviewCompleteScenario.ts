/**
 * Extra (brief "When things show", not a done criterion): checking every changed building of the
 * active snapshot drives the counter down one by one to "리뷰 완료" with every marker gone;
 * re-opening an already-checked building shows the card with the "확인함" badge, and pinching it
 * again does not change the count.
 *
 * The checks run in the whole-city view with LEAF's scripted interactor, which targets each
 * building's Interactable directly. On dense data the overview overlaps buildings, so this does NOT
 * prove each one is reachable by a real ray there (that is the IK-reach extra's job); it proves
 * the review loop and counter over all changed files. Above MAX_REVIEW_ALL changed files the run
 * is skipped (logged as SKIPPED) to stay within the scenario timeout.
 */
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {sleep, waitUntil} from "Leaf.lspkg/Utils/common/Utils"
import {changedFiles, log, makeInteractor, pinch, placeCity, req, shown, textOf} from "./CodeCityLeafHelpers"

/** ~1 s per file (pinch building + pinch card); keeps the run well inside the 600 s scenario timeout. */
const MAX_REVIEW_ALL = 150

@component
export class CodeCityReviewCompleteScenario extends Scenario {
  async run(): Promise<void> {
    const interactor = makeInteractor()
    const main = await placeCity(interactor)
    const files = changedFiles()
    expect(main.getState().totalChanged, "totalChanged = changed files of the active snapshot").toBe(files.length)
    if (files.length > MAX_REVIEW_ALL) {
      log(`SKIPPED review-complete: ${files.length} changed files > ${MAX_REVIEW_ALL}`)
      return
    }
    log(`checking all ${files.length} changed files`)
    const t0 = getTime()

    for (const f of files) {
      const before = main.getState().remaining
      await pinch(interactor, "Building/" + f.path)
      await waitUntil(() => req("InfoCard").isEnabledInHierarchy && main.getState().selectedPath === f.path, 2000, () => `card for ${f.path}`)
      await sleep(80)
      await pinch(interactor, "InfoCardConfirm", true)
      await waitUntil(() => main.getState().remaining === before - 1, 2000, () => `remaining after checking ${f.path}`)
      await sleep(80)
      const counter = textOf("RemainingCounterText")
      expect(main.getBuildingInfo(f.path).markerVisible, `${f.path} marker hidden after its check`).toBe(false)
      if (before - 1 > 0) {
        expect(counter, `counter text after checking ${f.path}`).toBe("남은 공사 " + (before - 1))
      }
    }
    log(`checked ${files.length} files in ${(getTime() - t0).toFixed(1)} s`)
    expect(main.getState().remaining, "remaining after all checks").toBe(0)
    expect(main.getState().checkedPaths.length, "checkedPaths after all checks").toBe(files.length)
    expect(textOf("RemainingCounterText"), "counter at zero").toBe("리뷰 완료")
    expect(shown("RemainingCounter"), "counter still visible at zero").toBe(true)
    let stillMarked = 0
    for (const f of files) {
      if (req("Marker/" + f.path).isEnabledInHierarchy) stillMarked++
    }
    expect(stillMarked, "markers still visible after reviewing everything").toBe(0)

    // Re-open an already-checked building.
    const again = files[0].path
    await pinch(interactor, "Building/" + again)
    await waitUntil(() => req("InfoCard").isEnabledInHierarchy, 2000, () => "card for a checked building never appeared")
    await sleep(150)
    expect(main.getState().selectedPath, "re-opened card is for the checked building").toBe(again)
    expect(shown("InfoCardBadge"), "확인함 badge shown on a checked building's card").toBe(true)
    expect(shown("InfoCardConfirm"), "확인하기 button hidden on a checked building's card").toBe(false)
    expect(textOf("InfoCardBadgeText"), "badge text").toBe("확인함")
    await pinch(interactor, "InfoCard", true)
    await sleep(200)
    expect(main.getState().remaining, "remaining unchanged by folding a checked card").toBe(0)
    expect(req("InfoCard").isEnabledInHierarchy, "card closes").toBe(false)
  }
}
