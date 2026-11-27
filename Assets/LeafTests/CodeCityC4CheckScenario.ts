/**
 * Done criterion 4 — 카드를 한 번 더 집으면 그 건물의 공사 표시가 사라지고, 받침판에 보이는 "남은 공사"
 * 숫자가 하나 줄어든다.
 *
 * Checks: pinch Building/src/App.tsx (card opens), pinch InfoCard -> Marker/src/App.tsx hidden,
 * App.tsx checked, remaining = before - 1, the visible RemainingCounterText reads "남은 공사 <n-1>",
 * the card closes and the other markers stay.
 */
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {sleep, waitUntil} from "Leaf.lspkg/Utils/common/Utils"
import {changedFiles, log, makeInteractor, pinch, placeCity, req, shown, textOf} from "./CodeCityLeafHelpers"

const PATH = "src/App.tsx"

@component
export class CodeCityC4CheckScenario extends Scenario {
  async run(): Promise<void> {
    const interactor = makeInteractor()
    const main = await placeCity(interactor)

    const before = main.getState()
    log(`before: remaining ${before.remaining}/${before.totalChanged}, counter "${textOf("RemainingCounterText")}"`)
    expect(shown("RemainingCounter"), "RemainingCounter visible on the plate").toBe(true)
    expect(textOf("RemainingCounterText"), "counter text before").toBe("남은 공사 " + before.remaining)
    expect(before.remaining > 0, "something left to review").toBe(true)
    expect(req("Marker/" + PATH).isEnabledInHierarchy, "App.tsx marker visible before").toBe(true)

    await pinch(interactor, "Building/" + PATH)
    await waitUntil(() => req("InfoCard").isEnabledInHierarchy, 2000, () => "InfoCard never appeared")
    await sleep(150)
    expect(main.getState().selectedPath, "card is for App.tsx").toBe(PATH)
    expect(main.getState().remaining, "opening the card does not check it").toBe(before.remaining)

    await pinch(interactor, "InfoCard", true)
    await waitUntil(() => !req("Marker/" + PATH).isEnabledInHierarchy, 2000, () => "Marker/src/App.tsx still visible")
    await sleep(150)

    const after = main.getState()
    const info = main.getBuildingInfo(PATH)
    log(`after: remaining ${after.remaining}, checked ${after.checkedPaths.join(",")}, counter "${textOf("RemainingCounterText")}"`)
    expect(info.markerVisible, "App.tsx markerVisible").toBe(false)
    expect(info.checked, "App.tsx checked").toBe(true)
    expect(after.remaining, "remaining decremented by one").toBe(before.remaining - 1)
    expect(after.checkedPaths.indexOf(PATH) >= 0, "checkedPaths contains App.tsx").toBe(true)
    expect(shown("RemainingCounter"), "RemainingCounter still visible").toBe(true)
    expect(textOf("RemainingCounterText"), "counter text after").toBe("남은 공사 " + (before.remaining - 1))
    expect(req("InfoCard").isEnabledInHierarchy, "card closes after the check").toBe(false)
    for (const f of changedFiles()) {
      if (f.path === PATH) continue
      expect(req("Marker/" + f.path).isEnabledInHierarchy, `Marker/${f.path} untouched`).toBe(true)
    }
  }
}
