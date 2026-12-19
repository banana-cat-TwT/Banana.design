/* ------------------------------------------------------------------
   场景几何与布局引擎 · 灰盒 → 模块化道具 → 地形散布
   全部由 SEED + 参数确定：同一输入重跑，布局、道具与锚点完全一致。
   真实替换点：布局求解 / 资产库摆放（provider.layoutScene / kitbashScene / scatterScene）
------------------------------------------------------------------ */
import { hexToRgb, mix, shade } from '../../character/data/colors.js';
import { createRng } from '../../../shared/mock/deterministic.js';
import { paletteFor, surfaceFor, TYPE_META, DENSITY_META, FX_TINT } from '../data/palette.js';

const TAU = Math.PI * 2;

/* ------------------------------ 网格构建器 ------------------------------ */
function createBuilder() {
  return {
    positions: [], normals: [], colors: [], indices: [], parts: [], current: null
  };
}

function beginPart(b, meta) {
  b.current = { ...meta, vertexStart: b.positions.length / 3, indexStart: b.indices.length };
}

function endPart(b) {
  const c = b.current;
  if (!c) return;
  const vertexCount = b.positions.length / 3 - c.vertexStart;
  if (!vertexCount) {
    b.current = null;
    return;
  }
  b.parts.push({
    id: c.id,
    kind: c.kind || c.id,
    label: c.label || c.id,
    module: c.module || c.kind || c.id,
    vertexStart: c.vertexStart,
    vertexCount,
    tris: (b.indices.length - c.indexStart) / 3,
    emissive: !!c.emissive
  });
  b.current = null;
}

function pushVertex(b, p, n, colorHex) {
  const c = hexToRgb(colorHex);
  b.positions.push(p[0], p[1], p[2]);
  b.normals.push(n[0], n[1], n[2]);
  b.colors.push(c.r / 255, c.g / 255, c.b / 255);
}

function addQuad(b, p0, p1, p2, p3, n, color) {
  const base = b.positions.length / 3;
  pushVertex(b, p0, n, color);
  pushVertex(b, p1, n, color);
  pushVertex(b, p2, n, color);
  pushVertex(b, p3, n, color);
  b.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

function addTri(b, p0, p1, p2, n, color) {
  const base = b.positions.length / 3;
  pushVertex(b, p0, n, color);
  pushVertex(b, p1, n, color);
  pushVertex(b, p2, n, color);
  b.indices.push(base, base + 1, base + 2);
}

function rotXZ(x, z, a) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [x * c - z * s, x * s + z * c];
}

/* 长方体：y 为底面高度，rotY 绕 Y 轴旋转 */
function addBox(b, { x = 0, y = 0, z = 0, w = 1, h = 1, d = 1, rotY = 0, color }) {
  const hw = w / 2;
  const hd = d / 2;
  const cy = y + h / 2;
  const signs = [
    [-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1],
    [-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]
  ];
  const pts = signs.map(([sx, sy, sz]) => {
    const [rx, rz] = rotXZ(sx * hw, sz * hd, rotY);
    return [x + rx, cy + sy * (h / 2), z + rz];
  });
  const face = (ids, n) => {
    const [nx, nz] = rotXZ(n[0], n[2], rotY);
    const nn = [nx, n[1], nz];
    addQuad(b, pts[ids[0]], pts[ids[1]], pts[ids[2]], pts[ids[3]], nn, color);
  };
  face([4, 5, 6, 7], [0, 1, 0]);
  face([0, 3, 2, 1], [0, -1, 0]);
  face([3, 2, 6, 7], [0, 0, 1]);
  face([1, 0, 4, 5], [0, 0, -1]);
  face([2, 1, 5, 6], [1, 0, 0]);
  face([0, 3, 7, 4], [-1, 0, 0]);
}

/* 圆柱：y 为底面高度，r1 = 0 时退化为圆锥 */
function addCylinder(b, { x = 0, y = 0, z = 0, r0 = 0.3, r1 = 0.3, h = 1, seg = 10, color, capTop = true }) {
  const rowA = [];
  const rowB = [];
  for (let i = 0; i < seg; i++) {
    const th = (TAU * i) / seg;
    const cx = Math.cos(th);
    const cz = Math.sin(th);
    const nA = [cx, (r0 - r1) / Math.max(h, 1e-3), cz];
    const nB = [cx, (r0 - r1) / Math.max(h, 1e-3), cz];
    rowA.push({ p: [x + cx * r0, y, z + cz * r0], n: nA });
    rowB.push({ p: [x + cx * r1, y + h, z + cz * r1], n: nB });
  }
  for (let i = 0; i < seg; i++) {
    const j = (i + 1) % seg;
    addQuad(b, rowA[i].p, rowA[j].p, rowB[j].p, rowB[i].p, rowA[i].n, color);
  }
  if (capTop && r1 > 0) {
    const center = [x, y + h, z];
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg;
      addTri(b, center, rowB[i].p, rowB[j].p, [0, 1, 0], color);
    }
  }
}

/* 椭球：可压扁，用于树冠 / 岩石 / 灌木 */
function addEllipsoid(b, { x = 0, y = 0, z = 0, rx = 1, ry = 1, rz = 1, seg = 9, rings = 6, color, phiStart = 0.03, phiEnd = Math.PI * 0.97 }) {
  const rows = [];
  for (let i = 0; i <= rings; i++) {
    const phi = phiStart + ((phiEnd - phiStart) * i) / rings;
    const row = [];
    for (let j = 0; j < seg; j++) {
      const th = (TAU * j) / seg;
      const sp = Math.sin(phi);
      const p = [x + rx * sp * Math.cos(th), y + ry * Math.cos(phi), z + rz * sp * Math.sin(th)];
      const n = [sp * Math.cos(th), Math.cos(phi), sp * Math.sin(th)];
      row.push({ p, n });
    }
    rows.push(row);
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < seg; j++) {
      const k = (j + 1) % seg;
      addQuad(b, rows[i][j].p, rows[i][k].p, rows[i + 1][k].p, rows[i + 1][j].p, rows[i][j].n, color);
    }
  }
}

/* ------------------------------ 地形 ------------------------------ */
/* 户外 / 夜景的地形高度：中心 4 m 内压平，角色与主道具落在 y=0 */
export function terrainAt(spec, x, z) {
  if (spec.type === 'indoor') return 0;
  const amp = Math.max(0, Number(spec.heightM) || 3.2) * 0.26;
  const r = Math.hypot(x, z);
  const flat = Math.min(1, Math.max(0, (r - 2.2) / 4.5));
  const wave = Math.sin(x * 0.28 + 1.7) * Math.cos(z * 0.22 - 0.6)
    + 0.45 * Math.sin((x + z) * 0.16 + 2.1);
  return Number((amp * (wave / 1.45) * flat).toFixed(3));
}

function addTerrain(b, { spec, half, color, altColor, rng }) {
  const cells = 10;
  const step = (half * 2) / cells;
  for (let i = 0; i < cells; i++) {
    for (let j = 0; j < cells; j++) {
      const x0 = -half + i * step;
      const z0 = -half + j * step;
      const x1 = x0 + step;
      const z1 = z0 + step;
      const p00 = [x0, terrainAt(spec, x0, z0), z0];
      const p10 = [x1, terrainAt(spec, x1, z0), z0];
      const p11 = [x1, terrainAt(spec, x1, z1), z1];
      const p01 = [x0, terrainAt(spec, x0, z1), z1];
      const cellColor = mix(color, altColor, rng.range(0, 1));
      addQuad(b, p00, p10, p11, p01, [0, 1, 0], cellColor);
    }
  }
}

/* ------------------------------ 道具定义 ------------------------------ */
const PROP_DEFS = {
  table: { label: '工作台', radius: 0.85, module: 'furn_table' },
  chair: { label: '椅子', radius: 0.42, module: 'furn_chair' },
  shelf: { label: '置物架', radius: 0.7, module: 'furn_shelf' },
  chest: { label: '木箱柜', radius: 0.6, module: 'furn_chest' },
  barrel: { label: '木桶', radius: 0.42, module: 'prop_barrel' },
  crate: { label: '板材箱', radius: 0.55, module: 'prop_crate' },
  rug: { label: '地毯', radius: 1.0, module: 'deco_rug' },
  pillar: { label: '结构柱', radius: 0.4, module: 'arch_pillar' },
  lantern: { label: '灯柱', radius: 0.3, module: 'light_lantern' },
  tree: { label: '树', radius: 1.1, module: 'veg_tree' },
  bush: { label: '灌木', radius: 0.55, module: 'veg_bush' },
  rock: { label: '岩石', radius: 0.8, module: 'rock_boulder' },
  fence: { label: '木栅栏', radius: 0.9, module: 'prop_fence' },
  ruin: { label: '断墙', radius: 1.2, module: 'arch_ruin' },
  hearth: { label: '火盆', radius: 0.55, module: 'prop_hearth' },
  plinth: { label: '展示台', radius: 0.5, module: 'prop_plinth' }
};

const INDOOR_KINDS = ['table', 'chair', 'shelf', 'chest', 'barrel', 'crate', 'rug', 'pillar', 'lantern'];
const OUTDOOR_KINDS = ['tree', 'rock', 'crate', 'fence', 'lantern', 'bush', 'ruin'];

function drawProp(b, kind, env) {
  const { x, y, z, rotY, rng, surface, tint, spec } = env;
  const scaleJitter = () => rng.range(0.9, 1.14);
  const wood = shade(surface.trim, rng.range(-0.06, 0.08));
  const metal = surface.metal;
  switch (kind) {
    case 'table': {
      const w = 1.15 * scaleJitter();
      const d = 0.78 * scaleJitter();
      addBox(b, { x, y: y + 0.68, z, w, h: 0.08, d, rotY, color: wood });
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sz]) => {
        const [ox, oz] = rotXZ(sx * (w / 2 - 0.09), sz * (d / 2 - 0.09), rotY);
        addBox(b, { x: x + ox, y, z: z + oz, w: 0.07, h: 0.68, d: 0.07, rotY, color: shade(wood, -0.1) });
      });
      break;
    }
    case 'chair': {
      addBox(b, { x, y: y + 0.4, z, w: 0.46, h: 0.06, d: 0.46, rotY, color: shade(wood, 0.04) });
      const [bx, bz] = rotXZ(0, -0.2, rotY);
      addBox(b, { x: x + bx, y: y + 0.46, z: z + bz, w: 0.46, h: 0.44, d: 0.06, rotY, color: shade(wood, 0.02) });
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sz]) => {
        const [ox, oz] = rotXZ(sx * 0.19, sz * 0.19, rotY);
        addBox(b, { x: x + ox, y, z: z + oz, w: 0.05, h: 0.4, d: 0.05, rotY, color: shade(wood, -0.12) });
      });
      break;
    }
    case 'shelf': {
      addBox(b, { x, y, z, w: 0.9, h: 1.7, d: 0.34, rotY, color: shade(wood, -0.06) });
      [0.5, 0.95, 1.4].forEach((hy) => {
        addBox(b, { x, y: y + hy, z, w: 0.86, h: 0.04, d: 0.36, rotY, color: shade(wood, 0.12) });
      });
      break;
    }
    case 'chest': {
      addBox(b, { x, y, z, w: 0.9, h: 0.52, d: 0.56, rotY, color: shade(wood, 0.02) });
      addBox(b, { x, y: y + 0.52, z, w: 0.94, h: 0.08, d: 0.6, rotY, color: shade(wood, -0.14) });
      addBox(b, { x, y: y + 0.16, z, w: 0.92, h: 0.05, d: 0.58, rotY, color: metal });
      break;
    }
    case 'barrel': {
      addCylinder(b, { x, y, z, r0: 0.3, r1: 0.34, h: 0.82, seg: 10, color: shade(wood, 0.06) });
      addCylinder(b, { x, y: y + 0.14, z, r0: 0.33, r1: 0.33, h: 0.05, seg: 10, color: metal, capTop: false });
      addCylinder(b, { x, y: y + 0.62, z, r0: 0.35, r1: 0.35, h: 0.05, seg: 10, color: metal, capTop: false });
      break;
    }
    case 'crate': {
      const s = 0.62 * scaleJitter();
      addBox(b, { x, y, z, w: s, h: s, d: s, rotY, color: shade(wood, 0.04) });
      addBox(b, { x, y: y + s * 0.42, z, w: s * 1.03, h: s * 0.14, d: s * 1.03, rotY, color: tint.accent });
      break;
    }
    case 'rug': {
      addBox(b, { x, y: y + 0.005, z, w: 1.8 * scaleJitter(), h: 0.02, d: 1.2 * scaleJitter(), rotY, color: tint.cloth });
      break;
    }
    case 'pillar': {
      const hh = Math.max(2.2, (Number(spec.heightM) || 3.2) - 0.2);
      addCylinder(b, { x, y, z, r0: 0.28, r1: 0.24, h: hh, seg: 10, color: shade(surface.wall, -0.08) });
      addBox(b, { x, y, z, w: 0.72, h: 0.12, d: 0.72, rotY, color: shade(surface.trim, 0.05) });
      break;
    }
    case 'lantern': {
      addCylinder(b, { x, y, z, r0: 0.07, r1: 0.05, h: 2.1, seg: 8, color: metal });
      addBox(b, { x, y: y + 2.1, z, w: 0.26, h: 0.3, d: 0.26, rotY, color: shade(surface.window, -0.04) });
      addBox(b, { x, y: y + 2.4, z, w: 0.34, h: 0.06, d: 0.34, rotY, color: shade(metal, -0.1) });
      break;
    }
    case 'tree': {
      const hh = rng.range(2.4, 4.0);
      addCylinder(b, { x, y, z, r0: 0.17, r1: 0.11, h: hh * 0.62, seg: 8, color: shade(surface.trim, -0.12) });
      const crown = shade(surface.foliage, rng.range(-0.1, 0.12));
      addEllipsoid(b, {
        x, y: y + hh * 0.62, z, rx: hh * 0.34, ry: hh * 0.3, rz: hh * 0.34,
        seg: 8, rings: 5, color: crown
      });
      addEllipsoid(b, {
        x: x + rng.jitter(0.4), y: y + hh * 0.82, z: z + rng.jitter(0.4),
        rx: hh * 0.22, ry: hh * 0.2, rz: hh * 0.22, seg: 7, rings: 4,
        color: shade(crown, 0.08)
      });
      break;
    }
    case 'bush': {
      const r = rng.range(0.35, 0.55);
      addEllipsoid(b, { x, y: y + r * 0.8, z, rx: r, ry: r * 0.75, rz: r, seg: 7, rings: 4, color: surface.foliage });
      addEllipsoid(b, {
        x: x + rng.jitter(0.3), y: y + r * 0.5, z: z + rng.jitter(0.3),
        rx: r * 0.7, ry: r * 0.55, rz: r * 0.7, seg: 6, rings: 4,
        color: shade(surface.foliage, -0.1)
      });
      break;
    }
    case 'rock': {
      const r = rng.range(0.4, 0.8);
      addEllipsoid(b, {
        x, y: y + r * 0.45, z, rx: r, ry: r * 0.62, rz: r * 0.86,
        seg: 7, rings: 4, color: shade(surface.rock, rng.range(-0.1, 0.12))
      });
      addEllipsoid(b, {
        x: x + rng.jitter(0.3), y: y + r * 0.2, z: z + rng.jitter(0.3),
        rx: r * 0.5, ry: r * 0.36, rz: r * 0.44, seg: 6, rings: 3,
        color: shade(surface.rock, -0.08)
      });
      break;
    }
    case 'fence': {
      const w = 1.6;
      [[-w / 2, 0], [w / 2, 0]].forEach(([ox]) => {
        const [px, pz] = rotXZ(ox, 0, rotY);
        addBox(b, { x: x + px, y, z: z + pz, w: 0.09, h: 0.95, d: 0.09, rotY, color: shade(wood, -0.06) });
      });
      [0.42, 0.76].forEach((hy) => {
        addBox(b, { x, y: y + hy, z, w, h: 0.07, d: 0.05, rotY, color: shade(wood, 0.08) });
      });
      break;
    }
    case 'ruin': {
      const hh = rng.range(1.2, 2.1);
      addBox(b, { x, y, z, w: 1.9, h: hh, d: 0.32, rotY, color: shade(surface.wall, -0.04) });
      const [ox, oz] = rotXZ(0.6, 0.5, rotY);
      addEllipsoid(b, { x: x + ox, y: y + 0.2, z: z + oz, rx: 0.4, ry: 0.26, rz: 0.34, seg: 6, rings: 3, color: shade(surface.rock, -0.06) });
      break;
    }
    case 'hearth': {
      addCylinder(b, { x, y, z, r0: 0.42, r1: 0.5, h: 0.26, seg: 12, color: metal });
      addCylinder(b, { x, y: y + 0.26, z, r0: 0.36, r1: 0.36, h: 0.06, seg: 12, color: '#2b2118', capTop: false });
      [0, 2.1, 4.2].forEach((a) => {
        const [ox, oz] = rotXZ(0.3, 0, a);
        addBox(b, { x: x + ox, y: y + 0.28, z: z + oz, w: 0.52, h: 0.08, d: 0.08, rotY: a, color: shade(surface.trim, -0.1) });
      });
      break;
    }
    case 'plinth': {
      addBox(b, { x, y, z, w: 0.7, h: 0.5, d: 0.7, rotY, color: shade(surface.wall, -0.06) });
      addBox(b, { x, y: y + 0.5, z, w: 0.82, h: 0.07, d: 0.82, rotY, color: shade(surface.trim, 0.04) });
      const [ox, oz] = rotXZ(0, 0, rotY);
      addBox(b, { x: x + ox, y: y + 0.58, z: z + oz, w: 0.4, h: 0.4, d: 0.4, rotY: rotY + 0.4, color: tint.accent });
      break;
    }
    case 'grass': {
      const r = rng.range(0.1, 0.18);
      addCylinder(b, { x, y, z, r0: r, r1: 0, h: rng.range(0.2, 0.4), seg: 4, color: shade(surface.grass, rng.range(-0.1, 0.14)) });
      break;
    }
    default:
      break;
  }
}

/* ------------------------------ 摆放求解 ------------------------------ */
function densityCount(spec) {
  const base = (DENSITY_META[spec.density] || DENSITY_META.standard).count;
  const areaFactor = Math.min(1.9, Math.max(0.7, Number(spec.scaleM) / 16));
  const typeBoost = spec.type === 'indoor' ? 1.15 : 1.25;
  return Math.round(base * areaFactor * typeBoost);
}

function placeProps({ spec, seed, count, reserved = [] }) {
  const rng = createRng(seed, 'place');
  const kinds = spec.type === 'indoor' ? INDOOR_KINDS : OUTDOOR_KINDS;
  const half = Math.max(3, Number(spec.scaleM) / 2 - 0.9);
  const placed = [];
  let guard = 0;
  while (placed.length < count && guard < count * 60) {
    guard += 1;
    const kind = rng.pick(kinds);
    const def = PROP_DEFS[kind];
    const radius = def.radius * rng.range(0.9, 1.2);
    const r = rng.range(1.7 + radius, Math.max(2.2 + radius, half));
    const a = rng.range(0, TAU);
    const x = Number((Math.cos(a) * r).toFixed(3));
    const z = Number((Math.sin(a) * r).toFixed(3));
    // 角色锚点留出 1.45 m 通行空间
    if (Math.hypot(x, z) - radius < 1.45) continue;
    // 主道具台 / 特效支点是固定锚点，随机道具必须绕开
    if (reserved.some((spot) => Math.hypot(spot.x - x, spot.z - z) < spot.radius + radius + 0.3)) continue;
    const clash = placed.some((p) => Math.hypot(p.x - x, p.z - z) < p.radius + radius + 0.28);
    if (clash) continue;
    placed.push({
      id: `${kind}_${placed.length + 1}`,
      kind,
      label: def.label,
      module: def.module,
      x,
      z,
      y: terrainAt(spec, x, z),
      radius: Number(radius.toFixed(2)),
      rotY: Number(rng.range(0, TAU).toFixed(3))
    });
  }
  return placed;
}

/* ------------------------------ 场景装配 ------------------------------ */
/**
 * 生成环境网格与摆放结果
 * @param {object} opts { spec, seed, stage: 'greybox'|'kit'|'scatter', upstream }
 */
export function buildEnvironment({ spec, seed, stage = 'scatter', upstream = {} }) {
  const b = createBuilder();
  const surface = surfaceFor(spec.type);
  const tint = paletteFor(spec.palette || 'moss');
  const rng = createRng(seed, 'env');
  const half = Math.max(4, Number(spec.scaleM) / 2);
  const isIndoor = spec.type === 'indoor';
  const heightM = Math.max(2.2, Number(spec.heightM) || 3.2);
  const lamps = [];

  /* ---------- 地面 ---------- */
  beginPart(b, { id: 'ground', kind: 'structure', label: isIndoor ? '地面' : '地形', module: isIndoor ? 'floor_tile' : 'terrain_grid' });
  if (isIndoor) {
    const tile = Math.min(2.4, Math.max(1.1, spec.scaleM / 6));
    const n = Math.max(3, Math.ceil((half * 2) / tile));
    const step = (half * 2) / n;
    const tileRng = createRng(seed, 'floor');
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const x0 = -half + i * step;
        const z0 = -half + j * step;
        const c = mix(surface.floor, surface.floorAlt, tileRng.range(0, 1));
        addQuad(b, [x0, 0, z0], [x0 + step, 0, z0], [x0 + step, 0, z0 + step], [x0, 0, z0 + step], [0, 1, 0], c);
      }
    }
  } else {
    addTerrain(b, { spec, half, color: surface.floor, altColor: surface.floorAlt, rng: createRng(seed, 'terrain') });
    // 土路：沿 +Z 穿过场地的浅色带
    const pathRng = createRng(seed, 'path');
    const segs = 9;
    const pathLen = half * 1.7;
    for (let i = 0; i < segs; i++) {
      const z0 = -pathLen / 2 + (pathLen / segs) * i;
      const z1 = z0 + pathLen / segs;
      const w = 1.15 + pathRng.range(-0.2, 0.25);
      const y0 = terrainAt(spec, 0, z0) + 0.02;
      const y1 = terrainAt(spec, 0, z1) + 0.02;
      addQuad(b,
        [-w, y0, z0], [w, y0, z0], [w, y1, z1], [-w, y1, z1],
        [0, 1, 0], mix(surface.path, surface.floor, pathRng.range(0.1, 0.35)));
    }
  }
  endPart(b);

  /* ---------- 结构 ---------- */
  beginPart(b, { id: 'shell', kind: 'structure', label: isIndoor ? '墙体与梁' : '远景地貌', module: isIndoor ? 'wall_panel' : 'hill_backdrop' });
  if (isIndoor) {
    const wallRng = createRng(seed, 'wall');
    addBox(b, { x: 0, y: 0, z: -half, w: half * 2, h: heightM, d: 0.18, color: shade(surface.wall, -0.03) });
    addBox(b, { x: -half, y: 0, z: 0, w: 0.18, h: heightM, d: half * 2, color: shade(surface.wall, -0.07) });
    addBox(b, { x: 0, y: 0, z: -half + 0.1, w: half * 2, h: 0.14, d: 0.06, color: shade(surface.trim, 0.06) });
    addBox(b, { x: -half + 0.1, y: 0, z: 0, w: 0.06, h: 0.14, d: half * 2, color: shade(surface.trim, 0.06) });
    // 背墙窗洞：亮面 + 布光灯
    const winW = Math.min(2.2, half * 0.7);
    addBox(b, { x: 0.2 + wallRng.jitter(0.3), y: heightM * 0.46, z: -half + 0.12, w: winW, h: heightM * 0.34, d: 0.04, color: surface.window });
    lamps.push({ pos: [0.2, heightM * 0.6, -half + 0.3], color: surface.window, radius: 2.6, strength: 0.5 });
    // 顶梁
    for (let i = -1; i <= 1; i++) {
      addBox(b, { x: i * (half * 0.62), y: heightM - 0.22, z: 0, w: 0.22, h: 0.22, d: half * 1.9, color: shade(surface.trim, -0.02) });
    }
    // 门框
    addBox(b, { x: -half + 0.2, y: 0, z: half * 0.42, w: 0.1, h: 2.05, d: 1.05, color: shade(surface.trim, -0.16) });
  } else {
    const hillRng = createRng(seed, 'hills');
    for (let i = 0; i < 4; i++) {
      const a = (TAU / 4) * i + hillRng.range(-0.3, 0.3);
      const d = half * (1.5 + hillRng.range(0, 0.3));
      addEllipsoid(b, {
        x: Math.cos(a) * d, y: -heightM * 0.35, z: Math.sin(a) * d,
        rx: half * (0.7 + hillRng.range(0, 0.4)), ry: heightM * (0.5 + hillRng.range(0, 0.3)), rz: half * 0.8,
        seg: 8, rings: 5, color: shade(surface.foliage, -0.16)
      });
    }
  }
  endPart(b);

  /* ---------- 道具 ---------- */
  const props = [];
  const modules = {};
  const claim = (module, n = 1) => { modules[module] = (modules[module] || 0) + n; };

  // 锚点先占位，随机道具再摆放，保证主道具台 / 火盆不会被家具压住
  const hasItem = !!upstream.item;
  const hasFx = !!upstream.fx;
  const hasCharacter = !!upstream.character;
  const itemSpot = hasItem
    ? { x: -Math.min(2.4, half * 0.5), z: Math.min(1.6, half * 0.4), radius: 0.5 }
    : null;
  const fxSpot = hasFx
    ? { x: Math.min(1.9, half * 0.5), z: -Math.min(1.5, half * 0.4), radius: 0.55 }
    : null;
  const reserved = [itemSpot, fxSpot].filter(Boolean);

  if (stage !== 'greybox') {
    const placements = placeProps({ spec, seed, count: densityCount(spec), reserved });
    placements.forEach((p) => {
      beginPart(b, {
        id: p.id, kind: 'prop', label: p.label, module: p.module,
        emissive: p.kind === 'lantern'
      });
      drawProp(b, p.kind, { x: p.x, y: p.y, z: p.z, rotY: p.rotY, rng: createRng(seed, p.id), surface, tint, spec });
      endPart(b);
      claim(p.module);
      props.push({
        id: p.id, kind: p.kind, label: p.label, module: p.module,
        pos: [p.x, p.y, p.z], rotY: p.rotY, radius: p.radius
      });
      if (p.kind === 'lantern') {
        lamps.push({
          pos: [p.x, p.y + 2.28, p.z],
          color: surface.window,
          radius: 2.2,
          strength: spec.type === 'night' ? 0.85 : 0.45
        });
      }
    });
  }

  /* ---------- 夜景补灯：保证夜间场地有主灯位，不靠随机 ---------- */
  if (stage !== 'greybox' && spec.type === 'night') {
    const spots = [[-3.6, -2.4], [3.8, -3.0]];
    spots.forEach(([lx, lz], i) => {
      if (props.some((p) => Math.hypot(p.pos[0] - lx, p.pos[2] - lz) < p.radius + 0.7)) return;
      if (reserved.some((s) => Math.hypot(s.x - lx, s.z - lz) < s.radius + 0.7)) return;
      const ly = terrainAt(spec, lx, lz);
      beginPart(b, { id: `night_lamp_${i + 1}`, kind: 'prop', label: '灯柱', module: 'light_lantern', emissive: true });
      drawProp(b, 'lantern', { x: lx, y: ly, z: lz, rotY: i * 1.2, rng: createRng(seed, 'night_lamp_' + i), surface, tint, spec });
      endPart(b);
      claim('light_lantern');
      props.push({
        id: `night_lamp_${i + 1}`, kind: 'lantern', label: '灯柱', module: 'light_lantern',
        pos: [lx, ly, lz], rotY: i * 1.2, radius: 0.3
      });
      lamps.push({ pos: [lx, ly + 2.28, lz], color: surface.window, radius: 2.2, strength: 0.9 });
    });
  }

  /* ---------- 锚点：主道具台 / 特效支点 ---------- */
  const anchors = {
    character: { pos: [0, terrainAt(spec, 0, 0), 0], rotY: 0 }
  };

  if (hasItem) {
    const ax = itemSpot.x;
    const az = itemSpot.z;
    beginPart(b, { id: 'plinth_item', kind: 'anchor', label: '主道具台', module: 'prop_plinth' });
    drawProp(b, 'plinth', { x: ax, y: terrainAt(spec, ax, az), z: az, rotY: 0.6, rng: createRng(seed, 'plinth'), surface, tint, spec });
    endPart(b);
    claim('prop_plinth');
    props.push({
      id: 'plinth_item', kind: 'plinth', label: '主道具台', module: 'prop_plinth',
      pos: [ax, terrainAt(spec, ax, az), az], rotY: 0.6, radius: 0.5, anchor: true
    });
    anchors.item = {
      pos: [ax, terrainAt(spec, ax, az) + 0.98, az],
      label: upstream.item.name || upstream.item.summary?.name || '主道具',
      material: upstream.item.summary?.material || '—'
    };
  }

  if (hasFx) {
    const hx = fxSpot.x;
    const hz = fxSpot.z;
    beginPart(b, { id: 'hearth_fx', kind: 'anchor', label: '特效支点', module: 'prop_hearth' });
    drawProp(b, 'hearth', { x: hx, y: terrainAt(spec, hx, hz), z: hz, rotY: 0.2, rng: createRng(seed, 'hearth'), surface, tint, spec });
    endPart(b);
    claim('prop_hearth');
    props.push({
      id: 'hearth_fx', kind: 'hearth', label: '特效支点', module: 'prop_hearth',
      pos: [hx, terrainAt(spec, hx, hz), hz], rotY: 0.2, radius: 0.55, anchor: true
    });
    const fxType = upstream.fx?.spec?.type || 'fire';
    const tintList = FX_TINT[fxType] || FX_TINT.fire;
    anchors.fx = {
      pos: [hx, terrainAt(spec, hx, hz) + 0.34, hz],
      type: fxType,
      colors: tintList,
      count: Math.min(64, Number(upstream.fx?.spec?.emission?.count) || 32)
    };
    lamps.push({ pos: [hx, terrainAt(spec, hx, hz) + 0.9, hz], color: tintList[0], radius: 2.4, strength: 0.7 });
  }

  /* ---------- 散布 ---------- */
  if (stage === 'scatter' && !isIndoor) {
    const scatterRng = createRng(seed, 'scatter');
    const grassCount = Math.round(18 * Math.min(1.8, Math.max(0.7, spec.scaleM / 16)) * (spec.density === 'dense' ? 1.4 : 1));
    for (let i = 0; i < grassCount; i++) {
      const a = scatterRng.range(0, TAU);
      const r = scatterRng.range(1.2, half * 0.98);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (props.some((p) => Math.hypot(p.pos[0] - x, p.pos[2] - z) < p.radius + 0.2)) continue;
      beginPart(b, { id: `grass_${i + 1}`, kind: 'scatter', label: '草簇', module: 'veg_grass' });
      drawProp(b, 'grass', { x, y: terrainAt(spec, x, z), z, rotY: 0, rng: scatterRng, surface, tint, spec });
      endPart(b);
      claim('veg_grass');
    }
    // 近景灌木补密
    for (let i = 0; i < 4; i++) {
      const a = scatterRng.range(0, TAU);
      const r = scatterRng.range(2.6, half * 0.9);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (props.some((p) => Math.hypot(p.pos[0] - x, p.pos[2] - z) < p.radius + 0.5)) continue;
      beginPart(b, { id: `bush_${i + 1}`, kind: 'scatter', label: '灌木', module: 'veg_bush' });
      drawProp(b, 'bush', { x, y: terrainAt(spec, x, z), z, rotY: 0, rng: scatterRng, surface, tint, spec });
      endPart(b);
      claim('veg_bush');
    }
  }
  if (stage === 'scatter' && isIndoor) {
    const clutterRng = createRng(seed, 'clutter');
    for (let i = 0; i < 6; i++) {
      const a = clutterRng.range(0, TAU);
      const r = clutterRng.range(half * 0.25, half * 0.82);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (props.some((p) => Math.hypot(p.pos[0] - x, p.pos[2] - z) < p.radius + 0.3)) continue;
      beginPart(b, { id: `clutter_${i + 1}`, kind: 'scatter', label: '杂物', module: 'deco_clutter' });
      addBox(b, {
        x, y: 0, z, w: clutterRng.range(0.16, 0.34), h: clutterRng.range(0.1, 0.3), d: clutterRng.range(0.16, 0.34),
        rotY: clutterRng.range(0, TAU), color: shade(tint.cloth, clutterRng.range(-0.1, 0.14))
      });
      endPart(b);
      claim('deco_clutter');
    }
  }

  const vertexCount = b.positions.length / 3;
  const mesh = {
    positions: new Float32Array(b.positions),
    normals: new Float32Array(b.normals),
    colors: new Float32Array(b.colors),
    indices: new Uint16Array(b.indices),
    vertexCount,
    tris: b.indices.length / 3,
    parts: b.parts
  };

  const floorArea = Math.pow(Number(spec.scaleM) || 16, 2);
  const occupied = props.reduce((sum, p) => sum + Math.PI * p.radius * p.radius, 0);
  const clearances = props
    .filter((p) => !p.anchor)
    .map((p) => Math.max(0, Math.hypot(p.pos[0], p.pos[2]) - p.radius));
  const minClearanceCm = clearances.length ? Number((Math.min(...clearances) * 100).toFixed(1)) : null;

  anchors.character.heightCm = upstream.character?.spec?.heightCm || null;
  anchors.character.hasCharacter = hasCharacter;

  return {
    mesh,
    props,
    modules,
    lamps,
    anchors,
    metrics: {
      footprintM: Number(spec.scaleM),
      heightM,
      areaM2: Math.round(floorArea),
      occupiedM2: Number(occupied.toFixed(1)),
      occupancy: Number(((occupied / floorArea) * 100).toFixed(1)),
      propCount: props.length,
      moduleCount: Object.keys(modules).length,
      instanceCount: Object.values(modules).reduce((a, n) => a + n, 0),
      tris: mesh.tris,
      vertices: vertexCount,
      minClearanceCm
    },
    meta: {
      type: spec.type,
      space: (TYPE_META[spec.type] || TYPE_META.outdoor).space,
      surface: (TYPE_META[spec.type] || TYPE_META.outdoor).surface
    }
  };
}
