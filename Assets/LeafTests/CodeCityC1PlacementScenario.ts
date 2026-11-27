/**
 * Done criterion 1 — 렌즈를 켜면 반투명 받침판이 시선을 따라 가상 책상 위를 움직이고, 노트북 왼쪽에서
 * 집으면 그 자리에 내려앉으면서 도시가 올라온다. 이때 노트북 화면은 가려지지 않는다.
 *
 * Checks: translucent PlateGhost visible at start (city hidden); ghost sits on the desk top at the
 * gaze-derived target; computeGhostCenter follows rays aimed at the free desk area and never yields a
 * plate footprint overlapping the laptop for any ray over the whole desk; pinching PlateGhost drops
 * the plate exactly there (placing -> rising -> placed), the ghost hides, CityPlate appears, buildings
 * grow from ~0 to full height; the plate lies left of the laptop; the laptop screen is clear
 * (Lens surface + an independent camera->screen occlusion cast).
 *
 * Data-agnostic: the plate side comes from getState() (it grows with the active snapshot) and the
 * building watched during the rise is the active snapshot's most-changed file.
 */
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {nextFrame, sleep, waitUntil} from "Leaf.lspkg/Utils/common/Utils"
import {PLATE_EDGE_OUTSET_CM} from "../Scripts/CodeCitySceneContracts"
import {
  RISE_TIMEOUT_MS,
  boxExtents,
  cameraForward,
  cameraPos,
  changedByChurn,
  findByPrefix,
  getPlacement,
  laptopScreenOcclusion,
  log,
  makeInteractor,
  pinch,
  req,
  toLocal,
  waitForCityReady,
} from "./CodeCityLeafHelpers"

@component
export class CodeCityC1PlacementScenario extends Scenario {
  async run(): Promise<void> {
    const main = await waitForCityReady()
    const placement = getPlacement()
    const interactor = makeInteractor()
    const deskRoot = req("DeskRoot")
    const anchor = req("CityAnchor")

    // --- 1. Start state: translucent ghost visible, city hidden ---
    const st0 = main.getState()
    expect(st0.phase, "phase at start").toBe("placing")
    expect(st0.citySide, "city side").toBe("left")
    expect(req("PlateGhost").isEnabledInHierarchy, "PlateGhost visible at start").toBe(true)
    expect(req("CityPlate").isEnabledInHierarchy, "CityPlate hidden before the drop").toBe(false)
    const fill = req("PlateGhostFill").getComponent("Component.RenderMeshVisual") as RenderMeshVisual
    const ghostAlpha = fill.mainMaterial.mainPass.baseColor.w
    log(`ghost fill alpha ${ghostAlpha.toFixed(2)}`)
    expect(ghostAlpha < 1, "PlateGhost fill is translucent (alpha < 1)").toBe(true)
    expect(st0.laptopScreenClear, "laptopScreenClear while placing").toBe(true)

    // --- 2. Desk / laptop geometry in DeskRoot-local cm ---
    const desk = boxExtents(req("Desk"), deskRoot)
    const topY = desk.max.y
    const laptopLeftX = Math.min(
      boxExtents(req("LaptopBase"), deskRoot).min.x,
      boxExtents(req("LaptopLidPanel"), deskRoot).min.x,
      boxExtents(req("LaptopScreen"), deskRoot).min.x,
    )
    const side = st0.plateSideCm
    const halfFoot = side / 2 + PLATE_EDGE_OUTSET_CM
    log(`desk top y ${topY.toFixed(2)}, laptop left x ${laptopLeftX.toFixed(2)}, plate ${side} cm`)

    // --- 3. Ghost follows the gaze: it converges to computeGhostCenter(camera ray) on the desk top ---
    await waitUntil(
      () => placement.computeGhostCenter(cameraPos(), cameraForward()).distance(anchor.getTransform().getWorldPosition()) < 0.3,
      4000,
      () => "ghost never reached computeGhostCenter(camera forward ray)",
    )
    const ghostLocal = toLocal(deskRoot, anchor.getTransform().getWorldPosition())
    expect(Math.abs(ghostLocal.y - topY) < 0.05, `ghost sits on the desk top (y ${ghostLocal.y.toFixed(2)} vs ${topY.toFixed(2)})`).toBe(true)
    const camFwdLocal = deskRoot.getTransform().getInvertedWorldTransform().multiplyDirection(cameraForward())
    log(`camera forward (DeskRoot-local) ${camFwdLocal.toString()}; ghost at ${ghostLocal.toString()}`)

    // Rays aimed at free desk points inside the legal zone: the ghost target is the aimed point.
    const zone = placement.getZoneLocal()
    const cam = cameraPos()
    const aimAt = (x: number, z: number): vec3 => {
      const pw = deskRoot.getTransform().getWorldTransform().multiplyPoint(new vec3(x, topY, z))
      return toLocal(deskRoot, placement.computeGhostCenter(cam, pw.sub(cam).normalize()))
    }
    const p1 = new vec3((zone.minX + zone.maxX) / 2, topY, (zone.minZ + zone.maxZ) / 2)
    const p2 = new vec3(zone.minX + 0.2 * (zone.maxX - zone.minX), topY, zone.minZ + 0.8 * (zone.maxZ - zone.minZ))
    const c1 = aimAt(p1.x, p1.z)
    const c2 = aimAt(p2.x, p2.z)
    log(`zone x[${zone.minX.toFixed(1)}, ${zone.maxX.toFixed(1)}] z[${zone.minZ.toFixed(1)}, ${zone.maxZ.toFixed(1)}]; c1 ${c1.toString()} c2 ${c2.toString()}`)
    expect(c1.distance(p1) < 0.05, "gaze at zone center -> ghost target is that point").toBe(true)
    expect(c2.distance(p2) < 0.05, "gaze at another free desk point -> ghost target is that point").toBe(true)
    expect(c1.distance(c2) > 1, "different gaze points give different ghost targets").toBe(true)

    // Gaze at the laptop itself -> clamped beside it, on the left.
    const laptopBase = boxExtents(req("LaptopBase"), deskRoot)
    const cl = aimAt(0, (laptopBase.min.z + laptopBase.max.z) / 2)
    expect(cl.x + halfFoot <= laptopLeftX + 1e-3, `gaze at laptop -> ghost clamped left of it (right edge ${(cl.x + halfFoot).toFixed(2)})`).toBe(true)

    // Sweep the whole desk: no gaze ray ever yields a plate footprint over the laptop.
    let worstRight = -Infinity
    let offDesk = 0
    let rays = 0
    for (let x = desk.min.x + 1; x <= desk.max.x - 1; x += 6) {
      for (let z = desk.max.z - 1; z >= desk.min.z + 1; z -= 6) {
        const c = aimAt(x, z)
        rays++
        worstRight = Math.max(worstRight, c.x + halfFoot)
        if (Math.abs(c.y - topY) > 0.01 || c.x - side / 2 < desk.min.x - 0.01 || c.z + side / 2 > desk.max.z + 0.01 || c.z - side / 2 < desk.min.z - 0.01) {
          offDesk++
        }
      }
    }
    for (const dir of [new vec3(0, 1, 0), new vec3(0, -1, 0), cameraForward(), new vec3(1, 0, 0)]) {
      const c = toLocal(deskRoot, placement.computeGhostCenter(cam, dir))
      rays++
      worstRight = Math.max(worstRight, c.x + halfFoot)
    }
    log(`${rays} gaze rays: worst plate right edge ${worstRight.toFixed(2)} vs laptop left ${laptopLeftX.toFixed(2)}; off-desk ${offDesk}`)
    expect(worstRight <= laptopLeftX + 1e-3, "no gaze ray puts the plate footprint over the laptop").toBe(true)
    expect(offDesk, "ghost target always on the desk top").toBe(0)

    // --- 4. Drop: pinch PlateGhost where it is ---
    const preDrop = toLocal(deskRoot, anchor.getTransform().getWorldPosition())
    // Watch the most-changed building of the active snapshot rise (any building would do).
    const watched = changedByChurn()[0].path
    const watchedRoot = req("Building/" + watched)
    const phases: string[] = []
    let minRiseScale = Infinity
    let sampling = true
    const sampler = (async () => {
      while (sampling) {
        const p = main.getState().phase
        if (phases.length === 0 || phases[phases.length - 1] !== p) phases.push(p)
        if (p === "rising") minRiseScale = Math.min(minRiseScale, watchedRoot.getTransform().getLocalScale().y)
        await nextFrame()
      }
    })()
    try {
      await pinch(interactor, "PlateGhost", true)
      await waitUntil(() => main.getState().phase === "placed", RISE_TIMEOUT_MS, () => "phase=" + main.getState().phase)
    } finally {
      sampling = false
    }
    await sampler
    const finalPhase = main.getState().phase
    if (phases[phases.length - 1] !== finalPhase) phases.push(finalPhase)
    log(`phases seen: ${phases.join(" -> ")}; min scale of Building/${watched} while rising ${minRiseScale}`)
    expect(phases.indexOf("rising") > 0, "phase left 'placing' into 'rising'").toBe(true)
    expect(phases[phases.length - 1], "phase ends 'placed'").toBe("placed")
    expect(minRiseScale < 0.5, "buildings rise from (near) zero height").toBe(true)
    expect(Math.abs(watchedRoot.getTransform().getLocalScale().y - 1) < 1e-3, "buildings at full height after the rise").toBe(true)

    expect(req("PlateGhost").isEnabledInHierarchy, "PlateGhost hidden after the drop").toBe(false)
    expect(req("CityPlate").isEnabledInHierarchy, "CityPlate shown after the drop").toBe(true)

    // Landed where the ghost was, on the desk top, left of the laptop.
    const plate = boxExtents(req("CityPlate"), deskRoot)
    const plateCx = (plate.min.x + plate.max.x) / 2
    const plateCz = (plate.min.z + plate.max.z) / 2
    log(`plate x[${plate.min.x.toFixed(2)}, ${plate.max.x.toFixed(2)}] z[${plate.min.z.toFixed(2)}, ${plate.max.z.toFixed(2)}] bottom ${plate.min.y.toFixed(2)}`)
    expect(Math.hypot(plateCx - preDrop.x, plateCz - preDrop.z) < 0.5, "plate landed where the ghost was").toBe(true)
    expect(Math.abs(plate.min.y - topY) < 0.05, "plate rests on the desk top").toBe(true)
    let rimRight = plate.max.x
    for (const bar of findByPrefix("PlateEdgeBar")) {
      if (bar.isEnabledInHierarchy) rimRight = Math.max(rimRight, boxExtents(bar, deskRoot).max.x)
    }
    expect(rimRight < laptopLeftX, `plate + rim right edge ${rimRight.toFixed(2)} is left of the laptop (${laptopLeftX.toFixed(2)})`).toBe(true)

    // --- 5. Laptop screen not covered ---
    await sleep(200)
    expect(main.getState().laptopScreenClear, "getState().laptopScreenClear after placing").toBe(true)
    expect(placement.isLaptopScreenClear(), "isLaptopScreenClear() after placing").toBe(true)
    const occ = laptopScreenOcclusion(anchor)
    log(`independent screen occlusion: ${occ.blocked}/${occ.total} samples blocked ${occ.blockers.join(", ")}`)
    expect(occ.blocked, "camera->laptop-screen samples blocked by city/UI meshes").toBe(0)

    // Negative control: from an eye 30 cm behind the lid, the lid panel must block every sample.
    const behindLid = req("LaptopLid").getTransform().getWorldTransform().multiplyPoint(new vec3(0, 0, -30))
    const control = laptopScreenOcclusion(req("Laptop"), 10, behindLid)
    log(`occlusion probe control (eye behind lid): ${control.blocked}/${control.total} ${control.blockers.join(", ")}`)
    expect(control.blocked, "occlusion probe detects the lid from behind").toBe(control.total)
  }
}
