/**
 * Done criterion 3 — 공사 중 건물을 집으면 그 위에 카드가 뜨고 파일 이름, 추가·삭제 줄 수, 커밋 메시지
 * 한 줄이 보인다. 다른 건물을 집으면 카드가 그쪽으로 옮겨 간다.
 *
 * Checks: pinch Building/src/App.tsx -> the single InfoCard appears above that roof, facing the user,
 * with "App.tsx", "+5 / -3", the snapshot commit line and the path; the laptop screen stays clear.
 * Pinch Building/src/components/CardDetail.tsx -> the same card moves above CardDetail with
 * "CardDetail.tsx", "+46 / -26". Pinch Building/src/styles.css -> commit line updates to that file's.
 */
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {findSceneObjectsByName, sleep, waitUntil} from "Leaf.lspkg/Utils/common/Utils"
import {CodeCityMain} from "../Scripts/CodeCityMain"
import {
  cameraPos,
  fileByPath,
  laptopScreenOcclusion,
  log,
  makeInteractor,
  pinch,
  placeCity,
  req,
  textOf,
  toLocal,
} from "./CodeCityLeafHelpers"

const CARD_HALF_W = 6
const CARD_HALF_H = 3

function expectCardFor(main: CodeCityMain, path: string): vec3 {
  const f = fileByPath(path)
  const fileName = path.substring(path.lastIndexOf("/") + 1)
  const card = req("InfoCard")
  expect(card.isEnabledInHierarchy, `InfoCard shown for ${path}`).toBe(true)
  expect(main.getState().selectedPath, "selectedPath").toBe(path)
  expect(textOf("InfoCardTitle"), "InfoCardTitle").toBe(fileName)
  expect(textOf("InfoCardStats"), "InfoCardStats").toBe("+" + f.additions + " / -" + f.deletions)
  expect(textOf("InfoCardCommit"), "InfoCardCommit (one-line commit message)").toBe(f.lastCommit)
  expect(textOf("InfoCardPath"), "InfoCardPath").toBe(path)

  // Above the building: card bottom over the roof, building center under the card's width.
  const city = req("City")
  const cardPos = card.getTransform().getWorldPosition()
  const c = toLocal(city, cardPos)
  const b = toLocal(city, req("Building/" + path).getTransform().getWorldPosition())
  const info = main.getBuildingInfo(path)
  const roof = b.y + info.heightCm / 2
  const cardBottom = c.y - CARD_HALF_H
  log(`card for ${path}: center (${c.x.toFixed(2)}, ${c.y.toFixed(2)}, ${c.z.toFixed(2)}), building (${b.x.toFixed(2)}, roof ${roof.toFixed(2)}, ${b.z.toFixed(2)})`)
  expect(cardBottom > roof + 2, `card bottom ${cardBottom.toFixed(2)} above roof ${roof.toFixed(2)}`).toBe(true)
  expect(Math.abs(c.x - b.x) <= CARD_HALF_W, `building under the card horizontally (dx ${(c.x - b.x).toFixed(2)})`).toBe(true)
  expect(Math.abs(c.z - b.z) <= 1.5, `card over the building in depth (dz ${(c.z - b.z).toFixed(2)})`).toBe(true)

  // Faces the user (+Z toward the camera).
  const fwd = card.getTransform().getWorldRotation().multiplyVec3(new vec3(0, 0, 1))
  expect(fwd.dot(cameraPos().sub(cardPos).normalize()) > 0.5, "InfoCard faces the user").toBe(true)
  return cardPos
}

@component
export class CodeCityC3CardScenario extends Scenario {
  async run(): Promise<void> {
    const interactor = makeInteractor()
    const main = await placeCity(interactor)
    expect(req("InfoCard").isEnabledInHierarchy, "InfoCard hidden before any pinch").toBe(false)

    // 1. First changed building.
    await pinch(interactor, "Building/src/App.tsx")
    await waitUntil(() => req("InfoCard").isEnabledInHierarchy, 2000, () => "InfoCard never appeared")
    await sleep(150)
    const pos1 = expectCardFor(main, "src/App.tsx")
    expect(textOf("InfoCardCommit"), "App.tsx commit text").toBe("Editable sold prices; say plainly when live price search is off")
    expect(main.getState().laptopScreenClear, "laptopScreenClear with the card shown").toBe(true)
    const occ1 = laptopScreenOcclusion(req("CityAnchor"))
    log(`screen occlusion with card on App.tsx: ${occ1.blocked}/${occ1.total} ${occ1.blockers.join(", ")}`)
    expect(occ1.blocked, "camera->screen samples blocked with the card shown").toBe(0)

    // 2. Another changed building: the card moves there.
    await pinch(interactor, "Building/src/components/CardDetail.tsx")
    await waitUntil(() => main.getState().selectedPath === "src/components/CardDetail.tsx", 2000, () => "selection did not move")
    await sleep(150)
    const pos2 = expectCardFor(main, "src/components/CardDetail.tsx")
    log(`card moved ${pos1.distance(pos2).toFixed(2)} cm`)
    expect(pos1.distance(pos2) > 1, "card moved to the second building").toBe(true)
    expect(findSceneObjectsByName("InfoCard").length, "a single InfoCard exists").toBe(1)

    // 3. A building with a different commit message.
    await pinch(interactor, "Building/src/styles.css")
    await waitUntil(() => main.getState().selectedPath === "src/styles.css", 2000, () => "selection did not move")
    await sleep(150)
    expectCardFor(main, "src/styles.css")
    expect(textOf("InfoCardCommit"), "styles.css commit text").toBe("Give the tier dropdown its own chevron, inset from the right edge")
    expect(main.getState().laptopScreenClear, "laptopScreenClear with the card moved").toBe(true)
  }
}
