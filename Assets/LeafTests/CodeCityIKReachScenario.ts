/**
 * Extra (reachability, not a done criterion): the main loop driven by a full IK arm + head on a
 * Bitmoji avatar, the way a seated user would reach. Each IK trigger only succeeds if the arm (direct
 * poke) or the hand ray (far-field) actually converges on the target and the pinch registers, so it
 * doubles as a hittability check from the default eye for: the ghost, each of the 6 changed
 * buildings, the info card, a district plate and the "전체" button.
 *
 * Every target is tried; a target the IK hand cannot pinch is recorded, the step is completed with
 * the scripted interactor so the run can continue, and the scenario fails at the end with a
 * per-target table. Diagnostics run fail-fast so an unreachable target throws instead of silently
 * falling back.
 */
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {findInteractableByName, getInteractables} from "Leaf.lspkg/Interactors/InteractableUtils"
import {hasAncestorWithName, sleep, waitUntil} from "Leaf.lspkg/Utils/common/Utils"
import {createIKInteractor} from "Leaf.lspkg/Interactors/interactor/ik/visualizer/BitmojiAvatar"
import {IKBodyInteractor} from "Leaf.lspkg/Interactors/interactor/ik/IKBodyInteractor"
import {DiagnosticRecorder} from "Leaf.lspkg/Diagnostic/DiagnosticRecorder"
import {RISE_TIMEOUT_MS, ZOOM_SETTLE_MS, changedFiles, log, makeInteractor, pinch, req, waitForCityReady} from "./CodeCityLeafHelpers"

const IK_STEP_TIMEOUT_MS = 25000

/** IK pinch; returns a short trace of what the target (and other city interactables) received. */
async function ikPinch(ik: IKBodyInteractor, name: string): Promise<string> {
  const target = findInteractableByName(name, undefined, true)
  if (!target) throw new Error(`No enabled Interactable on "${name}"`)
  const route = ik.right.isIndirect(target) ? "far-field ray" : "direct poke"
  const events: string[] = []
  const unsubs = [
    target.onHoverEnter.add(() => events.push("hoverEnter")),
    target.onHoverExit.add(() => events.push("hoverExit")),
    target.onTriggerStart.add(() => events.push("triggerStart")),
    target.onTriggerEnd.add(() => events.push("triggerEnd")),
    target.onTriggerEndOutside.add(() => events.push("triggerEndOutside")),
    target.onTriggerCanceled.add(() => events.push("triggerCanceled")),
  ]
  const others: string[] = []
  const otherUnsubs: (() => void)[] = []
  for (const it of getInteractables()) {
    if (it === target || isNull(it)) continue
    const so = it.getSceneObject()
    if (!hasAncestorWithName(so, "CodeCity")) continue
    otherUnsubs.push(it.onHoverEnter.add(() => others.push("hoverEnter:" + so.name)))
    otherUnsubs.push(it.onTriggerStart.add(() => others.push("triggerStart:" + so.name)))
  }
  let error = ""
  try {
    const timer = sleep(IK_STEP_TIMEOUT_MS).then(() => {
      throw new Error(`did not finish within ${IK_STEP_TIMEOUT_MS} ms`)
    })
    await Promise.race([ik.trigger(target, "right"), timer])
  } catch (e) {
    error = String(e)
  } finally {
    for (const u of unsubs.concat(otherUnsubs)) {
      try {
        u()
      } catch (e) {
        // target destroyed by the Lens (district relayout)
      }
    }
  }
  const trace = `${route}; target: ${events.join(", ") || "(none)"}; others: ${others.join(", ") || "(none)"}${error ? "; error: " + error : ""}`
  log(`IK pinch "${name}": ${trace}`)
  return trace
}

@component
export class CodeCityIKReachScenario extends Scenario {
  async run(): Promise<void> {
    DiagnosticRecorder.getInstance().setPolicy("fail-fast")
    const ik = createIKInteractor()
    const scripted = makeInteractor()
    const main = await waitForCityReady()
    await sleep(800)
    const results: {name: string; ok: boolean; trace: string}[] = []

    // 1. Drop the plate.
    let trace = await ikPinch(ik, "PlateGhost")
    let ok = await waitUntil(() => main.getState().phase !== "placing", 2000).then(() => true, () => false)
    results.push({name: "PlateGhost", ok, trace})
    if (!ok) await pinch(scripted, "PlateGhost", true)
    await waitUntil(() => main.getState().phase === "placed", RISE_TIMEOUT_MS, () => "phase=" + main.getState().phase)
    await sleep(600)

    // 2. Every changed building.
    for (const f of changedFiles()) {
      const name = "Building/" + f.path
      trace = await ikPinch(ik, name)
      ok = await waitUntil(() => main.getState().selectedPath === f.path, 1500).then(() => true, () => false)
      results.push({name, ok, trace})
      await sleep(600)
    }

    // 3. The card (make sure one is open).
    if (!req("InfoCard").isEnabledInHierarchy) await pinch(scripted, "Building/src/App.tsx")
    await waitUntil(() => req("InfoCard").isEnabledInHierarchy, 2000, () => "InfoCard never appeared")
    await sleep(600)
    const before = main.getState().remaining
    trace = await ikPinch(ik, "InfoCard")
    ok = await waitUntil(() => main.getState().remaining === before - 1, 2000).then(() => true, () => false)
    results.push({name: "InfoCard", ok, trace})
    await sleep(600)

    // 4. A district plate.
    trace = await ikPinch(ik, "District/docs")
    ok = await waitUntil(() => main.getState().zoomedFolder === "docs", 2000).then(() => true, () => false)
    results.push({name: "District/docs", ok, trace})
    if (!ok) await pinch(scripted, "District/docs", true)
    await waitUntil(() => main.getState().zoomedFolder === "docs", 2000, () => "zoom into docs did not happen")
    await sleep(ZOOM_SETTLE_MS + 400)

    // 5. "전체".
    trace = await ikPinch(ik, "OverviewButton")
    ok = await waitUntil(() => main.getState().zoomedFolder === "", 2000).then(() => true, () => false)
    results.push({name: "OverviewButton", ok, trace})

    const failed = results.filter((r) => !r.ok)
    for (const r of results) log(`IK reach ${r.ok ? "OK  " : "FAIL"} ${r.name}`)
    expect(failed.length, `targets the IK hand could not pinch: ${failed.map((r) => r.name).join(", ")}`).toBe(0)
  }
}
