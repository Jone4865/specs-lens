/**
 * CodeCityStandIns.ts — stand-in desk + laptop for 코드 도시 (Code City).
 *
 * Attached to the authored SceneObject CodeCity/DeskRoot.
 *
 * Owns:
 *   - DeskRoot's pose, taken from the camera at start (position + yaw only, scale 1).
 *   - The preview stand-in desk (top, legs) and laptop (base, lid, screen). These are
 *     deliberately obvious stand-ins for the user's real desk / laptop.
 *   - The DeskSurface collider + Interactable and the desk pinch event.
 *   - The DeskInfo geometry (DeskRoot-local cm) consumed by placement / occlusion logic.
 *
 * Lifecycle: onAwake touches nothing; CodeCityMain calls build() from ITS OnStartEvent.
 * Must not: create the city, create any UI, or call into sibling ScriptComponents.
 */
import { Interactable } from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable";
import { InteractorEvent } from "InteractionKit.lspkg/Core/Interactor/InteractorEvent";
import Event, { PublicApi } from "InteractionKit.lspkg/Utils/Event";
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider";
import { DeskInfo, NAMES } from "./CodeCitySceneContracts";
import { makeGroup, makeBox, addBoxCollider } from "./CodeCityGeometry";

const DESK_COLOR = new vec4(0.62, 0.6, 0.56, 1);
const LEG_COLOR = new vec4(0.5, 0.48, 0.45, 1);
const LAPTOP_COLOR = new vec4(0.72, 0.72, 0.74, 1);

const DESK_THICKNESS_CM = 3;
const LEG_SIDE_CM = 4;
const LEG_HEIGHT_CM = 68;
const LEG_INSET_CM = 4;
const LEG_Z_INSET_CM = 3;
const SURFACE_THICKNESS_CM = 0.4;

const LAPTOP_WIDTH_CM = 31;
const LAPTOP_DEPTH_CM = 22;
const LAPTOP_BASE_THICKNESS_CM = 1.6;
const LID_HEIGHT_CM = 20.5;
const LID_THICKNESS_CM = 0.8;
const LID_TILT_DEG = 15;
const SCREEN_WIDTH_CM = 29;
const SCREEN_HEIGHT_CM = 18.5;
const SCREEN_THICKNESS_CM = 0.1;
const SCREEN_OFFSET_Z_CM = 0.45;
/** Screen front face in lid-local z (SCREEN_OFFSET_Z_CM + SCREEN_THICKNESS_CM / 2). */
const SCREEN_FACE_Z_CM = 0.5;

@component
export class CodeCityStandIns extends BaseScriptComponent {
  @input
  @hint("Desk top below eye height (cm)")
  deskTopBelowEyeCm: number = 45;

  @input
  @hint("Desk front edge distance from the user (cm)")
  deskFrontDistanceCm: number = 30;

  @input
  @hint("Desk width x depth (cm)")
  deskSizeCm: vec2 = new vec2(140, 70);

  @input
  @hint("Laptop front edge set back from the desk front (cm)")
  laptopInsetFromFrontCm: number = 10;

  @input
  @widget(new ColorWidget())
  @hint("Laptop screen colour — keep light (additive display)")
  laptopScreenColor: vec4 = new vec4(0.82, 0.84, 0.86, 1);

  private deskPinchedEvent = new Event<void>();
  readonly onDeskPinched: PublicApi<void> = this.deskPinchedEvent.publicApi();

  private deskInfo: DeskInfo | null = null;
  private deskInteractable: boolean = true;
  private surfaceInteractable: Interactable | null = null;

  onAwake(): void {
    // Own-field init only. Scene building happens in build(), called by CodeCityMain on start.
    this.deskInfo = null;
    this.deskInteractable = true;
    this.surfaceInteractable = null;
  }

  /** Builds the stand-in desk + laptop once and returns its geometry (DeskRoot-local cm). Idempotent. */
  build(): DeskInfo {
    if (this.deskInfo) {
      return this.deskInfo;
    }
    const root = this.getSceneObject();
    this.placeRootFromCamera(root);

    // --- Numbers (DeskRoot-local cm) ---
    const top = -this.deskTopBelowEyeCm;
    const front = -this.deskFrontDistanceCm;
    const W = this.deskSizeCm.x;
    const D = this.deskSizeCm.y;
    const back = front - D;
    const cz = front - D / 2;
    const left = -W / 2;
    const right = W / 2;

    // --- Desk top ---
    makeBox(root, NAMES.desk, new vec3(0, top - DESK_THICKNESS_CM / 2, cz), new vec3(W, DESK_THICKNESS_CM, D), DESK_COLOR, false);

    // --- Legs ---
    const legs = makeGroup(root, NAMES.deskLegs, vec3.zero());
    const legY = top - DESK_THICKNESS_CM - LEG_HEIGHT_CM / 2;
    const legX = W / 2 - LEG_INSET_CM;
    const legZs = [front - LEG_Z_INSET_CM, back + LEG_Z_INSET_CM];
    const legSize = new vec3(LEG_SIDE_CM, LEG_HEIGHT_CM, LEG_SIDE_CM);
    for (const sx of [-1, 1]) {
      for (const lz of legZs) {
        makeBox(legs, NAMES.deskLeg, new vec3(sx * legX, legY, lz), legSize, LEG_COLOR, false);
      }
    }

    // --- DeskSurface: collider-only group (no visual -> no z-fighting with the Desk top) ---
    const surface = makeGroup(root, NAMES.deskSurface, new vec3(0, top - SURFACE_THICKNESS_CM / 2, cz));
    addBoxCollider(surface, new vec3(W, SURFACE_THICKNESS_CM, D));
    const interactable = surface.createComponent(Interactable.getTypeName()) as Interactable;
    interactable.onTriggerEnd.add((_e: InteractorEvent) => {
      if (this.deskInteractable) {
        this.deskPinchedEvent.invoke();
      }
    });
    interactable.enabled = this.deskInteractable;
    this.surfaceInteractable = interactable;

    // --- Laptop ---
    const laptop = makeGroup(root, NAMES.laptop, vec3.zero());
    const lf = front - this.laptopInsetFromFrontCm;
    const lb = lf - LAPTOP_DEPTH_CM;
    makeBox(
      laptop,
      NAMES.laptopBase,
      new vec3(0, top + LAPTOP_BASE_THICKNESS_CM / 2, lf - LAPTOP_DEPTH_CM / 2),
      new vec3(LAPTOP_WIDTH_CM, LAPTOP_BASE_THICKNESS_CM, LAPTOP_DEPTH_CM),
      LAPTOP_COLOR,
      false
    );

    // Lid hinges at the back edge of the base and tilts its top AWAY from the user.
    // Lid-local +Z faces the user.
    const a = (LID_TILT_DEG * Math.PI) / 180;
    const halfLid = LID_HEIGHT_CM / 2;
    const hinge = new vec3(0, top + LAPTOP_BASE_THICKNESS_CM, lb);
    const lidCenter = hinge.add(new vec3(0, halfLid * Math.cos(a), -halfLid * Math.sin(a)));
    const lidRot = quat.angleAxis(-a, vec3.right());
    const lid = makeGroup(laptop, NAMES.laptopLid, lidCenter);
    lid.getTransform().setLocalRotation(lidRot);
    makeBox(lid, NAMES.laptopLidPanel, vec3.zero(), new vec3(LAPTOP_WIDTH_CM, LID_HEIGHT_CM, LID_THICKNESS_CM), LAPTOP_COLOR, false);
    makeBox(
      lid,
      NAMES.laptopScreen,
      new vec3(0, 0, SCREEN_OFFSET_Z_CM),
      new vec3(SCREEN_WIDTH_CM, SCREEN_HEIGHT_CM, SCREEN_THICKNESS_CM),
      this.laptopScreenColor,
      false
    );

    // --- Screen front-face corners in DeskRoot-local cm: [BL, BR, TR, TL] ---
    const hw = SCREEN_WIDTH_CM / 2;
    const hh = SCREEN_HEIGHT_CM / 2;
    const cornersLid = [
      new vec3(-hw, -hh, SCREEN_FACE_Z_CM),
      new vec3(hw, -hh, SCREEN_FACE_Z_CM),
      new vec3(hw, hh, SCREEN_FACE_Z_CM),
      new vec3(-hw, hh, SCREEN_FACE_Z_CM),
    ];
    const screenCornersLocal = cornersLid.map((c) => lidRot.multiplyVec3(c).add(lidCenter));

    this.deskInfo = {
      topY: top,
      frontZ: front,
      backZ: back,
      leftX: left,
      rightX: right,
      laptopMinX: -LAPTOP_WIDTH_CM / 2,
      laptopMaxX: LAPTOP_WIDTH_CM / 2,
      laptopMinZ: lb,
      laptopMaxZ: lf,
      screenCornersLocal: screenCornersLocal,
    };
    return this.deskInfo;
  }

  getDeskInfo(): DeskInfo | null {
    return this.deskInfo;
  }

  /** Stores the flag and enables / disables the DeskSurface Interactable. */
  setDeskInteractable(enabled: boolean): void {
    this.deskInteractable = enabled;
    if (this.surfaceInteractable) {
      this.surfaceInteractable.enabled = enabled;
    }
  }

  /** DeskRoot = camera world position, yaw-only rotation facing the camera's flattened forward. */
  private placeRootFromCamera(root: SceneObject): void {
    const cam = WorldCameraFinderProvider.getInstance();
    const pos = cam.getWorldPosition();
    const fwd = cam.getTransform().getWorldRotation().multiplyVec3(new vec3(0, 0, -1));
    let fx = fwd.x;
    let fz = fwd.z;
    const len = Math.sqrt(fx * fx + fz * fz);
    if (len < 1e-3) {
      fx = 0;
      fz = -1;
    } else {
      fx /= len;
      fz /= len;
    }
    const yaw = Math.atan2(-fx, -fz);
    const t = root.getTransform();
    t.setWorldPosition(pos);
    t.setWorldRotation(quat.angleAxis(yaw, vec3.up()));
    t.setLocalScale(vec3.one());
  }
}
