/**
 * CodeCityLayout.ts — pure layout math for 코드 도시 (Code City).
 *
 * Owns:
 *   - Folder tree query: childFolders (direct child folders of a view folder).
 *   - Building heights: normalized ln(1+size) over the WHOLE snapshot (heights never change on zoom),
 *     unchanged files scaled by unchangedHeightScale, floor 0.6 cm.
 *   - Churn normalization: ln(1+churn) / ln(1+maxChurn) over all changed files.
 *   - City layout: plate side S search, squarified treemap (Bruls et al.) of the current folder's
 *     direct-child folder districts + one loose-files district, shelf-packed buildings per district.
 *
 * Coordinates are City-local cm: plate centered at the origin, +z toward the user (front), x left->right.
 *
 * Expects no @inputs (plain module, no @component).
 * Must not: touch the scene, hold mutable state, import any ScriptComponent.
 *
 * Exports: computeCityLayout, childFolders.
 *
 * size reason: one cohesive pure algorithm (metrics + grouping + treemap + shelf pack + footprint
 * search) that shares private types; splitting it would add a second shared-state module.
 */
import {
  BuildingSlot,
  DISTRICT_HANDLE,
  DistrictSlot,
  LayoutConfig,
  LayoutResult,
  districtName,
  fileNameOf,
  folderOf,
  isInFolder,
  looseDistrictName,
} from "./CodeCitySceneContracts";
import { RepoFile, RepoSnapshot } from "./CodeCity/Data/RepoSnapshot";

const EPS = 1e-6;
const MIN_BUILDING_HEIGHT_CM = 0.6;
const FOOTPRINT_STEP_CM = 0.1;
/** Small-district weight floors tried in order: weight >= (maxFp + 2*padding + gap)^2 * k. */
const WEIGHT_FLOOR_FACTORS = [2.5, 2, 3, 1.5, 4, 1];

interface FileMetrics {
  file: RepoFile;
  changed: boolean;
  churn: number;
  churnNorm: number;
  heightCm: number;
}

interface DistrictGroup {
  name: string;
  folder: string;
  loose: boolean;
  /** Building order: changed by churn desc, then unchanged by size desc (ties: path asc). */
  files: FileMetrics[];
}

interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

interface Placement {
  x: number;
  z: number;
  fp: number;
}

interface Candidate {
  plateSideCm: number;
  fpU: number;
  fpC: number;
  fits: boolean;
  districts: DistrictSlot[];
  placements: Map<string, Placement>;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Direct child folder paths of `folder` that contain files (anywhere below them), sorted asc. */
export function childFolders(snapshot: RepoSnapshot, folder: string): string[] {
  const seen: { [k: string]: boolean } = {};
  const out: string[] = [];
  for (let i = 0; i < snapshot.files.length; i++) {
    const child = childFolderOf(snapshot.files[i].path, folder);
    if (child !== null && !seen[child]) {
      seen[child] = true;
      out.push(child);
    }
  }
  out.sort(cmpStr);
  return out;
}

/**
 * Lays out the city for `folder` ('' = whole repository). With fixedPlateSideCm undefined the plate
 * side is searched minPlateSideCm..maxPlateSideCm at nominal footprints; otherwise (or when nothing
 * fits) the side is fixed and footprints shrink (unchanged first, then changed) until everything fits.
 */
export function computeCityLayout(
  snapshot: RepoSnapshot,
  folder: string,
  cfg: LayoutConfig,
  fixedPlateSideCm?: number
): LayoutResult {
  const metrics = computeMetrics(snapshot.files, cfg);
  const view: FileMetrics[] = [];
  for (let i = 0; i < metrics.length; i++) {
    if (isInFolder(metrics[i].file.path, folder)) {
      view.push(metrics[i]);
    }
  }
  const groups = groupDistricts(view, folder);
  const hasFixed = typeof fixedPlateSideCm === "number" && isFinite(fixedPlateSideCm);
  const nomC = Math.max(cfg.changedFootprintCm, cfg.minChangedFootprintCm);
  const nomU = Math.max(cfg.unchangedFootprintCm, cfg.minUnchangedFootprintCm);

  let chosen: Candidate | null = null;

  if (!hasFixed) {
    for (let k = 0; cfg.minPlateSideCm + k <= cfg.maxPlateSideCm + EPS; k++) {
      const c = evaluateCandidate(groups, cfg.minPlateSideCm + k, nomU, nomC, cfg, false);
      if (c.fits) {
        chosen = c;
        break;
      }
    }
  }

  if (chosen === null) {
    const side = hasFixed ? (fixedPlateSideCm as number) : cfg.maxPlateSideCm;
    const uSteps = descendingSteps(nomU, cfg.minUnchangedFootprintCm);
    for (let i = 0; i < uSteps.length && chosen === null; i++) {
      const c = evaluateCandidate(groups, side, uSteps[i], nomC, cfg, false);
      if (c.fits) {
        chosen = c;
      }
    }
    const minU = uSteps[uSteps.length - 1];
    const cSteps = descendingSteps(nomC, cfg.minChangedFootprintCm);
    for (let i = 0; i < cSteps.length && chosen === null; i++) {
      const c = evaluateCandidate(groups, side, minU, cSteps[i], cfg, false);
      if (c.fits) {
        chosen = c;
      }
    }
    if (chosen === null) {
      chosen = evaluateCandidate(groups, side, minU, cSteps[cSteps.length - 1], cfg, true);
      chosen.fits = false;
    }
  }

  const sortedView = view.slice().sort((a, b) => cmpStr(a.file.path, b.file.path));
  const buildings: BuildingSlot[] = [];
  let maxHeightCm = 0;
  for (let i = 0; i < sortedView.length; i++) {
    const m = sortedView[i];
    const f = m.file;
    const p = chosen.placements.get(f.path);
    const fp = p ? p.fp : m.changed ? chosen.fpC : chosen.fpU;
    buildings.push({
      path: f.path,
      fileName: fileNameOf(f.path),
      folder: folderOf(f.path),
      status: f.status,
      changed: m.changed,
      additions: f.additions,
      deletions: f.deletions,
      churn: m.churn,
      churnNorm: m.churnNorm,
      lastCommit: m.changed ? f.lastCommit || "" : "",
      sizeBytes: f.size,
      x: p ? p.x : 0,
      z: p ? p.z : 0,
      footprintCm: fp,
      heightCm: m.heightCm,
    });
    maxHeightCm = Math.max(maxHeightCm, m.heightCm);
  }

  return {
    folder: folder,
    plateSideCm: chosen.plateSideCm,
    regionSideCm: chosen.plateSideCm - 2 * cfg.plateMarginCm,
    districts: chosen.districts,
    buildings: buildings,
    maxHeightCm: maxHeightCm,
    changedFootprintCm: chosen.fpC,
    unchangedFootprintCm: chosen.fpU,
    fits: chosen.fits,
  };
}

// ---------------------------------------------------------------------------
// Metrics (snapshot-wide so heights are stable across zoom levels)
// ---------------------------------------------------------------------------

function computeMetrics(files: RepoFile[], cfg: LayoutConfig): FileMetrics[] {
  let minLog = Infinity;
  let maxLog = -Infinity;
  let maxChurn = 0;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const l = Math.log(1 + Math.max(0, f.size));
    minLog = Math.min(minLog, l);
    maxLog = Math.max(maxLog, l);
    if (f.status !== "unchanged") {
      maxChurn = Math.max(maxChurn, f.additions + f.deletions);
    }
  }
  const range = maxLog - minLog;
  const out: FileMetrics[] = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const changed = f.status !== "unchanged";
    const churn = f.additions + f.deletions;
    const norm = range > 0 ? (Math.log(1 + Math.max(0, f.size)) - minLog) / range : 1;
    let h = cfg.minHeightCm + (cfg.maxHeightCm - cfg.minHeightCm) * norm;
    if (!changed) {
      h *= cfg.unchangedHeightScale;
    }
    h = Math.max(h, MIN_BUILDING_HEIGHT_CM);
    let churnNorm = 0;
    if (changed) {
      churnNorm = maxChurn > 0 ? Math.log(1 + Math.max(0, churn)) / Math.log(1 + maxChurn) : 1;
    }
    out.push({ file: f, changed: changed, churn: churn, churnNorm: churnNorm, heightCm: h });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Folder grouping
// ---------------------------------------------------------------------------

/** Direct child folder of `folder` that contains `path`; null when the file is loose in `folder` or outside it. */
function childFolderOf(path: string, folder: string): string | null {
  if (!isInFolder(path, folder)) {
    return null;
  }
  const rel = folder === "" ? path : path.substring(folder.length + 1);
  const slash = rel.indexOf("/");
  if (slash < 0) {
    return null;
  }
  return (folder ? folder + "/" : "") + rel.substring(0, slash);
}

function groupDistricts(view: FileMetrics[], folder: string): DistrictGroup[] {
  const byChild = new Map<string, FileMetrics[]>();
  const loose: FileMetrics[] = [];
  for (let i = 0; i < view.length; i++) {
    const child = childFolderOf(view[i].file.path, folder);
    if (child === null) {
      loose.push(view[i]);
    } else {
      const list = byChild.get(child);
      if (list) {
        list.push(view[i]);
      } else {
        byChild.set(child, [view[i]]);
      }
    }
  }
  const keys: string[] = [];
  byChild.forEach((_v, k) => keys.push(k));
  keys.sort(cmpStr);
  const groups: DistrictGroup[] = [];
  for (let i = 0; i < keys.length; i++) {
    groups.push({
      name: districtName(keys[i]),
      folder: keys[i],
      loose: false,
      files: orderBuildings(byChild.get(keys[i]) as FileMetrics[]),
    });
  }
  if (loose.length > 0) {
    groups.push({ name: looseDistrictName(folder), folder: folder, loose: true, files: orderBuildings(loose) });
  }
  return groups;
}

function orderBuildings(list: FileMetrics[]): FileMetrics[] {
  return list.slice().sort((a, b) => {
    if (a.changed !== b.changed) {
      return a.changed ? -1 : 1;
    }
    const diff = a.changed ? b.churn - a.churn : b.file.size - a.file.size;
    return diff !== 0 ? diff : cmpStr(a.file.path, b.file.path);
  });
}

// ---------------------------------------------------------------------------
// Candidate evaluation: treemap + shelf packing
// ---------------------------------------------------------------------------

function districtWeight(g: DistrictGroup, fpU: number, fpC: number, cfg: LayoutConfig, floorK: number): number {
  let sum = 0;
  for (let i = 0; i < g.files.length; i++) {
    const s = (g.files[i].changed ? fpC : fpU) + cfg.buildingGapCm;
    sum += s * s;
  }
  const side = Math.sqrt(1.2 * sum) + 2 * cfg.districtPaddingCm + cfg.districtGapCm;
  let maxFp = 0;
  for (let i = 0; i < g.files.length; i++) {
    maxFp = Math.max(maxFp, g.files[i].changed ? fpC : fpU);
  }
  const minDim = maxFp + 2 * cfg.districtPaddingCm + cfg.districtGapCm;
  // Zoomable districts also need the front grab strip (it replaces the front padding).
  const extra = g.loose ? 0 : Math.max(0, frontReserve(cfg) - cfg.districtPaddingCm);
  return Math.max(side * (side + extra), minDim * (minDim + extra) * floorK);
}

/** Front (+z) band of a zoomable district kept free of buildings: grab strip + clearance. */
function frontReserve(cfg: LayoutConfig): number {
  return Math.max(cfg.districtPaddingCm, DISTRICT_HANDLE.depthCm + DISTRICT_HANDLE.buildingGapCm);
}

/**
 * Tries the treemap with several small-district weight floors and returns the first that fits
 * (a thin end-of-row strip for a one-file district is what usually forces a larger plate).
 */
function evaluateCandidate(
  groups: DistrictGroup[],
  plateSideCm: number,
  fpU: number,
  fpC: number,
  cfg: LayoutConfig,
  clampOverflow: boolean
): Candidate {
  let first: Candidate | null = null;
  for (let i = 0; i < WEIGHT_FLOOR_FACTORS.length; i++) {
    const c = evaluateOnce(groups, plateSideCm, fpU, fpC, cfg, clampOverflow, WEIGHT_FLOOR_FACTORS[i]);
    if (c.fits) {
      return c;
    }
    if (first === null) {
      first = c;
    }
  }
  return first as Candidate;
}

function evaluateOnce(
  groups: DistrictGroup[],
  plateSideCm: number,
  fpU: number,
  fpC: number,
  cfg: LayoutConfig,
  clampOverflow: boolean,
  floorK: number
): Candidate {
  const region = plateSideCm - 2 * cfg.plateMarginCm;
  const half = Math.max(0, region) / 2;
  const weighted = groups.map((g) => ({ g: g, w: districtWeight(g, fpU, fpC, cfg, floorK) }));
  weighted.sort((a, b) => (b.w !== a.w ? b.w - a.w : cmpStr(a.g.name, b.g.name)));

  let total = 0;
  for (let i = 0; i < weighted.length; i++) {
    total += weighted[i].w;
  }
  const scale = total > 0 ? (4 * half * half) / total : 0;
  const rects = squarify(
    weighted.map((e) => e.w * scale),
    { x0: -half, z0: -half, x1: half, z1: half }
  );

  const districts: DistrictSlot[] = [];
  const placements = new Map<string, Placement>();
  let fits = region > EPS || groups.length === 0;
  const inset = cfg.districtGapCm / 2;
  const pad = cfg.districtPaddingCm;
  const gap = cfg.buildingGapCm;

  for (let d = 0; d < weighted.length; d++) {
    const g = weighted[d].g;
    const r = rects[d];
    const width = Math.max(0, r.x1 - r.x0 - 2 * inset);
    const depth = Math.max(0, r.z1 - r.z0 - 2 * inset);
    const cx = (r.x0 + r.x1) / 2;
    const cz = (r.z0 + r.z1) / 2;
    const zoomable = !g.loose;
    const frontEdge = cz + depth / 2;
    const slot: DistrictSlot = {
      name: g.name,
      folder: g.folder,
      loose: g.loose,
      zoomable: zoomable,
      x: cx,
      z: cz,
      width: width,
      depth: depth,
      filePaths: g.files.map((m) => m.file.path).sort(cmpStr),
      handleDepthCm: 0,
    };
    districts.push(slot);

    const minX = cx - width / 2 + pad;
    const maxX = cx + width / 2 - pad;
    const minZ = cz - depth / 2 + pad;
    // Zoomable: buildings are packed only BEHIND the front grab strip (rows start at maxZ, go -z).
    const maxZ = frontEdge - (zoomable ? frontReserve(cfg) : pad);
    let frontClear = depth;
    let rowTop = maxZ;
    let cursorX = minX;
    let rowDepth = 0;
    let rowCount = 0;
    for (let i = 0; i < g.files.length; i++) {
      const m = g.files[i];
      const fp = m.changed ? fpC : fpU;
      if (rowCount > 0 && cursorX + fp > maxX + EPS) {
        rowTop -= rowDepth + gap;
        cursorX = minX;
        rowDepth = 0;
        rowCount = 0;
      }
      let x = cursorX + fp / 2;
      let z = rowTop - fp / 2;
      const inside =
        x - fp / 2 >= minX - EPS &&
        x + fp / 2 <= maxX + EPS &&
        z - fp / 2 >= minZ - EPS &&
        z + fp / 2 <= maxZ + EPS;
      if (!inside) {
        fits = false;
        if (clampOverflow) {
          x = clampAxis(x, fp, minX, maxX);
          z = clampAxis(z, fp, minZ, maxZ);
          if (zoomable) {
            // A too-shallow district centers the footprint; never let it eat the strip's floor.
            z = Math.min(z, frontEdge - DISTRICT_HANDLE.minDepthCm - fp / 2);
          }
        }
      }
      frontClear = Math.min(frontClear, frontEdge - (z + fp / 2));
      placements.set(m.file.path, { x: x, z: z, fp: fp });
      cursorX += fp + gap;
      rowDepth = Math.max(rowDepth, fp);
      rowCount++;
    }
    if (zoomable) {
      slot.handleDepthCm = Math.max(0, Math.min(DISTRICT_HANDLE.depthCm, depth, frontClear));
    }
  }

  return { plateSideCm: plateSideCm, fpU: fpU, fpC: fpC, fits: fits, districts: districts, placements: placements };
}

/** Keeps a footprint of side fp inside [lo, hi]; centers it when the span is smaller than fp. */
function clampAxis(c: number, fp: number, lo: number, hi: number): number {
  if (hi - lo >= fp) {
    return Math.min(Math.max(c, lo + fp / 2), hi - fp / 2);
  }
  return (lo + hi) / 2;
}

/**
 * Squarified treemap (Bruls, Huizing, van Wijk 2000). `areas` must be sorted desc and sum to the
 * rect area. Rows are laid along the shorter side: a column at min x when the free rect is wide,
 * a strip at min z (back) when it is deep. The last row snaps to the remaining rect (no float drift).
 */
function squarify(areas: number[], rect: Rect): Rect[] {
  const out: Rect[] = [];
  let x0 = rect.x0;
  let z0 = rect.z0;
  const x1 = rect.x1;
  const z1 = rect.z1;
  let i = 0;
  while (i < areas.length) {
    const w = x1 - x0;
    const d = z1 - z0;
    const side = Math.min(w, d);
    let end = i + 1;
    let rowSum = areas[i];
    let best = worstRatio(areas[i], areas[i], rowSum, side);
    while (end < areas.length) {
      const nextSum = rowSum + areas[end];
      const next = worstRatio(areas[i], areas[end], nextSum, side);
      if (next > best) {
        break;
      }
      best = next;
      rowSum = nextSum;
      end++;
    }
    const last = end >= areas.length;
    const count = end - i;
    if (w >= d) {
      const colW = last ? w : d > 0 ? rowSum / d : 0;
      let z = z0;
      for (let k = i; k < end; k++) {
        const h = k === end - 1 ? z1 - z : rowSum > 0 ? (d * areas[k]) / rowSum : d / count;
        out.push({ x0: x0, z0: z, x1: x0 + colW, z1: z + h });
        z += h;
      }
      x0 += colW;
    } else {
      const rowD = last ? d : w > 0 ? rowSum / w : 0;
      let x = x0;
      for (let k = i; k < end; k++) {
        const wk = k === end - 1 ? x1 - x : rowSum > 0 ? (w * areas[k]) / rowSum : w / count;
        out.push({ x0: x, z0: z0, x1: x + wk, z1: z0 + rowD });
        x += wk;
      }
      z0 += rowD;
    }
    i = end;
  }
  return out;
}

/** Worst aspect ratio of a row with largest area rMax, smallest rMin, total s, laid along `side`. */
function worstRatio(rMax: number, rMin: number, s: number, side: number): number {
  if (side <= 0 || s <= 0 || rMin <= 0) {
    return Infinity;
  }
  const side2 = side * side;
  const s2 = s * s;
  return Math.max((side2 * rMax) / s2, s2 / (side2 * rMin));
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/** from, from-0.1, ... down to `to` inclusive (rounded to avoid drift). Never below `to`. */
function descendingSteps(from: number, to: number): number[] {
  const start = Math.max(from, to);
  const out: number[] = [];
  for (let k = 0; ; k++) {
    const v = Math.round((start - FOOTPRINT_STEP_CM * k) * 1e6) / 1e6;
    if (v < to - EPS) {
      break;
    }
    out.push(v);
  }
  if (out.length === 0 || out[out.length - 1] > to + EPS) {
    out.push(to);
  }
  return out;
}

function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
