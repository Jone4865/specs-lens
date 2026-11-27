/**
 * CodeCityBuildingFactory.ts — builds and repaints one Code City building from a BuildingSlot.
 *
 * Owns:
 *   - One BuildingSlot -> 'Building/<path>' root (unit scale, origin = the building's vertical
 *     CENTER at (x, groundY + h/2, z)) + 'Body' box.
 *   - Changed files only: 'Marker/<path>' striped roof band (4 'Stripe' boxes) + 'Beacon' box on
 *     the roof, a BoxCollider on the root (added FIRST) and an IK Interactable on the root.
 *   - Unchanged files get NO collider and NO Interactable (LEAF asserts this).
 *   - Body / marker colors (bodyColorFor, isBodyTranslucent, paintBuilding).
 *
 * Expects no @inputs (plain module).
 * Must not: subscribe to any event (the caller wires Interactable events), toggle enabled state,
 * or change the root's scale. applyBuildingSlot only re-lays transforms; it does not add/remove
 * the marker / collider / Interactable if slot.changed flips (recreate the building instead).
 */
import { Interactable } from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable";
import {
  BuildingSlot,
  LEVELS,
  NAMES,
  buildingName,
  markerName,
} from "./CodeCitySceneContracts";
import {
  makeGroup,
  makeBox,
  setBoxColor,
  setBoxTransform,
  addBoxCollider,
  setColliderSize,
} from "./CodeCityGeometry";

export const COLLIDER_PAD_CM = 0.4;
export const MARKER_OUTSET_CM = 0.25;
export const MARKER_BAND_FRACTION = 0.35;

const STRIPE_COUNT = 4;
const BEACON_SIZE_CM = 0.9;
const BEACON_LIFT_CM = 0.45;
const MIN_DIM_CM = 0.01;
const HIGHLIGHT_BRIGHTNESS_BOOST = 0.25;

export interface BuildingPalette {
  /** modified files */
  changedColor: vec4;
  /** added files */
  addedColor: vec4;
  /** deleted files (translucent pale rose) */
  deletedColor: vec4;
  /** dim pale cyan, translucent */
  unchangedColor: vec4;
  /** orange (1, 0.55, 0.1) */
  markerColor: vec3;
  /** amber-yellow (1, 0.82, 0.25) */
  markerHotColor: vec3;
}

export interface BuildingParts {
  /** 'Building/<path>', unit scale. */
  root: SceneObject;
  /** 'Body' box. */
  body: SceneObject;
  /** 'Marker/<path>' group (changed only). */
  marker: SceneObject | null;
  /** 4 'Stripe' boxes, bottom -> top (changed only). */
  stripes: SceneObject[];
  /** 'Beacon' box (changed only). */
  beacon: SceneObject | null;
  collider: ColliderComponent | null;
  interactable: Interactable | null;
  /** Last applied slot. */
  slot: BuildingSlot;
}

// ---------------------------------------------------------------------------
// Geometry helpers (all relative to the building root)
// ---------------------------------------------------------------------------

interface BuildingDims {
  fp: number;
  h: number;
  bandH: number;
}

function dimsOf(slot: BuildingSlot): BuildingDims {
  const fp = Math.max(slot.footprintCm, MIN_DIM_CM);
  const h = Math.max(slot.heightCm, MIN_DIM_CM);
  return { fp: fp, h: h, bandH: MARKER_BAND_FRACTION * h };
}

function rootPosition(slot: BuildingSlot, d: BuildingDims): vec3 {
  return new vec3(slot.x, LEVELS.groundY + d.h / 2, slot.z);
}

function bodySize(d: BuildingDims): vec3 {
  return new vec3(d.fp, d.h, d.fp);
}

function colliderSize(d: BuildingDims): vec3 {
  return new vec3(d.fp + COLLIDER_PAD_CM, d.h, d.fp + COLLIDER_PAD_CM);
}

/** Marker group origin = center of the roof band. */
function markerPosition(d: BuildingDims): vec3 {
  return new vec3(0, d.h / 2 - d.bandH / 2, 0);
}

function stripeCenter(d: BuildingDims, i: number): vec3 {
  return new vec3(0, -d.bandH / 2 + (i + 0.5) * (d.bandH / STRIPE_COUNT), 0);
}

function stripeSize(d: BuildingDims): vec3 {
  const side = d.fp + 2 * MARKER_OUTSET_CM;
  return new vec3(side, d.bandH / STRIPE_COUNT, side);
}

function beaconCenter(d: BuildingDims): vec3 {
  return new vec3(0, d.bandH / 2 + BEACON_LIFT_CM, 0);
}

function beaconSize(): vec3 {
  return new vec3(BEACON_SIZE_CM, BEACON_SIZE_CM, BEACON_SIZE_CM);
}

// ---------------------------------------------------------------------------
// Color helpers
// ---------------------------------------------------------------------------

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

/** vec3 rgb * k -> opaque vec4. */
function rgbScaled(c: vec3, k: number): vec4 {
  return new vec4(c.x * k, c.y * k, c.z * k, 1);
}

function lerpRgb(a: vec3, b: vec3, t: number): vec3 {
  const u = clamp01(t);
  return new vec3(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u, a.z + (b.z - a.z) * u);
}

export function bodyColorFor(slot: BuildingSlot, palette: BuildingPalette): vec4 {
  switch (slot.status) {
    case "modified":
      return palette.changedColor;
    case "added":
      return palette.addedColor;
    case "deleted":
      return palette.deletedColor;
    default:
      return palette.unchangedColor;
  }
}

export function isBodyTranslucent(slot: BuildingSlot): boolean {
  return slot.status === "unchanged" || slot.status === "deleted";
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function createBuilding(
  parent: SceneObject,
  slot: BuildingSlot,
  palette: BuildingPalette,
  markerBrightness: number
): BuildingParts {
  const d = dimsOf(slot);
  const root = makeGroup(parent, buildingName(slot.path), rootPosition(slot, d));
  const body = makeBox(
    root,
    NAMES.buildingBody,
    vec3.zero(),
    bodySize(d),
    bodyColorFor(slot, palette),
    isBodyTranslucent(slot)
  );

  const parts: BuildingParts = {
    root: root,
    body: body,
    marker: null,
    stripes: [],
    beacon: null,
    collider: null,
    interactable: null,
    slot: slot,
  };

  if (slot.changed) {
    // Collider FIRST: IK registers colliders inside the Interactable's onAwake (runs inline).
    parts.collider = addBoxCollider(root, colliderSize(d));
    parts.interactable = root.createComponent(Interactable.getTypeName()) as Interactable;

    const marker = makeGroup(root, markerName(slot.path), markerPosition(d));
    const sSize = stripeSize(d);
    for (let i = 0; i < STRIPE_COUNT; i++) {
      const color = i % 2 === 0 ? rgbScaled(palette.markerColor, 1) : rgbScaled(palette.markerHotColor, 1);
      parts.stripes.push(makeBox(marker, NAMES.markerStripe, stripeCenter(d, i), sSize, color, false));
    }
    parts.beacon = makeBox(
      marker,
      NAMES.markerBeacon,
      beaconCenter(d),
      beaconSize(),
      rgbScaled(palette.markerColor, 1),
      false
    );
    parts.marker = marker;
  }

  paintBuilding(parts, palette, markerBrightness, false);
  return parts;
}

export function applyBuildingSlot(parts: BuildingParts, slot: BuildingSlot): void {
  const d = dimsOf(slot);
  parts.root.getTransform().setLocalPosition(rootPosition(slot, d));
  setBoxTransform(parts.body, vec3.zero(), bodySize(d));

  if (parts.collider) {
    setColliderSize(parts.collider, colliderSize(d));
  }
  if (parts.marker) {
    parts.marker.getTransform().setLocalPosition(markerPosition(d));
    const sSize = stripeSize(d);
    for (let i = 0; i < parts.stripes.length; i++) {
      setBoxTransform(parts.stripes[i], stripeCenter(d, i), sSize);
    }
    if (parts.beacon) {
      setBoxTransform(parts.beacon, beaconCenter(d), beaconSize());
    }
  }
  parts.slot = slot;
}

export function paintBuilding(
  parts: BuildingParts,
  palette: BuildingPalette,
  markerBrightness: number,
  highlighted: boolean
): void {
  const slot = parts.slot;
  const bodyColor = highlighted && slot.changed ? new vec4(1, 1, 1, 1) : bodyColorFor(slot, palette);
  setBoxColor(parts.body, bodyColor, isBodyTranslucent(slot));

  if (!parts.marker) {
    return;
  }
  const b = clamp01(markerBrightness + (highlighted ? HIGHLIGHT_BRIGHTNESS_BOOST : 0));
  for (let i = 0; i < parts.stripes.length; i++) {
    const base = i % 2 === 0 ? palette.markerColor : palette.markerHotColor;
    setBoxColor(parts.stripes[i], rgbScaled(base, b), false);
  }
  if (parts.beacon) {
    const tint = lerpRgb(palette.markerColor, palette.markerHotColor, slot.churnNorm);
    setBoxColor(parts.beacon, rgbScaled(tint, b), false);
  }
}
