/**
 * CodeCitySceneContracts.ts — shared type surface and stable names for 코드 도시 (Code City).
 *
 * Owns:
 *   - Deterministic SceneObject names (LEAF scenarios target these): Desk, DeskSurface,
 *     LaptopScreen, PlateGhost, PlateEdge, CityPlate, District/<folder>, Building/<path>,
 *     Marker/<path>, ...
 *   - Path helpers (folderOf, parentFolder, isInFolder, fileNameOf).
 *   - Shared data types passed between modules (LayoutResult, BuildingSlot, DistrictSlot,
 *     DeskInfo, LocalBox, BuildingVisualInfo, CityStateSnapshot, BuildingInfo).
 *   - Shared vertical levels (City-local == CityAnchor-local cm) and layout defaults.
 *   - Asset path constants (documentation/reporting only — requireAsset literals live in the
 *     consuming file because requireAsset needs a string literal relative to that file).
 *
 * Expects no @inputs (plain module).
 * Must not: touch the scene, import any ScriptComponent, hold mutable state.
 * size reason: the single shared type surface (documented interfaces only, no logic); splitting it
 *   would make every module import from several contract files.
 */
import { FileStatus } from "./CodeCity/Data/RepoSnapshot";

// ---------------------------------------------------------------------------
// Stable SceneObject names
// ---------------------------------------------------------------------------

export const NAMES = {
  desk: "Desk",
  deskLegs: "DeskLegs",
  deskLeg: "DeskLeg",
  deskSurface: "DeskSurface",
  laptop: "Laptop",
  laptopBase: "LaptopBase",
  laptopLid: "LaptopLid",
  laptopLidPanel: "LaptopLidPanel",
  laptopScreen: "LaptopScreen",
  plateGhost: "PlateGhost",
  plateGhostFill: "PlateGhostFill",
  plateGhostOutline: "PlateGhostOutline",
  plateEdge: "PlateEdge",
  plateEdgeBar: "PlateEdgeBar",
  /** Collider-only rim strips under PlateEdge (the drag grab area; never over the districts). */
  plateEdgeGrip: "PlateEdgeGrip",
  cityPlate: "CityPlate",
  districts: "Districts",
  buildings: "Buildings",
  buildingBody: "Body",
  markerStripe: "Stripe",
  markerBeacon: "Beacon",
  audioSelect: "SfxSelect",
  audioCheck: "SfxCheck",
  audioRise: "SfxRise",
};

/** Label used for the loose-file district of the repository root. */
export const ROOT_FOLDER_LABEL = "(root)";

/** 'Building/' + path, e.g. 'Building/src/App.tsx'. */
export function buildingName(path: string): string {
  return "Building/" + path;
}

/** 'Marker/' + path, e.g. 'Marker/src/App.tsx' (changed files only). */
export function markerName(path: string): string {
  return "Marker/" + path;
}

/** Zoomable folder district: 'District/' + folder, e.g. 'District/src/components'. */
export function districtName(folder: string): string {
  return "District/" + folder;
}

/**
 * Grab strip of a zoomable district (child of District/<folder>, routes to the same zoom):
 * 'DistrictHandle/' + folder, e.g. 'DistrictHandle/src'.
 */
export function districtHandleName(folder: string): string {
  return "DistrictHandle/" + folder;
}

/**
 * Building-free grab strip along the FRONT (+z, toward the user) edge of every zoomable district.
 * depthCm: nominal strip depth; minDepthCm: floor kept even under overflow clamping (footprints shrink
 * first); buildingGapCm: clearance between the strip and the first building row.
 */
export const DISTRICT_HANDLE = { depthCm: 2.0, minDepthCm: 1.8, buildingGapCm: 0.3 };

/**
 * Loose-file district of `folder` (files sitting directly in it):
 * '' -> 'District/(root)', 'src' -> 'District/src/*'.
 */
export function looseDistrictName(folder: string): string {
  return folder === "" ? "District/" + ROOT_FOLDER_LABEL : "District/" + folder + "/*";
}

// ---------------------------------------------------------------------------
// Path helpers (repo paths always use '/')
// ---------------------------------------------------------------------------

/** 'src/components/CardDetail.tsx' -> 'CardDetail.tsx'. */
export function fileNameOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? path : path.substring(i + 1);
}

/** Directory of a file path: 'src/components/CardDetail.tsx' -> 'src/components', 'README.md' -> ''. */
export function folderOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.substring(0, i);
}

/** Parent of a folder: 'src/components' -> 'src', 'src' -> '', '' -> ''. */
export function parentFolder(folder: string): string {
  const i = folder.lastIndexOf("/");
  return i < 0 ? "" : folder.substring(0, i);
}

/** True when `path` lies anywhere under `folder` ('' contains everything). */
export function isInFolder(path: string, folder: string): boolean {
  return folder === "" || path.indexOf(folder + "/") === 0;
}

// ---------------------------------------------------------------------------
// Shared enums
// ---------------------------------------------------------------------------

export type CityPhase = "placing" | "rising" | "placed";

/** Placement side relative to the laptop. The @input is a plain string; normalize with this. */
export function normalizeCitySide(side: string): string {
  return side === "right" ? "right" : "left";
}

// ---------------------------------------------------------------------------
// Vertical levels — City-local == CityAnchor-local cm. Origin = plate center ON the desk top.
// ---------------------------------------------------------------------------

export const LEVELS = {
  /** CityPlate / PlateGhost / PlateEdge box center y (0.8 thick, bottom on the desk top). */
  plateCenterY: 0.4,
  plateThicknessCm: 0.8,
  plateTopY: 0.8,
  /** District plate box center y (0.4 thick, sits on the plate). */
  districtCenterY: 1.0,
  districtThicknessCm: 0.4,
  /** Buildings stand on the district tops. */
  groundY: 1.2,
};

/** PlateEdge extends this far beyond the plate on every side (26 cm for S = 24). */
export const PLATE_EDGE_OUTSET_CM = 1.0;

/** InfoCard frame size and placement rule constants. */
export const CARD_SIZE_CM = { width: 12, height: 6 };
export const CARD_ROOF_CLEARANCE_CM = 4;
export const CARD_NEIGHBOR_RADIUS_CM = 6;

/**
 * Legal-zone margins around the plate (cm). For citySide 'left' with plate side S, in DeskRoot-local:
 *   maxX = laptopMinX - laptopGapCm - S/2
 *   minX = deskLeftX + deskEdge + S/2 + outerSide
 *   maxZ = deskFrontZ - front - S/2
 *   minZ = max(deskBackZ + back + S/2, ZONE_BACK_LIMIT_Z)
 * 'right' mirrors x: minX = laptopMaxX + laptopGapCm + S/2, maxX = deskRightX - deskEdge - S/2 - outerSide.
 * outerSide = overview button overhang, front = remaining-counter overhang, back = folder label overhang.
 */
export const ZONE_MARGINS = { outerSideCm: 5.25, frontCm: 6.5, backCm: 2.5, deskEdgeCm: 1.0 };

/**
 * The plate CENTER is never farther than this DeskRoot-local z (the brief's ~50-60 cm working
 * distance beside the laptop). Clamps the zone's back limit; the front limit is unchanged.
 */
export const ZONE_BACK_LIMIT_Z = -60;

/**
 * Approximate CityAnchor-local placement of the HUD surfaces (the ui step owns the exact
 * layout in CodeCityPlateHudUI.layoutForPlate). Used only for occlusion estimates.
 * sideSign = -1 for citySide 'left', +1 for 'right' (overview button sits on the outer side).
 */
export function hudBoxesLocal(plateSideCm: number, sideSign: number): LocalBox[] {
  const h = plateSideCm / 2;
  const box = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number): LocalBox => ({
    min: new vec3(cx - sx / 2, cy - sy / 2, cz - sz / 2),
    max: new vec3(cx + sx / 2, cy + sy / 2, cz + sz / 2),
  });
  return [
    box(0, 1.6, h + 3.5, 9, 3.2, 0.4), // RemainingCounter
    box(sideSign * (h + 3), 2.0, h + 3, 4.5, 4.5, 0.5), // OverviewButton
    box(0, 13.5, -(h + 1.5), 11, 2.6, 0.4), // FolderLabel
  ];
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

export interface LayoutConfig {
  /** Square footprint of a changed building. Never below minChangedFootprintCm. */
  changedFootprintCm: number;
  minChangedFootprintCm: number;
  /** Nominal footprint of an unchanged building; shrinks toward minUnchangedFootprintCm when space is short. */
  unchangedFootprintCm: number;
  minUnchangedFootprintCm: number;
  /** Plate side search range. */
  minPlateSideCm: number;
  maxPlateSideCm: number;
  /** Building height range (normalized log of file size over the WHOLE snapshot). */
  minHeightCm: number;
  maxHeightCm: number;
  /** Unchanged buildings are this fraction of the log height. */
  unchangedHeightScale: number;
  /** Inner margin between plate edge and the district region. */
  plateMarginCm: number;
  /** Gap between neighbouring districts. */
  districtGapCm: number;
  /** Padding inside a district around its buildings. */
  districtPaddingCm: number;
  /** Gap between neighbouring buildings inside a district. */
  buildingGapCm: number;
}

export const DEFAULT_LAYOUT_CONFIG: LayoutConfig = {
  changedFootprintCm: 3.2,
  minChangedFootprintCm: 3.0,
  unchangedFootprintCm: 1.6,
  minUnchangedFootprintCm: 0.8,
  minPlateSideCm: 20,
  maxPlateSideCm: 35,
  minHeightCm: 1,
  maxHeightCm: 12,
  unchangedHeightScale: 0.6,
  plateMarginCm: 1.6,
  districtGapCm: 1.0,
  districtPaddingCm: 0.8,
  buildingGapCm: 0.5,
};

/** One file's building in a layout. Coordinates are City-local cm (== CityAnchor-local). */
export interface BuildingSlot {
  path: string;
  /** fileNameOf(path) */
  fileName: string;
  /** folderOf(path) */
  folder: string;
  status: FileStatus;
  /** status !== 'unchanged' */
  changed: boolean;
  additions: number;
  deletions: number;
  /** additions + deletions */
  churn: number;
  /** changed: ln(1+churn) / ln(1+maxChurn) over all changed files of the snapshot (0..1). unchanged: 0. */
  churnNorm: number;
  /** One-line last commit message ('' for unchanged). */
  lastCommit: string;
  /** Binary file (image, sound...): no line counts, so its marker uses a neutral mid intensity. */
  binary: boolean;
  sizeBytes: number;
  /** Footprint center (x, z). The building stands on LEVELS.groundY. */
  x: number;
  z: number;
  /** Square footprint side. */
  footprintCm: number;
  heightCm: number;
}

/** One district plate in a layout. Coordinates are City-local cm. */
export interface DistrictSlot {
  /** SceneObject name: districtName(folder) for folder districts, looseDistrictName(folder) for loose ones. */
  name: string;
  /** Folder district: its folder path ('src', 'src/components'). Loose district: the containing folder ('' = root). */
  folder: string;
  /** True for the loose-files district of the current folder. */
  loose: boolean;
  /** Folder districts are zoomable (pinch -> zoom one level); loose districts are not. */
  zoomable: boolean;
  /** Rect center. */
  x: number;
  z: number;
  /** Rect size along x / z (already inset by districtGapCm/2 on each side). */
  width: number;
  depth: number;
  /** Every file placed in this district (all descendants for a folder district). */
  filePaths: string[];
  /**
   * Depth of the building-free grab strip along the district's front (+z) edge, spanning its full
   * width. Zoomable districts: ~DISTRICT_HANDLE.depthCm (>= minDepthCm). Loose districts: 0.
   */
  handleDepthCm?: number;
}

export interface LayoutResult {
  /** Folder this layout shows; '' = whole repository. */
  folder: string;
  /** Plate side S. */
  plateSideCm: number;
  /** District region side = S - 2 * plateMarginCm (centered on the plate). */
  regionSideCm: number;
  districts: DistrictSlot[];
  /** Only the files inside `folder` (all files when folder = ''). */
  buildings: BuildingSlot[];
  /** Tallest building in this layout. */
  maxHeightCm: number;
  /** Footprints actually used at this level (smallest per kind; dense levels shrink below the nominal sizes). */
  changedFootprintCm: number;
  unchangedFootprintCm: number;
  /**
   * False when even the dense floors (changed 1.6 / unchanged 0.6 cm) overflowed at the max plate side and
   * overflowing districts were packed into fitted grids. Buildings never overlap either way.
   */
  fits: boolean;
}

// ---------------------------------------------------------------------------
// Desk / placement
// ---------------------------------------------------------------------------

/** Stand-in desk + laptop geometry, all in DeskRoot-local cm (DeskRoot = camera pose at start, yaw only). */
export interface DeskInfo {
  /** y of the desk top face (e.g. -45). */
  topY: number;
  /** Desk front edge z (toward the user, e.g. -30) and back edge z (e.g. -100). */
  frontZ: number;
  backZ: number;
  /** Desk left / right edge x (e.g. -70 / 70). */
  leftX: number;
  rightX: number;
  /** Laptop base footprint (e.g. x -15.5..15.5, z -62..-40). */
  laptopMinX: number;
  laptopMaxX: number;
  laptopMinZ: number;
  laptopMaxZ: number;
  /** LaptopScreen front-face corners, order [bottomLeft, bottomRight, topRight, topLeft]. */
  screenCornersLocal: vec3[];
}

/** Axis-aligned box in CityAnchor-local cm. */
export interface LocalBox {
  min: vec3;
  max: vec3;
}

// ---------------------------------------------------------------------------
// Test surface shapes (CodeCityMain.getState / getBuildingInfo)
// ---------------------------------------------------------------------------

export interface BuildingVisualInfo {
  changed: boolean;
  /** Changed, visible, and its Interactable is enabled. */
  interactive: boolean;
  /** Marker exists, is enabled, and the building is visible. */
  markerVisible: boolean;
  /** Building root enabled (inside the current zoomed folder) and city shown. */
  visible: boolean;
  /**
   * Rendered marker luminance = mean RGB of the primary (first) Stripe colour, 0..1; 0 for unchanged.
   * Text files: strictly increasing with churn (additions + deletions). Binary files: a fixed neutral
   * mid intensity, outside the churn ordering contract (they have no line counts).
   */
  brightness: number;
  heightCm: number;
  footprintCm: number;
}

export interface BuildingInfo extends BuildingVisualInfo {
  checked: boolean;
}

/** Where the city's data came from: the bundled snapshot or a live GitHub fetch swapped in before placement. */
export type DataSource = "snapshot" | "live";
/**
 * Live GitHub fetch outcome. off = toggle off; pending = in flight; ok = fetched and swapped in;
 * late = fetched after the plate was placed (bundled data kept); failed = any error (bundled data kept).
 */
export type LiveFetchStatus = "off" | "pending" | "ok" | "late" | "failed";

export interface CityStateSnapshot {
  phase: CityPhase;
  snapshotId: string;
  totalChanged: number;
  remaining: number;
  checkedPaths: string[];
  /** '' when no card is open (folded). */
  selectedPath: string;
  /** True while the info card is shown for selectedPath. */
  cardOpen: boolean;
  /** '' = whole city. */
  zoomedFolder: string;
  zoomDepth: number;
  plateSideCm: number;
  citySide: string;
  laptopScreenClear: boolean;
  dataSource: DataSource;
  liveFetchStatus: LiveFetchStatus;
}

// ---------------------------------------------------------------------------
// Asset paths (project-relative; documentation + payload reporting)
// ---------------------------------------------------------------------------

export const ASSET_PATHS = {
  sfx: {
    selectTick: "Assets/GeneratedSFX/SelectTick.wav",
    checkConfirm: "Assets/GeneratedSFX/CheckConfirm.wav",
    cityRise: "Assets/GeneratedSFX/CityRise.wav",
  },
  icons: {
    pending: "Assets/Icons/pending.png",
    verified: "Assets/Icons/verified.png",
    checkCircle: "Assets/Icons/check_circle.png",
    fullscreenExit: "Assets/Icons/fullscreen_exit.png",
    folder: "Assets/Icons/folder_open.png",
  },
  materials: {
    unlitOpaque: "Assets/Materials/CodeCityUnlitOpaque.mat",
    unlitTranslucent: "Assets/Materials/CodeCityUnlitTranslucent.mat",
  },
};
