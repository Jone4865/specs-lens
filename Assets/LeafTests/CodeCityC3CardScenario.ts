/**
 * Done criterion 3 — 공사 중 건물을 집으면 그 위에 카드가 뜨고 파일 이름, 추가·삭제 줄 수, 커밋 메시지
 * 한 줄이 보인다. 다른 건물을 집으면 카드가 그쪽으로 옮겨 간다.
 *
 * Data-agnostic (active snapshot):
 *  A = the most-changed file (churn desc, path asc). Pinch -> the single InfoCard appears above that
 *      roof, facing the user, with its file name, "+adds / -dels", its one-line commit message and
 *      path; the laptop screen stays clear.
 *  B = a changed file with a different commit message (farthest from A). Pinch -> the same card moves
 *      above B and shows B's data. Pinch B again -> the card folds; once more -> it unfolds.
 *  C = (if any) a changed binary file (binary: true in the data, git numstat "-") -> "이진 파일".
 * The commit line must be shown in full up to 100 characters (the card shrinks the text to fit 3
 * lines); beyond that an ellipsized ("…") prefix covering >= 60 % of the line is accepted.
 */
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {findSceneObjectsByName, sleep, waitUntil} from "Leaf.lspkg/Utils/common/Utils"
import {CodeCityMain} from "../Scripts/CodeCityMain"
import {RepoFile} from "../Scripts/CodeCity/Data/RepoSnapshot"
import {
  cameraPos,
  changedByChurn,
  changedFiles,
  fileByPath,
  fileNameOf,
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
const ELLIPSIS = "…"

function firstLine(msg: string): string {
  for (const l of msg.split(/\r\n|\r|\n/)) {
    const t = l.trim()
    if (t.length > 0) return t
  }
  return ""
}

function expectCommitShown(path: string, lastCommit: string): void {
  // The card may wrap with explicit line breaks; compare with whitespace collapsed.
  const actual = textOf("InfoCardCommit").replace(/\s+/g, " ").trim()
  const line = firstLine(lastCommit).replace(/\s+/g, " ").trim()
  if (actual === line) {
    log(`${path}: commit shown in full "${actual}"`)
    return
  }
  // Up to ~100 characters the card shrinks the text (24 -> 21 -> 19, up to 3 lines) instead of cutting it.
  expect(line.length > 100, `InfoCardCommit for ${path} shows the full ${line.length}-char commit line (got "${actual}")`).toBe(true)
  const shownPart = actual.length > 0 && actual.substring(actual.length - 1) === ELLIPSIS ? actual.substring(0, actual.length - 1).replace(/\s+$/, "") : null
  const ok = shownPart !== null && shownPart.length > 0 && line.indexOf(shownPart) === 0 && shownPart.length >= 0.6 * line.length
  log(`${path}: commit ellipsized "${actual}" (${shownPart ? shownPart.length : 0}/${line.length} chars of "${line}")`)
  expect(ok, `InfoCardCommit for ${path} shows the one-line commit message (full or ellipsized prefix)`).toBe(true)
}

function expectCardFor(main: CodeCityMain, path: string): vec3 {
  const f = fileByPath(path)
  const card = req("InfoCard")
  expect(card.isEnabledInHierarchy, `InfoCard shown for ${path}`).toBe(true)
  expect(main.getState().selectedPath, "selectedPath").toBe(path)
  expect(textOf("InfoCardTitle"), "InfoCardTitle (file name)").toBe(fileNameOf(path))
  expect(textOf("InfoCardStats"), "InfoCardStats (+adds / -dels, or 이진 파일 for binary files)").toBe(
    f.binary === true ? "이진 파일" : "+" + f.additions + " / -" + f.deletions,
  )
  expect(textOf("InfoCardPath"), "InfoCardPath").toBe(path)
  expectCommitShown(path, f.lastCommit)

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

async function openCard(main: CodeCityMain, interactor: ReturnType<typeof makeInteractor>, path: string): Promise<void> {
  await pinch(interactor, "Building/" + path)
  await waitUntil(
    () => req("InfoCard").isEnabledInHierarchy && main.getState().selectedPath === path,
    2000,
    () => `card did not open for ${path} (selectedPath '${main.getState().selectedPath}')`,
  )
  await sleep(150)
}

@component
export class CodeCityC3CardScenario extends Scenario {
  async run(): Promise<void> {
    const interactor = makeInteractor()
    const main = await placeCity(interactor)
    expect(req("InfoCard").isEnabledInHierarchy, "InfoCard hidden before any pinch").toBe(false)

    const city = req("City")
    const posOf = (f: RepoFile): vec3 => toLocal(city, req("Building/" + f.path).getTransform().getWorldPosition())
    const a = changedByChurn()[0]
    const pa = posOf(a)
    const others = changedFiles().filter((f) => f.path !== a.path)
    expect(others.length > 0, "active snapshot has at least two changed files").toBe(true)
    const differentCommit = others.filter((f) => firstLine(f.lastCommit) !== firstLine(a.lastCommit))
    const pool = differentCommit.length > 0 ? differentCommit : others
    let b = pool[0]
    for (const f of pool) {
      if (posOf(f).distance(pa) > posOf(b).distance(pa)) b = f
    }
    const binary = changedFiles().find((f) => f.binary === true && f.path !== a.path && f.path !== b.path)
    log(`A ${a.path} (+${a.additions}/-${a.deletions}), B ${b.path} (+${b.additions}/-${b.deletions}, ${posOf(b).distance(pa).toFixed(1)} cm away), C ${binary ? binary.path : "(no binary changed file)"}`)

    // 1. First changed building.
    await openCard(main, interactor, a.path)
    const pos1 = expectCardFor(main, a.path)
    expect(main.getState().laptopScreenClear, "laptopScreenClear with the card shown").toBe(true)
    const occ1 = laptopScreenOcclusion(req("CityAnchor"))
    log(`screen occlusion with card on ${a.path}: ${occ1.blocked}/${occ1.total} ${occ1.blockers.join(", ")}`)
    expect(occ1.blocked, "camera->screen samples blocked with the card shown").toBe(0)
    const commitA = textOf("InfoCardCommit")

    // 2. Another changed building: the card moves there.
    await openCard(main, interactor, b.path)
    const pos2 = expectCardFor(main, b.path)
    log(`card moved ${pos1.distance(pos2).toFixed(2)} cm`)
    expect(pos1.distance(pos2) > 1, "card moved to the second building").toBe(true)
    expect(findSceneObjectsByName("InfoCard").length, "a single InfoCard exists").toBe(1)
    if (firstLine(a.lastCommit) !== firstLine(b.lastCommit)) {
      expect(textOf("InfoCardCommit") !== commitA, "commit line updated for the second building").toBe(true)
    }
    expect(main.getState().laptopScreenClear, "laptopScreenClear with the card moved").toBe(true)

    // 2b. Pinching the same building again folds the card (user design 2026-11-28); nothing is checked.
    await pinch(interactor, "Building/" + b.path)
    await waitUntil(() => !req("InfoCard").isEnabledInHierarchy, 2000, () => `card did not fold on a second pinch of ${b.path}`)
    await sleep(150)
    expect(main.getState().selectedPath, "selection cleared after folding").toBe("")
    expect(main.getState().remaining, "folding does not check anything").toBe(main.getState().totalChanged)
    // ...and a third pinch unfolds it again.
    await openCard(main, interactor, b.path)
    expectCardFor(main, b.path)

    // 3. A binary file: no line counts in the data -> the card says "이진 파일" instead of "+0 / -0".
    if (binary) {
      await openCard(main, interactor, binary.path)
      expectCardFor(main, binary.path)
      expect(textOf("InfoCardStats"), "binary file stats").toBe("이진 파일")
      expect(main.getState().laptopScreenClear, "laptopScreenClear with the card on the binary file").toBe(true)
    }
  }
}
