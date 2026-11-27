/**
 * CodeCityGeometry — plain module (not a component).
 *
 * Owns:
 *  - the shared unit-cube RenderMesh (half-extent 0.5, centered at origin, built once)
 *  - a material cache cloned from the two authored base Unlit materials (opaque / translucent)
 *  - box / group / collider helpers and small color utilities
 *
 * Must not hold scene state beyond these caches.
 */

let opaqueBaseMat: Material = null;
let translucentBaseMat: Material = null;
let unitCubeMesh: RenderMesh = null;
let materialCache: { [key: string]: Material } = {};
let warnedNotReady = false;

const MIN_SCALE = 0.001;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function round2(v: number): number {
  return Math.round(clamp01(v) * 100) / 100;
}

function safeSize(size: vec3): vec3 {
  return new vec3(Math.max(MIN_SCALE, size.x), Math.max(MIN_SCALE, size.y), Math.max(MIN_SCALE, size.z));
}

export function initGeometry(opaqueBase: Material, translucentBase: Material): void {
  opaqueBaseMat = opaqueBase;
  translucentBaseMat = translucentBase;
  materialCache = {};
  warnedNotReady = false;
}

export function isGeometryReady(): boolean {
  return !isNull(opaqueBaseMat) && !isNull(translucentBaseMat);
}

export function getUnitCubeMesh(): RenderMesh {
  if (unitCubeMesh) {
    return unitCubeMesh;
  }
  const builder = new MeshBuilder([
    { name: "position", components: 3 },
    { name: "normal", components: 3, normalized: true },
    { name: "texture0", components: 2 },
  ]);
  builder.topology = MeshTopology.Triangles;
  builder.indexType = MeshIndexType.UInt16;

  const h = 0.5;
  const x0 = -h, x1 = h, y0 = -h, y1 = h, z0 = -h, z1 = h;
  const verts: number[] = [];
  const indices: number[] = [];
  let vi = 0;

  const face = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
    n: [number, number, number]
  ) => {
    verts.push(
      ...p0, ...n, 0, 0,
      ...p1, ...n, 1, 0,
      ...p2, ...n, 1, 1,
      ...p3, ...n, 0, 1
    );
    // CCW from outside: p0 -> p1 -> p2 -> p3
    indices.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3);
    vi += 4;
  };

  face([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [1, 0, 0]); // +X
  face([x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0], [-1, 0, 0]); // -X
  face([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [0, 1, 0]); // +Y
  face([x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [0, -1, 0]); // -Y
  face([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]); // +Z
  face([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]); // -Z

  builder.appendVerticesInterleaved(verts);
  builder.appendIndices(indices);
  builder.updateMesh();
  unitCubeMesh = builder.getMesh();
  return unitCubeMesh;
}

export function getMaterial(color: vec4, translucent: boolean): Material {
  if (!isGeometryReady()) {
    if (!warnedNotReady) {
      warnedNotReady = true;
      print("CodeCityGeometry: base materials not set — call initGeometry");
    }
    return null as any;
  }
  const r = round2(color.x), g = round2(color.y), b = round2(color.z), a = round2(color.w);
  const key = (translucent ? "T" : "O") + r + "," + g + "," + b + "," + a;
  const cached = materialCache[key];
  if (cached && !isNull(cached)) {
    return cached;
  }
  const mat = (translucent ? translucentBaseMat : opaqueBaseMat).clone();
  mat.mainPass.baseColor = new vec4(r, g, b, a);
  materialCache[key] = mat;
  return mat;
}

export function makeGroup(parent: SceneObject, name: string, localPos: vec3): SceneObject {
  const obj = global.scene.createSceneObject(name);
  if (parent && !isNull(parent)) {
    obj.setParent(parent);
  }
  const t = obj.getTransform();
  t.setLocalPosition(localPos);
  t.setLocalRotation(quat.quatIdentity());
  t.setLocalScale(vec3.one());
  return obj;
}

export function makeBox(parent: SceneObject, name: string, center: vec3, size: vec3, color: vec4, translucent: boolean): SceneObject {
  const obj = makeGroup(parent, name, center);
  obj.getTransform().setLocalScale(safeSize(size));
  const rmv = obj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual;
  rmv.mesh = getUnitCubeMesh();
  const mat = getMaterial(color, translucent);
  if (mat) {
    rmv.mainMaterial = mat;
  }
  return obj;
}

export function setBoxColor(box: SceneObject, color: vec4, translucent: boolean): void {
  if (!box || isNull(box)) {
    return;
  }
  const rmv = box.getComponent("Component.RenderMeshVisual") as RenderMeshVisual;
  if (!rmv) {
    return;
  }
  const mat = getMaterial(color, translucent);
  if (mat) {
    rmv.mainMaterial = mat;
  }
}

export function setBoxTransform(box: SceneObject, center: vec3, size: vec3): void {
  const t = box.getTransform();
  t.setLocalPosition(center);
  t.setLocalScale(safeSize(size));
}

export function addBoxCollider(obj: SceneObject, sizeLocal: vec3): ColliderComponent {
  const c = obj.createComponent("Physics.ColliderComponent") as ColliderComponent;
  c.fitVisual = false;
  const shape = Shape.createBoxShape();
  shape.size = sizeLocal;
  c.shape = shape;
  return c;
}

export function setColliderSize(collider: ColliderComponent, sizeLocal: vec3): void {
  const shape = Shape.createBoxShape();
  shape.size = sizeLocal;
  collider.shape = shape;
}

export function scaleRgb(color: vec4, k: number): vec4 {
  return new vec4(clamp01(color.x * k), clamp01(color.y * k), clamp01(color.z * k), color.w);
}

export function lerpColor(a: vec4, b: vec4, t: number): vec4 {
  const u = clamp01(t);
  return new vec4(
    a.x + (b.x - a.x) * u,
    a.y + (b.y - a.y) * u,
    a.z + (b.z - a.z) * u,
    a.w + (b.w - a.w) * u
  );
}
