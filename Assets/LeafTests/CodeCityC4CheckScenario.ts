/**
 * Done criterion 4 — 카드를 한 번 더 집으면 그 건물의 공사 표시가 사라지고, 받침판에 보이는 "남은 공사"
 * 숫자가 하나 줄어든다.
 *
 * Data-agnostic: uses the active snapshot's most-changed file. Pinch its building (card opens),
 * pinch InfoCard -> its Marker hides, the file is checked, remaining = before - 1, the visible
 * RemainingCounterText reads "남은 공사 <n-1>" (or "리뷰 완료" if that was the last one), the card
 * closes and every other changed file's marker stays.
 */
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {sleep, waitUntil} from "Leaf.lspkg/Utils/common/Utils"
import {changedByChurn, changedFiles, log, makeInteractor, pinch, placeCity, req, shown, textOf} from "./CodeCityLeafHelpers"

function counterTextFor(remaining: number): string {
  return remaining > 0 ? "남은 공사 " + remaining : "리뷰 완료"
}

@component
export class CodeCityC4CheckScenario extends Scenario {
  async run(): Promise<void> {
    const interactor = makeInteractor()
    const main = await placeCity(interactor)
    const path = changedByChurn()[0].path

    const before = main.getState()
    log(`checking ${path}; before: remaining ${before.remaining}/${before.totalChanged}, counter "${textOf("RemainingCounterText")}"`)
    expect(before.totalChanged, "totalChanged = changed files of the active snapshot").toBe(changedFiles().length)
    expect(shown("RemainingCounter"), "RemainingCounter visible on the plate").toBe(true)
    expect(textOf("RemainingCounterText"), "counter text before").toBe(counterTextFor(before.remaining))
    expect(before.remaining > 0, "something left to review").toBe(true)
    expect(req("Marker/" + path).isEnabledInHierarchy, `${path} marker visible before`).toBe(true)

    await pinch(interactor, "Building/" + path)
    await waitUntil(() => req("InfoCard").isEnabledInHierarchy, 2000, () => "InfoCard never appeared")
    await sleep(150)
    expect(main.getState().selectedPath, `card is for ${path}`).toBe(path)
    expect(main.getState().remaining, "opening the card does not check it").toBe(before.remaining)
    expect(shown("InfoCardConfirm"), "확인하기 button shown in the open card").toBe(true)

    // Pinching the card body only folds it (user design 2026-11-28): no check.
    await pinch(interactor, "InfoCard", true)
    await waitUntil(() => !req("InfoCard").isEnabledInHierarchy, 2000, () => "card did not fold on a body pinch")
    await sleep(150)
    expect(main.getState().remaining, "folding the card does not check it").toBe(before.remaining)
    expect(req("Marker/" + path).isEnabledInHierarchy, `${path} marker still visible after folding`).toBe(true)

    // Re-open and press 확인하기.
    await pinch(interactor, "Building/" + path)
    await waitUntil(() => req("InfoCard").isEnabledInHierarchy && main.getState().selectedPath === path, 2000, () => "card did not re-open")
    await sleep(150)
    expect(shown("InfoCardConfirm"), "확인하기 button present after re-opening").toBe(true)
    await pinch(interactor, "InfoCardConfirm", true)
    await waitUntil(() => !req("Marker/" + path).isEnabledInHierarchy, 2000, () => `Marker/${path} still visible`)
    await sleep(150)

    const after = main.getState()
    const info = main.getBuildingInfo(path)
    log(`after: remaining ${after.remaining}, checked ${after.checkedPaths.join(",")}, counter "${textOf("RemainingCounterText")}"`)
    expect(info.markerVisible, `${path} markerVisible`).toBe(false)
    expect(info.checked, `${path} checked`).toBe(true)
    expect(after.remaining, "remaining decremented by one").toBe(before.remaining - 1)
    expect(after.checkedPaths.indexOf(path) >= 0, `checkedPaths contains ${path}`).toBe(true)
    expect(shown("RemainingCounter"), "RemainingCounter still visible").toBe(true)
    expect(textOf("RemainingCounterText"), "counter text after").toBe(counterTextFor(before.remaining - 1))
    expect(req("InfoCard").isEnabledInHierarchy, "card closes after the check").toBe(false)
    let untouched = 0
    for (const f of changedFiles()) {
      if (f.path === path) continue
      expect(req("Marker/" + f.path).isEnabledInHierarchy, `Marker/${f.path} untouched`).toBe(true)
      untouched++
    }
    log(`${untouched} other markers untouched`)
  }
}
