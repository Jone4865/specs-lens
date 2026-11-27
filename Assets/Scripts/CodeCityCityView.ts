/**
 * CodeCityCityView.ts — the 3D city of 코드 도시 (Code City).
 *
 * Owns: CityPlate / Districts / Buildings under City (CodeCity/DeskRoot/CityAnchor/City, identity
 *   under CityAnchor, origin = plate center on the desk top) built from a LayoutResult; the staggered
 *   rise tween; the zoom relayout tween; hover highlight; checked / selected visuals; district pinch
 *   rejection through unchanged buildings. Emits onBuildingPinched(path) and onDistrictPinched(folder).
 * Expects: the @inputs below (colours, rise duration, rejection toggle). build() is
 *   called once by CodeCityMain from its OnStartEvent; rebuild() replaces the whole city (placing
 *   phase only: a live data swap before the plate is placed).
 * Must not: touch UI, audio, or state outside itself; destroy SceneObjects inside an Interactable
 *   callback (old districts are destroyed on a later UpdateEvent).
 * size reason: one cohesive view (build + two tweens + interaction + query surface); splitting would
 *   spread the shared building/district state across files.
 */
import { Interactable } from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable";
import { InteractorEvent } from "InteractionKit.lspkg/Core/Interactor/InteractorEvent";
import Event, { PublicApi } from "InteractionKit.lspkg/Utils/Event";
import {
  LayoutResult,
  BuildingSlot,
  DistrictSlot,
  BuildingVisualInfo,
  LEVELS,
  NAMES,
  districtHandleName,
  CARD_ROOF_CLEARANCE_CM,
  CARD_NEIGHBOR_RADIUS_CM,
} from "./CodeCitySceneContracts";
import { makeGroup, makeBox, setBoxColor, addBoxCollider } from "./CodeCityGeometry";
import {
  BuildingPalette,
  BuildingParts,
  MARKER_PALE_AMBER,
  createBuilding,
  applyBuildingSlot,
  markerBrightnessFor,
  markerHighFrom,
  paintBuilding,
} from "./CodeCityBuildingFactory";

const FOLDER_DISTRICT_COLOR = new vec4(0.7, 0.9, 1, 0.28);
const LOOSE_DISTRICT_COLOR = new vec4(0.7, 0.88, 1, 0.16);
const DISTRICT_HOVER_ALPHA_BOOST = 0.2;
/** Front grab strip of a zoomable district: a touch brighter / more opaque than its floor (additive-safe). */
const DISTRICT_HANDLE_COLOR = new vec4(0.85, 0.97, 1, 0.46);
/** Strip slab thickness; it sits on the district top (bottom at LEVELS.groundY). */
const DISTRICT_HANDLE_THICKNESS_CM = 0.06;
const RELAYOUT_DURATION_SEC = 0.5;
const RISE_SPREAD_FRACTION = 0.45;
const RISE_EACH_FRACTION = 0.55;
const MIN_RISE_SCALE = 0.001;

interface DistrictEntry {
  slot: DistrictSlot;
  box: SceneObject;
  interactable: Interactable | null;
  /** DistrictHandle/<folder> child (zoomable districts only); its pinch bubbles to `interactable`. */
  handle: SceneObject | null;
  handleInteractable: Interactable | null;
  baseColor: vec4;
  hovered: boolean;
  dead: boolean;
}

interface RiseEntry {
  parts: BuildingParts;
  delay: number;
}

interface TweenEntry {
  parts: BuildingParts;
  from: BuildingSlot;
  to: BuildingSlot;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeOutCubic(t: number): number {
  const u = 1 - t;
  return 1 - u * u * u;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

@component
export class CodeCityCityView extends BaseScriptComponent {
  @input @widget(new ColorWidget()) @hint("Changed (modified) building colour") changedColor: vec4 = new vec4(0.95, 0.97, 1, 1);
  @input @widget(new ColorWidget()) @hint("Unchanged building colour (dim, translucent)") unchangedColor: vec4 = new vec4(0.55, 0.75, 0.85, 0.35);
  @input @widget(new ColorWidget()) @hint("Most-changed construction marker colour (least-changed starts pale amber; never darker than that)") markerColor: vec3 = new vec3(1, 0.55, 0.1);
  @input @widget(new ColorWidget()) @hint("City plate colour (translucent)") plateColor: vec4 = new vec4(0.75, 0.9, 1, 0.18);
  @input @widget(new SliderWidget(0.3, 3, 0.1)) @hint("City rise duration (s)") riseDurationSec: number = 1.2;
  @input @hint("Ignore district pinches whose ray passes through an unchanged building") rejectPinchThroughUnchanged: boolean = true;

  private buildingPinchedEvent = new Event<string>();
  readonly onBuildingPinched: PublicApi<string> = this.buildingPinchedEvent.publicApi();
  private districtPinchedEvent = new Event<string>();
  readonly onDistrictPinched: PublicApi<string> = this.districtPinchedEvent.publicApi();

  private palette!: BuildingPalette;
  private built = false;
  private cityShown = false;
  private interactive = false;
  private currentLayout: LayoutResult | null = null;

  private plate: SceneObject | null = null;
  private districtsGroup: SceneObject | null = null;
  private buildingsGroup: SceneObject | null = null;

  private buildings: Map<string, BuildingParts> = new Map();
  private districts: DistrictEntry[] = [];
  private checked: Set<string> = new Set();
  private hovered: Set<string> = new Set();
  private selectedPath = "";

  private rising = false;
  private riseElapsed = 0;
  private riseDuration = 1;
  private riseEntries: RiseEntry[] = [];
  private riseDone: (() => void) | null = null;

  private tweening = false;
  private tweenElapsed = 0;
  private tweenEntries: TweenEntry[] = [];

  private pendingDestroy: SceneObject[] = [];
  private destroyCountdown = 0;
  /** Frame counter + last frame a district zoom fired (a handle pinch reaches the district twice: trickle + bubble). */
  private frameIndex = 0;
  private districtPinchFrame = -1;

  onAwake(): void {
    this.palette = {
      changedColor: this.changedColor,
      addedColor: new vec4(0.85, 1, 0.93, 1),
      deletedColor: new vec4(1, 0.75, 0.8, 0.45),
      unchangedColor: this.unchangedColor,
      markerLowColor: MARKER_PALE_AMBER,
      markerHighColor: markerHighFrom(this.markerColor ? this.markerColor : new vec3(1, 0.55, 0.1)),
    };
    this.createEvent("UpdateEvent").bind(() => this.onUpdate());
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  build(layout: LayoutResult): void {
    if (this.built) {
      print("CodeCityCityView: build() called twice — ignored");
      return;
    }
    this.built = true;
    const city = this.getSceneObject();
    const s = layout.plateSideCm;
    this.plate = makeBox(city, NAMES.cityPlate, new vec3(0, LEVELS.plateCenterY, 0), new vec3(s, LEVELS.plateThicknessCm, s), this.plateColor, true);
    this.districtsGroup = makeGroup(city, NAMES.districts, vec3.zero());
    const buildingsGroup = makeGroup(city, NAMES.buildings, vec3.zero());
    this.buildingsGroup = buildingsGroup;

    for (const slot of layout.buildings) {
      const parts = createBuilding(buildingsGroup, slot, this.palette);
      parts.slot = slot;
      this.buildings.set(slot.path, parts);
      this.bindBuilding(parts);
      this.applyMarkerState(parts);
      this.repaint(slot.path);
    }
    this.buildDistricts(layout.districts);
    this.currentLayout = layout;
    this.applyInteractive();
    this.setCityVisible(false);
  }

  /**
   * Replaces the whole city with a new layout (fresh plate, districts, buildings; hidden, as after
   * build()). Only for the placing phase: checked / hovered / selected state is reset. Never call it
   * from inside an Interactable callback.
   */
  rebuild(layout: LayoutResult): void {
    this.finishRise();
    this.finishTween();
    const doomed: (SceneObject | null)[] = [this.plate, this.districtsGroup, this.buildingsGroup];
    for (const obj of this.pendingDestroy) doomed.push(obj);
    this.pendingDestroy = [];
    this.destroyCountdown = 0;
    for (const obj of doomed) {
      if (!obj || isNull(obj)) continue;
      obj.name = obj.name + "~old";
      obj.enabled = false;
      obj.destroy();
    }
    this.plate = null;
    this.districtsGroup = null;
    this.buildingsGroup = null;
    this.buildings = new Map();
    this.districts = [];
    this.checked = new Set();
    this.hovered = new Set();
    this.selectedPath = "";
    this.currentLayout = null;
    this.built = false;
    this.build(layout);
  }

  setCityVisible(visible: boolean): void {
    this.cityShown = visible;
    if (this.plate) this.plate.enabled = visible;
    if (this.districtsGroup) this.districtsGroup.enabled = visible;
    if (this.buildingsGroup) this.buildingsGroup.enabled = visible;
  }

  playRise(onDone: () => void): void {
    this.finishRise();
    this.finishTween();
    this.setCityVisible(true);
    const visible: BuildingParts[] = [];
    this.buildings.forEach((parts) => {
      if (parts.root.enabled) visible.push(parts);
      else parts.root.getTransform().setLocalScale(vec3.one());
    });
    visible.sort((a, b) => Math.hypot(a.slot.x, a.slot.z) - Math.hypot(b.slot.x, b.slot.z));
    const d = Math.max(0.05, this.riseDurationSec);
    const n = visible.length;
    this.riseEntries = visible.map((parts, rank) => ({
      parts,
      delay: n > 1 ? (rank / (n - 1)) * RISE_SPREAD_FRACTION * d : 0,
    }));
    for (const e of this.riseEntries) this.setRiseScale(e.parts, 0);
    this.riseDuration = d;
    this.riseElapsed = 0;
    this.riseDone = onDone;
    this.rising = true;
  }

  applyLayout(layout: LayoutResult, animate: boolean): void {
    this.finishRise();
    this.finishTween();

    for (const entry of this.districts) {
      entry.dead = true;
      entry.box.name = entry.box.name + "~old";
      if (entry.handle) entry.handle.name = entry.handle.name + "~old";
      entry.box.enabled = false;
      this.pendingDestroy.push(entry.box);
    }
    this.districts = [];
    if (this.pendingDestroy.length > 0) this.destroyCountdown = 2;
    this.buildDistricts(layout.districts);

    const inLayout = new Set<string>();
    for (const slot of layout.buildings) inLayout.add(slot.path);
    this.buildings.forEach((parts, path) => {
      if (!inLayout.has(path)) {
        parts.root.enabled = false;
        this.hovered.delete(path);
      }
    });

    this.tweenEntries = [];
    for (const slot of layout.buildings) {
      const parts = this.buildings.get(slot.path);
      if (!parts) continue;
      parts.root.enabled = true;
      parts.root.getTransform().setLocalScale(vec3.one());
      if (animate) {
        this.tweenEntries.push({ parts, from: parts.slot, to: slot });
      } else {
        applyBuildingSlot(parts, slot);
        parts.slot = slot;
      }
    }
    this.tweenElapsed = 0;
    this.tweening = animate && this.tweenEntries.length > 0;

    this.currentLayout = layout;
    this.buildings.forEach((parts, path) => {
      this.applyMarkerState(parts);
      this.repaint(path);
    });
    this.applyInteractive();
  }

  setInteractive(enabled: boolean): void {
    this.interactive = enabled;
    if (!enabled) {
      const was = Array.from(this.hovered);
      this.hovered.clear();
      for (const p of was) this.repaint(p);
      for (const entry of this.districts) this.setDistrictHover(entry, false);
    }
    this.applyInteractive();
  }

  setChecked(path: string, checked: boolean): void {
    if (checked) this.checked.add(path);
    else this.checked.delete(path);
    const parts = this.buildings.get(path);
    if (parts) this.applyMarkerState(parts);
  }

  setSelected(path: string): void {
    const old = this.selectedPath;
    this.selectedPath = path;
    if (old !== "") this.repaint(old);
    if (path !== "") this.repaint(path);
  }

  getCardAnchorLocal(path: string): vec3 | null {
    const parts = this.buildings.get(path);
    if (!parts) return null;
    const slot = parts.slot;
    let maxRoof = LEVELS.groundY + slot.heightCm;
    this.buildings.forEach((other) => {
      if (!other.root.enabled) return;
      const dist = Math.hypot(other.slot.x - slot.x, other.slot.z - slot.z);
      if (dist <= CARD_NEIGHBOR_RADIUS_CM) maxRoof = Math.max(maxRoof, LEVELS.groundY + other.slot.heightCm);
    });
    return new vec3(slot.x, maxRoof + CARD_ROOF_CLEARANCE_CM, slot.z);
  }

  getBuildingVisualInfo(path: string): BuildingVisualInfo | null {
    const parts = this.buildings.get(path);
    if (!parts) return null;
    const slot = parts.slot;
    const visible = this.cityShown && parts.root.enabled;
    // Mid-relayout the slot is still the previous level's; report the footprint of the current level.
    let footprintCm = slot.footprintCm;
    if (this.tweening) {
      for (const e of this.tweenEntries) {
        if (e.parts === parts) {
          footprintCm = e.to.footprintCm;
          break;
        }
      }
    }
    return {
      changed: slot.changed,
      interactive: slot.changed && visible && parts.interactable != null && parts.interactable.enabled && this.interactive,
      markerVisible: parts.marker != null && parts.marker.enabled && visible,
      visible,
      brightness: this.brightnessFor(slot),
      heightCm: slot.heightCm,
      footprintCm,
    };
  }

  /**
   * Folders of the live zoomable districts (the ones with a District/<folder> Interactable and a
   * DistrictHandle/<folder> strip), in layout order. Valid right after build()/applyLayout().
   */
  getZoomableDistrictFolders(): string[] {
    const out: string[] = [];
    for (const entry of this.districts) {
      if (!entry.dead && entry.slot.zoomable) out.push(entry.slot.folder);
    }
    return out;
  }

  /** Same guard a district pinch passes: interactive, shown, not rising, not in a zoom tween. */
  canAcceptPinch(): boolean {
    return this.canPinch();
  }

  getCurrentLayout(): LayoutResult | null {
    return this.currentLayout;
  }

  getMaxBuildingHeightCm(): number {
    return this.currentLayout ? this.currentLayout.maxHeightCm : 0;
  }

  // -------------------------------------------------------------------------
  // Construction helpers
  // -------------------------------------------------------------------------

  private brightnessFor(slot: BuildingSlot): number {
    return markerBrightnessFor(slot, this.palette);
  }

  private bindBuilding(parts: BuildingParts): void {
    const it = parts.interactable;
    if (!it) return;
    const path = parts.slot.path;
    it.onHoverEnter.add(() => {
      this.hovered.add(path);
      this.repaint(path);
    });
    it.onHoverExit.add(() => {
      this.hovered.delete(path);
      this.repaint(path);
    });
    it.onTriggerEnd.add(() => {
      if (!this.canPinch()) return;
      this.buildingPinchedEvent.invoke(path);
    });
  }

  private buildDistricts(slots: DistrictSlot[]): void {
    const group = this.districtsGroup;
    if (!group) return;
    for (const slot of slots) {
      const base = slot.loose ? LOOSE_DISTRICT_COLOR : FOLDER_DISTRICT_COLOR;
      const box = makeBox(
        group,
        slot.name,
        new vec3(slot.x, LEVELS.districtCenterY, slot.z),
        new vec3(slot.width, LEVELS.districtThicknessCm, slot.depth),
        base,
        true
      );
      const entry: DistrictEntry = {
        slot,
        box,
        interactable: null,
        handle: null,
        handleInteractable: null,
        baseColor: base,
        hovered: false,
        dead: false,
      };
      if (slot.zoomable) {
        addBoxCollider(box, vec3.one());
        const it = box.createComponent(Interactable.getTypeName()) as Interactable;
        it.onHoverEnter.add(() => this.setDistrictHover(entry, true));
        it.onHoverExit.add(() => this.setDistrictHover(entry, false));
        it.onTriggerEnd.add((e: InteractorEvent) => this.handleDistrictPinch(entry, e));
        it.enabled = this.interactive;
        entry.interactable = it;
        this.buildDistrictHandle(entry);
      }
      this.districts.push(entry);
    }
  }

  /**
   * Building-free grab strip on the district's FRONT (+z) edge, full width, as a child of the
   * District/<folder> box (local space = unit cube scaled to width x thickness x depth). It has its
   * own collider + Interactable WITHOUT handlers: IK bubbles its hover/trigger to the parent district
   * Interactable, so pinching the strip zooms exactly like pinching the district.
   */
  private buildDistrictHandle(entry: DistrictEntry): void {
    const slot = entry.slot;
    const depth = Math.min(slot.handleDepthCm || 0, slot.depth);
    if (!(depth > 0.01) || !(slot.depth > 0.01) || !(slot.width > 0.01)) return;
    const t = LEVELS.districtThicknessCm;
    const centerY = (LEVELS.groundY + DISTRICT_HANDLE_THICKNESS_CM / 2 - LEVELS.districtCenterY) / t;
    const centerZ = 0.5 - depth / (2 * slot.depth);
    const handle = makeBox(
      entry.box,
      districtHandleName(slot.folder),
      new vec3(0, centerY, centerZ),
      new vec3(1, DISTRICT_HANDLE_THICKNESS_CM / t, depth / slot.depth),
      DISTRICT_HANDLE_COLOR,
      true
    );
    // Collider FIRST: IK registers colliders inside the Interactable's onAwake (runs inline).
    addBoxCollider(handle, vec3.one());
    const hit = handle.createComponent(Interactable.getTypeName()) as Interactable;
    hit.enabled = this.interactive;
    entry.handle = handle;
    entry.handleInteractable = hit;
  }

  // -------------------------------------------------------------------------
  // Visual state
  // -------------------------------------------------------------------------

  private repaint(path: string): void {
    const parts = this.buildings.get(path);
    if (!parts) return;
    const highlighted = this.hovered.has(path) || this.selectedPath === path;
    paintBuilding(parts, this.palette, highlighted);
  }

  private applyMarkerState(parts: BuildingParts): void {
    if (!parts.slot.changed || !parts.marker) return;
    parts.marker.enabled = !this.checked.has(parts.slot.path);
  }

  private applyInteractive(): void {
    this.buildings.forEach((parts) => {
      if (parts.slot.changed && parts.interactable) parts.interactable.enabled = this.interactive;
    });
    for (const entry of this.districts) {
      if (entry.interactable) entry.interactable.enabled = this.interactive;
      if (entry.handleInteractable) entry.handleInteractable.enabled = this.interactive;
    }
  }

  private setDistrictHover(entry: DistrictEntry, hovered: boolean): void {
    if (entry.dead || entry.hovered === hovered) return;
    entry.hovered = hovered;
    const c = entry.baseColor;
    const color = hovered ? new vec4(c.x, c.y, c.z, Math.min(1, c.w + DISTRICT_HOVER_ALPHA_BOOST)) : c;
    setBoxColor(entry.box, color, true);
    if (entry.handle) {
      const h = DISTRICT_HANDLE_COLOR;
      const hc = hovered ? new vec4(h.x, h.y, h.z, Math.min(1, h.w + DISTRICT_HOVER_ALPHA_BOOST)) : h;
      setBoxColor(entry.handle, hc, true);
    }
  }

  // -------------------------------------------------------------------------
  // Pinch handling
  // -------------------------------------------------------------------------

  private canPinch(): boolean {
    return this.interactive && this.cityShown && !this.rising && !this.tweening;
  }

  private handleDistrictPinch(entry: DistrictEntry, e: InteractorEvent): void {
    if (entry.dead || !this.canPinch()) return;
    // A strip pinch reaches this handler in both the trickle-down and bubble-up phases: zoom once.
    if (this.districtPinchFrame === this.frameIndex) return;
    if (this.rejectPinchThroughUnchanged && e && e.interactor) {
      const start = e.interactor.startPoint;
      const dir = e.interactor.direction;
      if (start && dir && this.rayHitsUnchanged(start, dir, entry)) return;
    }
    this.districtPinchFrame = this.frameIndex;
    this.districtPinchedEvent.invoke(entry.slot.folder);
  }

  /**
   * Ray (world space) vs every enabled unchanged building AABB, tested in City-local space. Only the
   * segment from the ray origin to the aimed point can occlude: the strip top when the ray lands on
   * this district's grab strip, else the district tops (y = groundY). Anything past it is behind the
   * target, so a pinch on the strip or an empty district patch is never rejected.
   */
  private rayHitsUnchanged(startWorld: vec3, dirWorld: vec3, entry: DistrictEntry): boolean {
    const inv = this.getSceneObject().getTransform().getInvertedWorldTransform();
    const o = inv.multiplyPoint(startWorld);
    const d = inv.multiplyDirection(dirWorld).normalize();
    if (d.y > -1e-6) return false;
    let tTarget = (LEVELS.groundY - o.y) / d.y;
    if (!(tTarget > 0)) return false;
    const tStrip = this.rayStripT(o, d, entry);
    if (tStrip !== null && tStrip > 0 && tStrip < tTarget) tTarget = tStrip;
    let hit = false;
    this.buildings.forEach((parts) => {
      if (hit || parts.slot.changed || !parts.root.enabled) return;
      const s = parts.slot;
      const half = s.footprintCm / 2;
      const min = new vec3(s.x - half, LEVELS.groundY, s.z - half);
      const max = new vec3(s.x + half, LEVELS.groundY + s.heightCm, s.z + half);
      if (this.slabHit(o, d, min, max, tTarget)) hit = true;
    });
    return hit;
  }

  /** City-local ray t where it enters the top of `entry`'s grab strip, or null when it misses the strip. */
  private rayStripT(o: vec3, d: vec3, entry: DistrictEntry): number | null {
    const s = entry.slot;
    const depth = Math.min(s.handleDepthCm || 0, s.depth);
    if (!entry.handle || !(depth > 0) || d.y > -1e-6) return null;
    const tops = [LEVELS.groundY + DISTRICT_HANDLE_THICKNESS_CM, LEVELS.groundY];
    const front = s.z + s.depth / 2;
    for (const y of tops) {
      const t = (y - o.y) / d.y;
      if (!(t > 0)) continue;
      const px = o.x + d.x * t;
      const pz = o.z + d.z * t;
      if (Math.abs(px - s.x) <= s.width / 2 + 1e-4 && pz <= front + 1e-4 && pz >= front - depth - 1e-4) return t;
    }
    return null;
  }

  /** True when the ray overlaps the box for a positive length within t in [0, tMax]. */
  private slabHit(o: vec3, d: vec3, min: vec3, max: vec3, tMax: number): boolean {
    let tNear = 0;
    let tFar = tMax;
    const os = [o.x, o.y, o.z];
    const ds = [d.x, d.y, d.z];
    const mins = [min.x, min.y, min.z];
    const maxs = [max.x, max.y, max.z];
    for (let i = 0; i < 3; i++) {
      if (Math.abs(ds[i]) < 1e-8) {
        if (os[i] < mins[i] || os[i] > maxs[i]) return false;
        continue;
      }
      let t1 = (mins[i] - os[i]) / ds[i];
      let t2 = (maxs[i] - os[i]) / ds[i];
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tNear = Math.max(tNear, t1);
      tFar = Math.min(tFar, t2);
      if (tNear > tFar) return false;
    }
    return tFar - tNear > 1e-3;
  }

  // -------------------------------------------------------------------------
  // Tweens
  // -------------------------------------------------------------------------

  private onUpdate(): void {
    this.frameIndex++;
    const dt = getDeltaTime();
    if (this.destroyCountdown > 0) {
      this.destroyCountdown--;
      if (this.destroyCountdown === 0) {
        const doomed = this.pendingDestroy;
        this.pendingDestroy = [];
        for (const obj of doomed) {
          if (obj && !isNull(obj)) obj.destroy();
        }
      }
    }
    if (this.rising) {
      this.riseElapsed += dt;
      if (this.riseElapsed >= this.riseDuration) {
        this.finishRise();
      } else {
        const each = RISE_EACH_FRACTION * this.riseDuration;
        for (const e of this.riseEntries) {
          const t = clamp01((this.riseElapsed - e.delay) / each);
          this.setRiseScale(e.parts, easeOutCubic(t));
        }
      }
    }
    if (this.tweening) {
      this.tweenElapsed += dt;
      if (this.tweenElapsed >= RELAYOUT_DURATION_SEC) {
        this.finishTween();
      } else {
        const t = easeInOutCubic(clamp01(this.tweenElapsed / RELAYOUT_DURATION_SEC));
        for (const e of this.tweenEntries) {
          applyBuildingSlot(e.parts, {
            ...e.to,
            x: lerp(e.from.x, e.to.x, t),
            z: lerp(e.from.z, e.to.z, t),
            footprintCm: lerp(e.from.footprintCm, e.to.footprintCm, t),
            heightCm: lerp(e.from.heightCm, e.to.heightCm, t),
          });
        }
      }
    }
  }

  private setRiseScale(parts: BuildingParts, s: number): void {
    const tr = parts.root.getTransform();
    const slot = parts.slot;
    tr.setLocalScale(new vec3(1, Math.max(s, MIN_RISE_SCALE), 1));
    tr.setLocalPosition(new vec3(slot.x, LEVELS.groundY + (slot.heightCm * s) / 2, slot.z));
  }

  /** Snaps a running rise to its final pose and fires its onDone exactly once. */
  private finishRise(): void {
    if (!this.rising) return;
    this.rising = false;
    for (const e of this.riseEntries) this.setRiseScale(e.parts, 1);
    this.riseEntries = [];
    const done = this.riseDone;
    this.riseDone = null;
    if (done) done();
  }

  /** Snaps a running relayout tween to its exact target slots. */
  private finishTween(): void {
    if (!this.tweening) return;
    this.tweening = false;
    for (const e of this.tweenEntries) {
      applyBuildingSlot(e.parts, e.to);
      e.parts.slot = e.to;
    }
    this.tweenEntries = [];
  }
}
