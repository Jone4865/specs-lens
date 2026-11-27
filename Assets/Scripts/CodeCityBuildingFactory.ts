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

/**
 * Construction-marker colour ramp (additive display: dark = transparent, so the low end stays light).
 * Level 0 (least-changed text file) = MARKER_PALE_AMBER; level 1 (most-changed) = the palette's
 * markerHighColor, a brighter, more saturated orange-amber. Every RGB channel of the high end is >= the
 * low end (markerHighFrom enforces it), so each channel is non-decreasing along the ramp: the rendered
 * colour can never get dimmer as churn grows, even after the material cache's 0.01 channel rounding,
 * and the mean-RGB brightness is strictly increasing in churn.
 */
export const MARKER_PALE_AMBER = new vec3(0.76, 0.6, 0.38);
/** Minimum per-channel lift of the high end over the pale end (keeps the ramp strictly increasing). */
const MARKER_HIGH_LIFT = new vec3(0.24, 0.14, 0.02);
/**
 * Binary changed files (images, sounds: no line counts) use this neutral mid level instead of the
 * minimum. They are EXCLUDED from the churn-ordering contract (their churn of 0 is "unknown", not "small").
 */
export const BINARY_MARKER_LEVEL = 0.5;
/** Odd stripes / beacon blend toward this light warm band colour (hazard-tape look, still additive-safe). */
const MARKER_BAND_LIGHT = new vec3(1, 0.94, 0.74);
const ODD_STRIPE_BAND_MIX = 0.45;
const BEACON_BAND_MIX = 0.25;
/** Hover / selected: every marker part blends this far toward a warm white. */
const HIGHLIGHT_WHITE = new vec3(1, 0.97, 0.88);
const HIGHLIGHT_MIX = 0.45;

export interface BuildingPalette {
  /** modified files */
  changedColor: vec4;
  /** added files */
  addedColor: vec4;
  /** deleted files (translucent pale rose) */
  deletedColor: vec4;
  /** dim pale cyan, translucent */
  unchangedColor: vec4;
  /** Least-changed marker colour (pale amber, MARKER_PALE_AMBER). */
  markerLowColor: vec3;
  /** Most-changed marker colour; every channel >= markerLowColor (build it with markerHighFrom). */
  markerHighColor: vec3;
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

function lerpRgb(a: vec3, b: vec3, t: number): vec3 {
  const u = clamp01(t);
  return new vec3(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u, a.z + (b.z - a.z) * u);
}

function rgba(c: vec3): vec4 {
  return new vec4(clamp01(c.x), clamp01(c.y), clamp01(c.z), 1);
}

/** High end of the marker ramp from the Inspector hue: per channel max(hue, pale end + lift), capped at 1. */
export function markerHighFrom(hue: vec3): vec3 {
  const lo = MARKER_PALE_AMBER;
  const l = MARKER_HIGH_LIFT;
  return new vec3(
    Math.max(clamp01(hue.x), Math.min(1, lo.x + l.x)),
    Math.max(clamp01(hue.y), Math.min(1, lo.y + l.y)),
    Math.max(clamp01(hue.z), Math.min(1, lo.z + l.z))
  );
}

/** Ramp position of a building's marker: churnNorm for changed text files, BINARY_MARKER_LEVEL for binaries, 0 unchanged. */
export function markerLevelFor(slot: BuildingSlot): number {
  if (!slot.changed) {
    return 0;
  }
  return slot.binary ? BINARY_MARKER_LEVEL : clamp01(slot.churnNorm);
}

/** Primary (even-stripe) marker colour at a ramp level. */
export function markerRampColor(palette: BuildingPalette, level: number): vec3 {
  return lerpRgb(palette.markerLowColor, palette.markerHighColor, level);
}

/** Rendered marker brightness = mean RGB of the primary stripe colour; 0 for unchanged buildings. */
export function markerBrightnessFor(slot: BuildingSlot, palette: BuildingPalette): number {
  if (!slot.changed) {
    return 0;
  }
  const c = markerRampColor(palette, markerLevelFor(slot));
  return (clamp01(c.x) + clamp01(c.y) + clamp01(c.z)) / 3;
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

export function createBuilding(parent: SceneObject, slot: BuildingSlot, palette: BuildingPalette): BuildingParts {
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
    const c = rgba(palette.markerLowColor);
    for (let i = 0; i < STRIPE_COUNT; i++) {
      parts.stripes.push(makeBox(marker, NAMES.markerStripe, stripeCenter(d, i), sSize, c, false));
    }
    parts.beacon = makeBox(marker, NAMES.markerBeacon, beaconCenter(d), beaconSize(), c, false);
    parts.marker = marker;
  }

  paintBuilding(parts, palette, false);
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

export function paintBuilding(parts: BuildingParts, palette: BuildingPalette, highlighted: boolean): void {
  const slot = parts.slot;
  const bodyColor = highlighted && slot.changed ? new vec4(1, 1, 1, 1) : bodyColorFor(slot, palette);
  setBoxColor(parts.body, bodyColor, isBodyTranslucent(slot));

  if (!parts.marker) {
    return;
  }
  const hl = highlighted ? HIGHLIGHT_MIX : 0;
  const primary = markerRampColor(palette, markerLevelFor(slot));
  const even = rgba(lerpRgb(primary, HIGHLIGHT_WHITE, hl));
  const odd = rgba(lerpRgb(lerpRgb(primary, MARKER_BAND_LIGHT, ODD_STRIPE_BAND_MIX), HIGHLIGHT_WHITE, hl));
  for (let i = 0; i < parts.stripes.length; i++) {
    setBoxColor(parts.stripes[i], i % 2 === 0 ? even : odd, false);
  }
  if (parts.beacon) {
    const beacon = lerpRgb(lerpRgb(primary, MARKER_BAND_LIGHT, BEACON_BAND_MIX), HIGHLIGHT_WHITE, hl);
    setBoxColor(parts.beacon, rgba(beacon), false);
  }
}
