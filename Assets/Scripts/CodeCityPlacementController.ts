/**
 * CodeCityPlacementController.ts — puts the Code City plate on the desk beside the laptop.
 *
 * Attached to: CodeCity/DeskRoot/CityAnchor. Its parent, DeskRoot, holds the desk frame.
 * The CityAnchor-local origin is the plate center, sitting on the desk top.
 *
 * Owns:
 *   - PlateGhost: follows the user's gaze. The camera-forward ray is intersected with the desk plane,
 *     clamped to the legal zone on the chosen side of the laptop, and smoothed. If the ray misses the
 *     desk top (no downward hit, or the hit lies off the desk rectangle), the ghost uses the default
 *     slot. The zone's back limit is ZONE_BACK_LIMIT_Z (plate center never farther than z = -60).
 *   - Drop: a pinch on PlateGhost, or a call to drop(), moves placing -> placed and fires onPlaced.
 *   - PlateEdge: an InteractableManipulation (translate only) that drags CityAnchor. Its grab area is
 *     the plate RIM only (4 PlateEdgeGrip collider strips outside the plate footprint), so rays aimed
 *     at the district plates reach the districts. Each LateUpdate clamps the result back into the zone.
 *   - Geometry tests: whether the laptop screen is blocked (isLaptopScreenClear), and the
 *     card-anchor clamp that keeps the InfoCard off the screen.
 *
 * Expects @inputs: citySide, laptopGapCm, followSmoothing, ghostColor.
 * Lifecycle: onAwake only binds Update/LateUpdate. CodeCityMain calls begin() from its OnStartEvent,
 * and begin() builds everything.
 * Must not: build the city or any UI, or reference other ScriptComponents.
 * size reason: one cohesive placement owner (zone math, two runtime-built IK rigs, per-frame follow/clamp,
 *   and the screen-occlusion projection shared by two public tests). Splitting it would scatter the zone state.
 */
import { Interactable } from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable";
import { InteractableManipulation } from "InteractionKit.lspkg/Components/Interaction/InteractableManipulation/InteractableManipulation";
import { InteractorEvent } from "InteractionKit.lspkg/Core/Interactor/InteractorEvent";
import Event, { PublicApi } from "InteractionKit.lspkg/Utils/Event";
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider";
import {
  DeskInfo,
  LocalBox,
  LEVELS,
  PLATE_EDGE_OUTSET_CM,
  ZONE_MARGINS,
  ZONE_BACK_LIMIT_Z,
  NAMES,
  normalizeCitySide,
  hudBoxesLocal,
} from "./CodeCitySceneContracts";
import { makeGroup, makeBox, addBoxCollider } from "./CodeCityGeometry";

type PlacementPhase = "idle" | "placing" | "placed";

/** HUD roots already covered by hudBoxesLocal(); any other HUD surface root is measured from its visuals. */
const FIXED_HUD_ROOT_NAMES = ["RemainingCounter", "OverviewButton", "FolderLabel"];

interface ZoneLocal {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** The laptop screen in world space. Built from DeskRoot's world transform and desk.screenCornersLocal. */
interface ScreenFrame {
  cam: vec3;
  bl: vec3;
  n: vec3;
  ex: vec3;
  ey: vec3;
  w: number;
  h: number;
}

const EPS = 1e-4;
const EDGE_BAR_COLOR = new vec4(0.7, 0.92, 1, 0.55);
/** Grip strips reach this far past the visual edge bar (cm) — a hand-pinchable rim without covering districts. */
const GRIP_EXTRA_CM = 0.6;
/** Grip strip height from the desk top (cm). Kept below the district tops (LEVELS.groundY = 1.2), so an
 *  angled ray crossing the rim on its way to an edge district passes above the strip. */
const GRIP_HEIGHT_CM = 1.0;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

@component
export class CodeCityPlacementController extends BaseScriptComponent {
  @input
  @widget(new ComboBoxWidget([new ComboBoxItem("left", "left"), new ComboBoxItem("right", "right")]))
  @hint("Which side of the laptop the city sits on")
  citySide: string = "left";

  @input
  @widget(new SliderWidget(2, 10, 0.5))
  @hint("Min gap between plate and laptop (cm)")
  laptopGapCm: number = 4;

  @input
  @widget(new SliderWidget(0, 1, 0.05))
  @hint("Ghost follow smoothing (0 = instant)")
  followSmoothing: number = 0.25;

  @input
  @widget(new ColorWidget())
  @hint("Placement ghost colour")
  ghostColor: vec4 = new vec4(0.6, 0.9, 1, 0.35);

  private placedEvent = new Event<vec3>();
  /** CityAnchor world position after a drop. */
  readonly onPlaced: PublicApi<vec3> = this.placedEvent.publicApi();

  private phase: PlacementPhase = "idle";
  private desk: DeskInfo | null = null;
  private plateSideCm = 24;
  private volumeSideCm = 24;
  private maxHeightCm = 12;
  private cardBox: LocalBox | null = null;
  private zone: ZoneLocal = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  private ghost: SceneObject | null = null;
  private edge: SceneObject | null = null;
  private camProvider: WorldCameraFinderProvider | null = null;
  private hudRootsProvider: (() => SceneObject[]) | null = null;

  onAwake(): void {
    if (!isFinite(this.laptopGapCm)) this.laptopGapCm = 4;
    if (!isFinite(this.followSmoothing)) this.followSmoothing = 0.25;
    if (!this.ghostColor) this.ghostColor = new vec4(0.6, 0.9, 1, 0.35);
    this.createEvent("UpdateEvent").bind(() => this.onUpdate());
    this.createEvent("LateUpdateEvent").bind(() => this.onLateUpdate());
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  begin(desk: DeskInfo, plateSideCm: number): void {
    if (this.phase !== "idle" || !desk) return;
    this.desk = desk;
    this.plateSideCm = plateSideCm > 0 ? plateSideCm : 24;
    this.volumeSideCm = this.plateSideCm;
    this.zone = this.computeZone();

    const t = this.getSceneObject().getTransform();
    t.setLocalPosition(this.defaultSlot());
    t.setLocalRotation(quat.quatIdentity());
    t.setLocalScale(vec3.one());

    this.buildGhost();
    this.buildEdge();
    this.phase = "placing";
  }

  /**
   * Placing phase only: re-size the plate (zone, PlateGhost, PlateEdge, city volume) for a new data
   * set, e.g. a live data swap before the drop. Returns false (and changes nothing) in any other phase.
   */
  resizePlate(plateSideCm: number): boolean {
    if (this.phase !== "placing" || !this.desk || !(plateSideCm > 0)) return false;
    if (Math.abs(plateSideCm - this.plateSideCm) < EPS) return true;
    for (const old of [this.ghost, this.edge]) {
      if (!old || isNull(old)) continue;
      old.name = old.name + "~old";
      old.enabled = false;
      old.destroy();
    }
    this.ghost = null;
    this.edge = null;
    this.plateSideCm = plateSideCm;
    this.volumeSideCm = plateSideCm;
    this.zone = this.computeZone();
    this.buildGhost();
    this.buildEdge();
    return true;
  }

  /** True only on the placing -> placed transition. */
  drop(): boolean {
    if (this.phase !== "placing") return false;
    this.phase = "placed";
    if (this.ghost) this.ghost.enabled = false;
    if (this.edge) this.edge.enabled = true;
    this.clampAnchor();
    this.placedEvent.invoke(this.getSceneObject().getTransform().getWorldPosition());
    return true;
  }

  isPlacing(): boolean {
    return this.phase === "placing";
  }

  isPlaced(): boolean {
    return this.phase === "placed";
  }

  getCitySide(): string {
    return normalizeCitySide(this.citySide);
  }

  getPlateSideCm(): number {
    return this.plateSideCm;
  }

  /** DeskRoot-local legal plate-center zone. */
  getZoneLocal(): { minX: number; maxX: number; minZ: number; maxZ: number } {
    const z = this.zone;
    return { minX: z.minX, maxX: z.maxX, minZ: z.minZ, maxZ: z.maxZ };
  }

  /** TEST SURFACE: the world-space plate center on the desk top, clamped to the zone. */
  computeGhostCenter(rayOriginWorld: vec3, rayDirWorld: vec3): vec3 {
    const so = this.getSceneObject();
    const parent = so.getParent();
    if (!this.desk || !parent) return so.getTransform().getWorldPosition();
    const pt = parent.getTransform();
    const topY = this.desk.topY;
    const inv = pt.getInvertedWorldTransform();
    const lo = inv.multiplyPoint(rayOriginWorld);
    const ld = inv.multiplyDirection(rayDirWorld).normalize();
    const slot = this.defaultSlot();
    let x = slot.x;
    let z = slot.z;
    const d = this.desk;
    if (ld.y < -EPS) {
      const t = (topY - lo.y) / ld.y;
      const hx = lo.x + ld.x * t;
      const hz = lo.z + ld.z * t;
      // Only a hit ON the desk top follows the gaze; a near-horizontal gaze (far plane hit) or a
      // look past the desk edges counts as a miss and keeps the default slot.
      if (t > 0 && hx >= d.leftX && hx <= d.rightX && hz >= d.backZ && hz <= d.frontZ) {
        x = hx;
        z = hz;
      }
    }
    x = clamp(x, this.zone.minX, this.zone.maxX);
    z = clamp(z, this.zone.minZ, this.zone.maxZ);
    return pt.getWorldTransform().multiplyPoint(new vec3(x, topY, z));
  }

  /** Size of the city occlusion volume. The plate zone and the PlateGhost/PlateEdge geometry stay as begin() set them. */
  setCityVolume(plateSideCm: number, maxHeightCm: number): void {
    if (plateSideCm > 0) this.volumeSideCm = plateSideCm;
    if (maxHeightCm >= 0) this.maxHeightCm = maxHeightCm;
  }

  /** CityAnchor-local AABB of the visible InfoCard, or null. */
  setCardBox(box: LocalBox | null): void {
    this.cardBox = box;
  }

  clampCardAnchor(anchorLocal: vec3, cardWidthCm: number, cardHeightCm: number): vec3 {
    const left = this.getCitySide() === "left";
    const half = this.plateSideCm / 2;
    const hw = cardWidthCm / 2;
    let x = anchorLocal.x;
    x = left ? Math.min(x, half - hw) : Math.max(x, -half + hw);
    const frame = this.screenFrame();
    if (frame) {
      const anchorWorld = this.getSceneObject().getTransform().getWorldTransform();
      for (let i = 0; i < 12; i++) {
        const box: LocalBox = {
          min: new vec3(x - hw, anchorLocal.y, anchorLocal.z - 0.3),
          max: new vec3(x + hw, anchorLocal.y + cardHeightCm, anchorLocal.z + 0.3),
        };
        if (!this.boxOccludes(box, frame, anchorWorld)) break;
        x += left ? -1 : 1;
      }
    }
    return new vec3(x, anchorLocal.y, anchorLocal.z);
  }

  /**
   * Supplies the HUD surface roots (CodeCityPlateHudUI.getSurfaceRoots()). Roots other than the three
   * fixed ones (e.g. the folder-tab row) join isLaptopScreenClear() via their enabled visuals' AABB.
   */
  setHudSurfaceProvider(provider: (() => SceneObject[]) | null): void {
    this.hudRootsProvider = provider;
  }

  /** TEST SURFACE: false if the city volume, the card or the HUD hides any part of the laptop screen. */
  isLaptopScreenClear(): boolean {
    if (!this.desk) return true;
    const frame = this.screenFrame();
    if (!frame) return true;
    const anchorWorld = this.getSceneObject().getTransform().getWorldTransform();
    const placed = this.phase === "placed";
    const r = this.volumeSideCm / 2 + PLATE_EDGE_OUTSET_CM;
    const top = placed ? LEVELS.groundY + this.maxHeightCm : LEVELS.plateTopY;
    const boxes: LocalBox[] = [{ min: new vec3(-r, 0, -r), max: new vec3(r, top, r) }];
    if (this.cardBox) boxes.push(this.cardBox);
    if (placed) {
      const hud = hudBoxesLocal(this.plateSideCm, this.getCitySide() === "left" ? -1 : 1);
      for (let i = 0; i < hud.length; i++) boxes.push(hud[i]);
      const extra = this.measuredHudBoxes();
      for (let i = 0; i < extra.length; i++) boxes.push(extra[i]);
    }
    for (let i = 0; i < boxes.length; i++) {
      if (this.boxOccludes(boxes[i], frame, anchorWorld)) return false;
    }
    return true;
  }

  // -------------------------------------------------------------------------
  // Per-frame
  // -------------------------------------------------------------------------

  private onUpdate(): void {
    if (this.phase !== "placing" || !this.desk) return;
    const parent = this.getSceneObject().getParent();
    const cam = this.getCamera();
    if (!parent || !cam) return;
    const origin = cam.getWorldPosition();
    const dir = cam.getTransform().getWorldRotation().multiplyVec3(new vec3(0, 0, -1));
    const worldTarget = this.computeGhostCenter(origin, dir);
    const target = parent.getTransform().getInvertedWorldTransform().multiplyPoint(worldTarget);

    const s = clamp(this.followSmoothing, 0, 0.98);
    const alpha = s <= 0 ? 1 : 1 - Math.pow(s, getDeltaTime() * 10);
    const t = this.getSceneObject().getTransform();
    const cur = t.getLocalPosition();
    t.setLocalPosition(
      new vec3(cur.x + (target.x - cur.x) * alpha, this.desk.topY, cur.z + (target.z - cur.z) * alpha)
    );
  }

  private onLateUpdate(): void {
    if (this.phase !== "placed") return;
    this.clampAnchor();
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  private getCamera(): WorldCameraFinderProvider | null {
    if (!this.camProvider) this.camProvider = WorldCameraFinderProvider.getInstance();
    return this.camProvider;
  }

  private computeZone(): ZoneLocal {
    const d = this.desk as DeskInfo;
    const half = this.plateSideCm / 2;
    const left = this.getCitySide() === "left";
    let minX: number;
    let maxX: number;
    if (left) {
      maxX = d.laptopMinX - this.laptopGapCm - half;
      minX = d.leftX + ZONE_MARGINS.deskEdgeCm + half + ZONE_MARGINS.outerSideCm;
      if (minX > maxX) minX = maxX;
    } else {
      minX = d.laptopMaxX + this.laptopGapCm + half;
      maxX = d.rightX - ZONE_MARGINS.deskEdgeCm - half - ZONE_MARGINS.outerSideCm;
      if (minX > maxX) maxX = minX;
    }
    const maxZ = d.frontZ - ZONE_MARGINS.frontCm - half;
    let minZ = Math.max(d.backZ + ZONE_MARGINS.backCm + half, ZONE_BACK_LIMIT_Z);
    if (minZ > maxZ) minZ = maxZ;
    return { minX, maxX, minZ, maxZ };
  }

  /** The zone corner closest to both the laptop and the user, in DeskRoot-local coordinates. */
  private defaultSlot(): vec3 {
    const topY = this.desk ? this.desk.topY : 0;
    const x = this.getCitySide() === "left" ? this.zone.maxX : this.zone.minX;
    return new vec3(x, topY, this.zone.maxZ);
  }

  /** Clamps CityAnchor into the zone on the desk top, with identity rotation and unit scale. Writes only when a value changed. */
  private clampAnchor(): void {
    if (!this.desk) return;
    const t = this.getSceneObject().getTransform();
    const p = t.getLocalPosition();
    const x = clamp(p.x, this.zone.minX, this.zone.maxX);
    const z = clamp(p.z, this.zone.minZ, this.zone.maxZ);
    const y = this.desk.topY;
    if (Math.abs(p.x - x) > EPS || Math.abs(p.y - y) > EPS || Math.abs(p.z - z) > EPS) {
      t.setLocalPosition(new vec3(x, y, z));
    }
    const r = t.getLocalRotation();
    if (Math.abs(r.x) > EPS || Math.abs(r.y) > EPS || Math.abs(r.z) > EPS || Math.abs(Math.abs(r.w) - 1) > EPS) {
      t.setLocalRotation(quat.quatIdentity());
    }
    const sc = t.getLocalScale();
    if (Math.abs(sc.x - 1) > EPS || Math.abs(sc.y - 1) > EPS || Math.abs(sc.z - 1) > EPS) {
      t.setLocalScale(vec3.one());
    }
  }

  private buildGhost(): void {
    const anchor = this.getSceneObject();
    const s = this.plateSideCm;
    const th = LEVELS.plateThicknessCm;
    const ghost = makeGroup(anchor, NAMES.plateGhost, new vec3(0, LEVELS.plateCenterY, 0));
    addBoxCollider(ghost, new vec3(s, th, s));
    const interactable = ghost.createComponent(Interactable.getTypeName()) as Interactable;
    interactable.onTriggerEnd.add((_e: InteractorEvent) => {
      this.drop();
    });

    const c = this.ghostColor;
    makeBox(ghost, NAMES.plateGhostFill, vec3.zero(), new vec3(s, th, s), c, true);
    const oc = new vec4(c.x, c.y, c.z, Math.min(1, c.w + 0.4));
    const e = s / 2 - 0.3;
    makeBox(ghost, NAMES.plateGhostOutline, new vec3(0, 0, e), new vec3(s, 0.9, 0.6), oc, true);
    makeBox(ghost, NAMES.plateGhostOutline, new vec3(0, 0, -e), new vec3(s, 0.9, 0.6), oc, true);
    makeBox(ghost, NAMES.plateGhostOutline, new vec3(e, 0, 0), new vec3(0.6, 0.9, s), oc, true);
    makeBox(ghost, NAMES.plateGhostOutline, new vec3(-e, 0, 0), new vec3(0.6, 0.9, s), oc, true);
    this.ghost = ghost;
  }

  private buildEdge(): void {
    const anchor = this.getSceneObject();
    const s = this.plateSideCm;
    const half = s / 2;
    const o = PLATE_EDGE_OUTSET_CM;
    const big = s + 2 * o;
    const edge = makeGroup(anchor, NAMES.plateEdge, new vec3(0, LEVELS.plateCenterY, 0));

    // Rim-only grab area: four collider strips strictly OUTSIDE the plate footprint (|x|,|z| >= S/2),
    // spanning desk top .. GRIP_HEIGHT_CM. No collider sits under the districts, so a pinch aimed at a
    // district plate targets the district. Grips are created before the Interactable so IK's
    // hierarchy walk registers them as PlateEdge's colliders.
    const gw = o + GRIP_EXTRA_CM;
    const gc = half + gw / 2;
    const gy = GRIP_HEIGHT_CM / 2 - LEVELS.plateCenterY;
    const longLen = s + 2 * gw;
    this.addGrip(edge, new vec3(0, gy, gc), new vec3(longLen, GRIP_HEIGHT_CM, gw));
    this.addGrip(edge, new vec3(0, gy, -gc), new vec3(longLen, GRIP_HEIGHT_CM, gw));
    this.addGrip(edge, new vec3(gc, gy, 0), new vec3(gw, GRIP_HEIGHT_CM, s));
    this.addGrip(edge, new vec3(-gc, gy, 0), new vec3(gw, GRIP_HEIGHT_CM, s));

    const interactable = edge.createComponent(Interactable.getTypeName()) as Interactable;
    const m = edge.createComponent(InteractableManipulation.getTypeName()) as InteractableManipulation;
    m.setManipulateRoot(anchor.getTransform());
    m.setCanTranslate(true);
    m.setCanRotate(false);
    m.setCanScale(false);
    m.enableYTranslation = false;
    m.enableStretchZ = false;
    m.setNewInteractable(interactable);

    // Visual bars sit on the rim too (S/2 .. S/2 + outset), inside the grip strips.
    const off = half + o / 2;
    makeBox(edge, NAMES.plateEdgeBar, new vec3(0, 0.1, off), new vec3(big, 1.0, o), EDGE_BAR_COLOR, true);
    makeBox(edge, NAMES.plateEdgeBar, new vec3(0, 0.1, -off), new vec3(big, 1.0, o), EDGE_BAR_COLOR, true);
    makeBox(edge, NAMES.plateEdgeBar, new vec3(off, 0.1, 0), new vec3(o, 1.0, big), EDGE_BAR_COLOR, true);
    makeBox(edge, NAMES.plateEdgeBar, new vec3(-off, 0.1, 0), new vec3(o, 1.0, big), EDGE_BAR_COLOR, true);
    edge.enabled = false;
    this.edge = edge;
  }

  /** One collider-only rim strip (unit-scale group, box collider in its local cm). */
  private addGrip(edge: SceneObject, center: vec3, size: vec3): void {
    const grip = makeGroup(edge, NAMES.plateEdgeGrip, center);
    addBoxCollider(grip, size);
  }

  /** World-space laptop screen frame plus the camera position, or null when there is no desk, parent or camera. */
  private screenFrame(): ScreenFrame | null {
    if (!this.desk) return null;
    const parent = this.getSceneObject().getParent();
    const corners = this.desk.screenCornersLocal;
    const cam = this.getCamera();
    if (!parent || !cam || !corners || corners.length < 4) return null;
    const m = parent.getTransform().getWorldTransform();
    const bl = m.multiplyPoint(corners[0]);
    const br = m.multiplyPoint(corners[1]);
    const tl = m.multiplyPoint(corners[3]);
    const ax = br.sub(bl);
    const ay = tl.sub(bl);
    const w = ax.length;
    const h = ay.length;
    if (w < 1e-6 || h < 1e-6) return null;
    return {
      cam: cam.getWorldPosition(),
      bl,
      n: ax.cross(ay).normalize(),
      ex: ax.uniformScale(1 / w),
      ey: ay.uniformScale(1 / h),
      w,
      h,
    };
  }

  /**
   * True if a CityAnchor-local box hides part of the screen. Each box corner that lies between
   * the camera and the screen plane is projected onto that plane. The box occludes when the 2D
   * bounding rect of those projections overlaps the screen's [0,1] x [0,1].
   */
  /** CityAnchor-local AABB of each enabled extra HUD root (union of its enabled mesh visuals). */
  private measuredHudBoxes(): LocalBox[] {
    const out: LocalBox[] = [];
    if (!this.hudRootsProvider) return out;
    let roots: SceneObject[] = [];
    try {
      roots = this.hudRootsProvider() || [];
    } catch (e) {
      return out;
    }
    const inv = this.getSceneObject().getTransform().getInvertedWorldTransform();
    for (let i = 0; i < roots.length; i++) {
      const root = roots[i];
      if (!root || isNull(root) || !root.isEnabledInHierarchy) continue;
      if (FIXED_HUD_ROOT_NAMES.indexOf(root.name) >= 0) continue;
      const acc = { min: new vec3(Infinity, Infinity, Infinity), max: new vec3(-Infinity, -Infinity, -Infinity), any: false };
      this.accumulateVisualBounds(root, inv, acc);
      if (acc.any) out.push({ min: acc.min, max: acc.max });
    }
    return out;
  }

  private accumulateVisualBounds(
    obj: SceneObject,
    inv: mat4,
    acc: { min: vec3; max: vec3; any: boolean }
  ): void {
    if (!obj.enabled) return;
    const visuals = obj.getComponents("Component.BaseMeshVisual");
    for (let v = 0; v < visuals.length; v++) {
      const vis = visuals[v];
      if (!vis || !vis.enabled) continue;
      const a = vis.worldAabbMin();
      const b = vis.worldAabbMax();
      if (!isFinite(a.x) || !isFinite(b.x) || b.x < a.x) continue;
      for (let c = 0; c < 8; c++) {
        const p = inv.multiplyPoint(new vec3(c & 1 ? b.x : a.x, c & 2 ? b.y : a.y, c & 4 ? b.z : a.z));
        acc.min = new vec3(Math.min(acc.min.x, p.x), Math.min(acc.min.y, p.y), Math.min(acc.min.z, p.z));
        acc.max = new vec3(Math.max(acc.max.x, p.x), Math.max(acc.max.y, p.y), Math.max(acc.max.z, p.z));
      }
      acc.any = true;
    }
    for (let i = 0; i < obj.getChildrenCount(); i++) {
      this.accumulateVisualBounds(obj.getChild(i), inv, acc);
    }
  }

  private boxOccludes(box: LocalBox, f: ScreenFrame, anchorWorld: mat4): boolean {
    const planeNum = f.n.dot(f.bl.sub(f.cam));
    let minU = Number.POSITIVE_INFINITY;
    let maxU = Number.NEGATIVE_INFINITY;
    let minW = Number.POSITIVE_INFINITY;
    let maxW = Number.NEGATIVE_INFINITY;
    let any = false;
    for (let i = 0; i < 8; i++) {
      const lp = new vec3(
        i & 1 ? box.max.x : box.min.x,
        i & 2 ? box.max.y : box.min.y,
        i & 4 ? box.max.z : box.min.z
      );
      const v = anchorWorld.multiplyPoint(lp).sub(f.cam);
      const denom = f.n.dot(v);
      if (Math.abs(denom) < 1e-6) continue;
      const t = planeNum / denom;
      if (t <= 1) continue;
      const rel = f.cam.add(v.uniformScale(t)).sub(f.bl);
      const u = rel.dot(f.ex) / f.w;
      const w = rel.dot(f.ey) / f.h;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (w < minW) minW = w;
      if (w > maxW) maxW = w;
      any = true;
    }
    if (!any) return false;
    return maxU > 0 && minU < 1 && maxW > 0 && minW < 1;
  }
}
