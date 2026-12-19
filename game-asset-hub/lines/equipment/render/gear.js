/* ------------------------------------------------------------------
   装备几何 · 在角色绑定姿态上生成头盔 / 胸甲 / 肩甲 / 腰带 / 武器
   每个部件刚性绑定到一根骨骼（权重 1），穿戴后严格跟随动作。
   未接真实建模服务时全部由椭球 / 椭圆管 / 长方体组合，可用 SEED 复现。
------------------------------------------------------------------ */
import { hexToRgb, mix, shade } from '../../character/data/colors.js';
import {
  add, sub, scale, cross, dot, len, normalize, clamp, basisFromY, transformPoint
} from '../../character/render/mat4.js';
import { poseSkeleton, skinMatrices, boneWorldPositions } from '../../character/render/skinning.js';
import { SOCKET_DEFS } from '../data/copy.js';

export const MATERIAL_LIB = {
  steel: { label: '钢', color: '#b9bec4', rough: 0.26, metal: 0.92 },
  bronze: { label: '青铜', color: '#b98b52', rough: 0.34, metal: 0.86 },
  leather: { label: '皮革', color: '#6b4a33', rough: 0.62, metal: 0.05 },
  cloth: { label: '织布', color: '#7d8a72', rough: 0.86, metal: 0 },
  composite: { label: '复合', color: '#4d555c', rough: 0.44, metal: 0.35 }
};

/* 校验用骨骼胶囊半径：取比可视身体略小的值，避免把正常贴合误判为穿模 */
const BONE_RADIUS = {
  neck: (sk) => sk.height * 0.022,
  spine03: (sk) => sk.height * 0.032,
  spine02: (sk) => sk.height * 0.032,
  spine01: (sk) => sk.height * 0.03,
  pelvis: (sk) => sk.height * 0.04,
  clavicle: (sk) => sk.height * 0.022,
  upperarm: (sk) => sk.height * 0.016,
  forearm: (sk) => sk.height * 0.014,
  hand: (sk) => sk.height * 0.012,
  thigh: (sk) => sk.height * 0.024,
  calf: (sk) => sk.height * 0.018,
  foot: (sk) => sk.height * 0.014,
  toe: (sk) => sk.height * 0.012
};

/* 肩甲贴着锁骨与肩峰，胶囊近似会把正常覆盖误判为穿透，交由挂点覆盖校验负责 */
const CHECK_BONES = {
  helmet: ['head'],
  chest: ['spine02'],
  pauldron_l: [],
  pauldron_r: [],
  belt: ['pelvis'],
  weapon: ['spine01', 'spine02', 'spine03', 'pelvis', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'head']
};

const TAU = Math.PI * 2;

function radiusOf(skeleton, boneName) {
  const key = Object.keys(BONE_RADIUS).find((k) => boneName === k || boneName.startsWith(k + '_'));
  return key ? BONE_RADIUS[key](skeleton) : skeleton.height * 0.025;
}

/* 头部用球体近似（头颅是椭球，胶囊会在头顶与下颌产生假穿透） */
function headClearance(skeleton, p, bone) {
  const cx = (bone.head[0] + bone.tail[0]) / 2;
  const cy = (bone.head[1] + bone.tail[1]) / 2;
  const cz = (bone.head[2] + bone.tail[2]) / 2;
  return Math.hypot(p[0] - cx, p[1] - cy, p[2] - cz) - skeleton.headHeight * 0.34;
}

/* ------------------------------ 网格构建 ------------------------------ */
function createBuilder() {
  return {
    positions: [], normals: [], uvs: [], colors: [], roughs: [], metals: [],
    indices: [], skinIdx: [], skinW: [], parts: [], current: null
  };
}

function beginPart(b, skeleton, def, color, rough, metal) {
  const bone = skeleton.byName[def.bone];
  b.current = {
    id: def.id,
    label: def.label,
    slot: def.slot,
    bone: def.bone,
    socket: def.socket,
    boneIndex: bone ? bone.index : 0,
    color,
    rough,
    metal,
    vertexStart: b.positions.length / 3,
    indexStart: b.indices.length
  };
}

function endPart(b) {
  const c = b.current;
  if (!c) return;
  const vertexCount = b.positions.length / 3 - c.vertexStart;
  if (!vertexCount) return;
  b.parts.push({
    id: c.id,
    label: c.label,
    slot: c.slot,
    bone: c.bone,
    socket: c.socket,
    boneIndex: c.boneIndex,
    vertexStart: c.vertexStart,
    vertexCount,
    tris: (b.indices.length - c.indexStart) / 3,
    color: c.color,
    rough: c.rough,
    metal: c.metal
  });
  b.current = null;
}

function pushVertex(b, p, n, uv, colorHex) {
  const c = b.current;
  const rgb = typeof colorHex === 'string' ? hexToRgb(colorHex) : colorHex;
  const vi = b.positions.length / 3;
  b.positions.push(p[0], p[1], p[2]);
  b.normals.push(n[0], n[1], n[2]);
  b.uvs.push(uv[0], uv[1]);
  b.colors.push(rgb.r / 255, rgb.g / 255, rgb.b / 255);
  b.roughs.push(c.rough);
  b.metals.push(c.metal);
  b.skinIdx.push(c.boneIndex, 0, 0, 0);
  b.skinW.push(1, 0, 0, 0);
  return vi;
}

function addQuad(b, a, c, d, e) {
  b.indices.push(a, c, d, a, d, e);
}

/* 椭球：phi 从 +Y 顶点起算，可截取帽状 / 半球 */
function addEllipsoid(b, { center, radii, seg = 18, rings = 9, phiStart = 0.04, phiEnd = Math.PI * 0.92, color }) {
  const rows = [];
  for (let i = 0; i <= rings; i++) {
    const phi = phiStart + ((phiEnd - phiStart) * i) / rings;
    const row = [];
    for (let j = 0; j < seg; j++) {
      const theta = (TAU * j) / seg;
      const sp = Math.sin(phi);
      const p = [
        center[0] + radii[0] * sp * Math.cos(theta),
        center[1] + radii[1] * Math.cos(phi),
        center[2] + radii[2] * sp * Math.sin(theta)
      ];
      const n = normalize([
        (p[0] - center[0]) / (radii[0] * radii[0]),
        (p[1] - center[1]) / (radii[1] * radii[1]),
        (p[2] - center[2]) / (radii[2] * radii[2])
      ]);
      row.push(pushVertex(b, p, n, [(j / seg) * 0.3, i / rings], color));
    }
    rows.push(row);
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < seg; j++) {
      const j2 = (j + 1) % seg;
      addQuad(b, rows[i][j], rows[i][j2], rows[i + 1][j2], rows[i + 1][j]);
    }
  }
}

/* 椭圆管：可给上下不同半径与高度，用于胸甲 / 腰带 / 袖口 */
function addEllipticTube(b, { y0, y1, r0, r1, seg = 20, color, rings = 4 }) {
  const rows = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const y = y0 + (y1 - y0) * t;
    const rx = r0[0] + (r1[0] - r0[0]) * t;
    const rz = r0[1] + (r1[1] - r0[1]) * t;
    const row = [];
    for (let j = 0; j < seg; j++) {
      const th = (TAU * j) / seg;
      const p = [rx * Math.cos(th), y, rz * Math.sin(th)];
      const n = normalize([Math.cos(th) / Math.max(rx, 1e-4), 0, Math.sin(th) / Math.max(rz, 1e-4)]);
      row.push(pushVertex(b, p, n, [j / seg, t], color));
    }
    rows.push(row);
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < seg; j++) {
      const j2 = (j + 1) % seg;
      addQuad(b, rows[i][j], rows[i][j2], rows[i + 1][j2], rows[i + 1][j]);
    }
  }
}

/* 圆管：任意方向，两端不同半径（武器杆 / 柄） */
function addTube(b, { p0, p1, r0, r1, seg = 12, color }) {
  const axis = normalize(sub(p1, p0));
  const { x, z } = basisFromY(axis);
  const rows = [];
  [0, 1].forEach((end, i) => {
    const c = end ? p1 : p0;
    const r = end ? r1 : r0;
    const row = [];
    for (let j = 0; j < seg; j++) {
      const th = (TAU * j) / seg;
      const n = normalize(add(scale(x, Math.cos(th)), scale(z, Math.sin(th))));
      const p = add(c, scale(n, r));
      row.push(pushVertex(b, p, n, [j / seg, i], color));
    }
    rows.push(row);
  });
  for (let j = 0; j < seg; j++) {
    const j2 = (j + 1) % seg;
    addQuad(b, rows[0][j], rows[0][j2], rows[1][j2], rows[1][j]);
  }
}

/* 长方体：用三根正交轴描述，武器 / 甲片 / 扣具都用它 */
function addBox(b, { center, ax, ay, az, size, color }) {
  const hx = scale(ax, size[0] / 2);
  const hy = scale(ay, size[1] / 2);
  const hz = scale(az, size[2] / 2);
  const corner = (sx, sy, sz) => add(center, add(add(scale(hx, sx), scale(hy, sy)), scale(hz, sz)));
  const faces = [
    { n: ax, v: [corner(1, -1, -1), corner(1, 1, -1), corner(1, 1, 1), corner(1, -1, 1)] },
    { n: scale(ax, -1), v: [corner(-1, -1, 1), corner(-1, 1, 1), corner(-1, 1, -1), corner(-1, -1, -1)] },
    { n: ay, v: [corner(-1, 1, -1), corner(-1, 1, 1), corner(1, 1, 1), corner(1, 1, -1)] },
    { n: scale(ay, -1), v: [corner(-1, -1, 1), corner(-1, -1, -1), corner(1, -1, -1), corner(1, -1, 1)] },
    { n: az, v: [corner(-1, -1, 1), corner(1, -1, 1), corner(1, 1, 1), corner(-1, 1, 1)] },
    { n: scale(az, -1), v: [corner(-1, 1, -1), corner(1, 1, -1), corner(1, -1, -1), corner(-1, -1, -1)] }
  ];
  faces.forEach((f) => {
    const idx = f.v.map((p) => pushVertex(b, p, f.n, [0, 0], color));
    addQuad(b, idx[0], idx[1], idx[2], idx[3]);
  });
}

/* ------------------------------ 部件造型 ------------------------------ */
function buildHelmet(b, skeleton, cfg) {
  const { fit, style, color, accent, dark } = cfg;
  const headH = skeleton.headHeight;
  const j = skeleton.joints;
  const cy = j.head[1] + headH * 0.52;
  const r = [headH * 0.44 * fit, headH * 0.5 * fit, headH * 0.46 * fit];
  addEllipsoid(b, { center: [0, cy, 0], radii: r, seg: 20, rings: 9, phiStart: 0.05, phiEnd: Math.PI * 0.64, color });
  // 眉带
  addEllipticTube(b, {
    y0: cy + headH * 0.02, y1: cy + headH * 0.09,
    r0: [r[0] * 0.99, r[2] * 0.99], r1: [r[0] * 0.93, r[2] * 0.93],
    seg: 20, rings: 2, color: shade(color, -0.22)
  });
  // 面窗：深色横缝，让全盔在缩略图里也能读成护面
  addBox(b, {
    center: [0, cy + headH * 0.015, r[2] * 0.94],
    ax: [1, 0, 0], ay: [0, 1, 0], az: [0, 0, 1],
    size: [r[0] * 1.42, headH * 0.055, headH * 0.02], color: '#2a241d'
  });
  // 下颌护圈
  addEllipticTube(b, {
    y0: cy - headH * 0.3, y1: cy - headH * 0.24,
    r0: [r[0] * 0.8, r[2] * 0.8], r1: [r[0] * 0.84, r[2] * 0.84],
    seg: 18, rings: 2, color: shade(color, -0.26)
  });
  if (style === 'plate') {
    addBox(b, {
      center: [0, cy + r[1] * 0.94, -headH * 0.02],
      ax: [1, 0, 0], ay: [0, 1, 0], az: [0, 0, 1],
      size: [headH * 0.05, headH * 0.1, headH * 0.36], color: accent
    });
    // 眉甲 + 鼻梁 + 两侧颊甲：让头盔读起来有护面结构，且都落在头骨外侧
    addBox(b, {
      center: [0, cy + headH * 0.085, r[2] * 0.9],
      ax: [1, 0, 0], ay: [0, 1, 0], az: [0, 0, 1],
      size: [r[0] * 1.55, headH * 0.045, headH * 0.03], color: accent
    });
    addBox(b, {
      center: [0, cy - headH * 0.06, r[2] * 0.99],
      ax: [1, 0, 0], ay: [0, 1, 0], az: [0, 0, 1],
      size: [headH * 0.038, headH * 0.26, headH * 0.022], color: accent
    });
    [-1, 1].forEach((s) => {
      addBox(b, {
        center: [s * r[0] * 0.72, cy - headH * 0.08, r[2] * 0.7],
        ax: [1, 0, 0], ay: [0, 1, 0], az: [0, 0, 1],
        size: [headH * 0.03, headH * 0.2, headH * 0.11], color: shade(color, -0.08)
      });
    });
  } else if (style === 'leather') {
    addBox(b, {
      center: [0, cy - headH * 0.3, r[2] * 0.34],
      ax: [1, 0, 0], ay: [0, 1, 0], az: [0, 0, 1],
      size: [r[0] * 1.5, headH * 0.06, r[2] * 0.9], color: dark
    });
  } else if (style === 'robe') {
    addEllipsoid(b, {
      center: [0, cy - headH * 0.06, -headH * 0.05],
      radii: [r[0] * 1.14, r[1] * 1.18, r[2] * 1.16],
      seg: 18, rings: 8, phiStart: 0.14, phiEnd: Math.PI * 0.66, color: accent
    });
  } else {
    addBox(b, {
      center: [0, cy + headH * 0.04, r[2] * 0.9],
      ax: [1, 0, 0], ay: [0, 1, 0], az: [0, 0, 1],
      size: [r[0] * 1.5, headH * 0.07, headH * 0.03], color: dark
    });
    addBox(b, {
      center: [r[0] * 0.62, cy + r[1] * 0.86, 0],
      ax: [1, 0, 0], ay: [0, 1, 0], az: [0, 0, 1],
      size: [headH * 0.02, headH * 0.05, headH * 0.05], color: accent
    });
  }
}

function buildChest(b, skeleton, cfg) {
  const { fit, style, color, accent, dark } = cfg;
  const H = skeleton.height;
  const j = skeleton.joints;
  // 从腰上方到锁骨下方，避开髋部，让腰带与腿甲露出来
  const y0 = j.pelvis[1] + H * 0.052;
  const y1 = j.neck[1] - H * 0.006;
  const rxMax = skeleton.dims.shoulderX * 0.86 * fit;
  const rzMax = H * 0.072 * fit;
  const tMid = 0.7;
  const yMid = y0 + (y1 - y0) * tMid;
  const prof = (t) => (t <= tMid
    ? 0.64 + (1 - 0.64) * (t / tMid)
    : 1 - (1 - 0.66) * ((t - tMid) / (1 - tMid)));
  const radiiAt = (t) => [rxMax * prof(t), rzMax * prof(t)];
  const rAt = (t, k = 1) => radiiAt(t).map((v) => v * k);

  addEllipticTube(b, { y0, y1: yMid, r0: rAt(0), r1: rAt(tMid), seg: 22, rings: 7, color });
  addEllipticTube(b, { y0: yMid, y1, r0: rAt(tMid), r1: rAt(1), seg: 22, rings: 5, color });
  // 领口护圈
  addEllipticTube(b, {
    y0: y1 - H * 0.008, y1: y1 + H * 0.012,
    r0: rAt(1, 0.74), r1: rAt(1, 0.6), seg: 20, rings: 2, color: shade(color, -0.2)
  });
  // 胸骨中脊
  const r0s = rAt(0.12);
  const r1s = rAt(0.92);
  addTube(b, {
    p0: [0, y0 + (y1 - y0) * 0.12, r0s[1] * 1.01],
    p1: [0, y0 + (y1 - y0) * 0.92, r1s[1] * 1.01],
    r0: H * 0.009, r1: H * 0.007, seg: 8, color: shade(color, 0.12)
  });

  if (style === 'plate') {
    // 两道随体块收放的甲片束 + 侧铆钉，避免整块方板
    [[0.3, 0.42], [0.5, 0.62]].forEach(([a, c]) => {
      addEllipticTube(b, {
        y0: y0 + (y1 - y0) * a, y1: y0 + (y1 - y0) * c,
        r0: rAt(a, 1.035), r1: rAt(c, 1.03), seg: 22, rings: 2, color: shade(color, 0.07)
      });
    });
    [-1, 1].forEach((s) => {
      [0.36, 0.56].forEach((t) => {
        const rr = radiiAt(t);
        addEllipsoid(b, {
          center: [s * rr[0] * 0.86, y0 + (y1 - y0) * t, rr[1] * 0.6],
          radii: [H * 0.008, H * 0.008, H * 0.008], seg: 8, rings: 4, color: accent
        });
      });
    });
  } else if (style === 'leather') {
    const rm = radiiAt(0.55);
    addBox(b, {
      center: [0, y0 + (y1 - y0) * 0.55, rm[1] * 0.94],
      ax: normalize([1, 0.9, 0]), ay: normalize([-0.9, 1, 0]), az: [0, 0, 1],
      size: [H * 0.026, (y1 - y0) * 0.9, rm[1] * 0.1], color: dark
    });
    addBox(b, {
      center: [0, y0 + (y1 - y0) * 0.55, rm[1] * 1.0],
      ax: normalize([1, -0.9, 0]), ay: normalize([0.9, 1, 0]), az: [0, 0, 1],
      size: [H * 0.026, (y1 - y0) * 0.9, rm[1] * 0.1], color: dark
    });
    addBox(b, {
      center: [0, y0 + (y1 - y0) * 0.55, rm[1] * 1.03],
      ax: [1, 0, 0], ay: [0, 1, 0], az: [0, 0, 1],
      size: [H * 0.042, H * 0.036, H * 0.012], color: accent
    });
  } else if (style === 'robe') {
    addEllipticTube(b, {
      y0: y0 - H * 0.2, y1: y0 + H * 0.05,
      r0: rAt(0.05, 1.2), r1: rAt(0.1, 0.98), seg: 22, rings: 4, color: accent
    });
    addEllipticTube(b, {
      y0: y1 - H * 0.024, y1: y1 + H * 0.01,
      r0: rAt(1, 1.08), r1: rAt(1, 1.12), seg: 20, rings: 2, color: shade(accent, -0.12)
    });
  } else {
    [[0.08, 0.32], [0.36, 0.6], [0.64, 0.88]].forEach(([a, c], i) => {
      addEllipticTube(b, {
        y0: y0 + (y1 - y0) * a, y1: y0 + (y1 - y0) * c,
        r0: rAt(a, 1.03), r1: rAt(c, 1.03), seg: 20, rings: 2,
        color: i % 2 ? shade(color, -0.07) : color
      });
    });
    const ra = radiiAt(0.5);
    addBox(b, {
      center: [0, y0 + (y1 - y0) * 0.5, ra[1] * 1.02],
      ax: [1, 0, 0], ay: [0, 1, 0], az: [0, 0, 1],
      size: [H * 0.012, H * 0.1, H * 0.01], color: accent
    });
  }
}

function buildPauldron(b, skeleton, cfg, side) {
  const { fit, style, color, accent } = cfg;
  const H = skeleton.height;
  const sh = skeleton.joints[`shoulder_${side}`];
  const r = [H * 0.052 * fit, H * 0.046 * fit, H * 0.058 * fit];
  addEllipsoid(b, {
    center: [sh[0] * 1.1, sh[1] + H * 0.01, 0],
    radii: r, seg: 16, rings: 7, phiStart: 0.06, phiEnd: Math.PI * 0.56, color
  });
  if (style === 'plate') {
    addEllipsoid(b, {
      center: [sh[0] * 1.1, sh[1] + H * 0.004, 0],
      radii: [r[0] * 0.72, r[1] * 0.6, r[2] * 0.74],
      seg: 14, rings: 6, phiStart: Math.PI * 0.3, phiEnd: Math.PI * 0.62, color: accent
    });
  } else if (style === 'leather') {
    addBox(b, {
      center: [sh[0] * 1.02, sh[1] + H * 0.006, r[2] * 0.2],
      ax: normalize([1, 0.4, 0]), ay: normalize([-0.4, 1, 0]), az: [0, 0, 1],
      size: [H * 0.02, H * 0.075, r[2] * 1.2], color: shade(color, -0.24)
    });
  }
}

function buildBelt(b, skeleton, cfg) {
  const { fit, style, color, accent } = cfg;
  const H = skeleton.height;
  const j = skeleton.joints;
  const y = j.pelvis[1] - H * 0.006;
  const rx = skeleton.dims.hipX * 1.46 * fit;
  const rz = H * 0.064 * fit;
  addEllipticTube(b, {
    y0: y - H * 0.016, y1: y + H * 0.016,
    r0: [rx, rz], r1: [rx, rz], seg: 22, rings: 2, color: shade(color, -0.16)
  });
  addBox(b, {
    center: [0, y, rz * 1.0],
    ax: [1, 0, 0], ay: [0, 1, 0], az: [0, 0, 1],
    size: [H * 0.05, H * 0.045, H * 0.018], color: accent
  });
  if (style === 'robe') {
    addEllipticTube(b, {
      y0: y - H * 0.05, y1: y - H * 0.008,
      r0: [rx * 1.12, rz * 1.16], r1: [rx * 1.02, rz * 1.04],
      seg: 20, rings: 2, color: shade(color, -0.3)
    });
  }
}

function buildWeapon(b, skeleton, cfg) {
  const { fit, style, material, weapon, color, accent, dark } = cfg;
  const H = skeleton.height;
  const j = skeleton.joints;
  const wrist = j.wrist_r;
  const handDir = normalize(sub(j.handTip_r, wrist));
  const handLen = len(sub(j.handTip_r, wrist));
  const grip = add(wrist, scale(handDir, handLen * 0.45));
  // 武器指向：朝前并略微上扬，握在右手
  const dir = normalize([0.1, 0.42, 1]);
  const ax = normalize(cross([0, 1, 0], dir));
  const ay = dir;
  const az = normalize(cross(ax, ay));
  const edge = material === 'leather' || material === 'cloth' ? dark : color;

  const gripLen = H * 0.11;
  addTube(b, {
    p0: sub(grip, scale(dir, gripLen * 0.55)), p1: add(grip, scale(dir, gripLen * 0.45)),
    r0: H * 0.014 * fit, r1: H * 0.013 * fit, seg: 10, color: dark
  });
  addEllipsoid(b, {
    center: sub(grip, scale(dir, gripLen * 0.58)),
    radii: [H * 0.017, H * 0.017, H * 0.017], seg: 10, rings: 5, color: accent
  });

  if (weapon === 'sword') {
    const guard = add(grip, scale(dir, H * 0.055));
    addBox(b, {
      center: guard, ax, ay, az,
      size: [H * 0.13, H * 0.016, H * 0.026], color: accent
    });
    addTube(b, {
      p0: add(guard, scale(dir, H * 0.01)),
      p1: add(guard, scale(dir, H * 0.46)),
      r0: H * 0.019 * fit, r1: H * 0.005, seg: 8, color: edge
    });
  } else if (weapon === 'axe') {
    const headC = add(grip, scale(dir, H * 0.42));
    addTube(b, {
      p0: add(grip, scale(dir, H * 0.03)), p1: headC,
      r0: H * 0.015 * fit, r1: H * 0.014 * fit, seg: 10, color: dark
    });
    addBox(b, {
      center: add(headC, scale(ax, H * 0.02)), ax, ay, az,
      size: [H * 0.02, H * 0.16, H * 0.05], color: edge
    });
    addBox(b, {
      center: add(headC, scale(ax, -H * 0.035)), ax, ay, az,
      size: [H * 0.018, H * 0.08, H * 0.03], color: edge
    });
  } else if (weapon === 'spear') {
    const shaftLen = H * 0.86;
    const tipBase = add(grip, scale(dir, shaftLen));
    addTube(b, {
      p0: sub(grip, scale(dir, H * 0.16)), p1: tipBase,
      r0: H * 0.011 * fit, r1: H * 0.009 * fit, seg: 10, color: dark
    });
    addTube(b, {
      p0: tipBase, p1: add(tipBase, scale(dir, H * 0.1)),
      r0: H * 0.024 * fit, r1: H * 0.001, seg: 8, color: edge
    });
  } else {
    const staffLen = H * 0.92;
    const top = add(grip, scale(dir, staffLen));
    addTube(b, {
      p0: sub(grip, scale(dir, H * 0.2)), p1: top,
      r0: H * 0.013 * fit, r1: H * 0.011 * fit, seg: 10, color: dark
    });
    addEllipsoid(b, {
      center: add(top, scale(dir, H * 0.035)),
      radii: [H * 0.035, H * 0.035, H * 0.035], seg: 14, rings: 7, color: accent
    });
    addBox(b, {
      center: add(top, scale(dir, H * 0.035)), ax, ay, az,
      size: [H * 0.012, H * 0.012, H * 0.1], color: edge
    });
  }
  // 手甲：固定在右手，与武器共用 socket_hand_r
  if (style === 'tech') {
    addBox(b, {
      center: add(grip, scale(dir, H * 0.02)), ax, ay, az,
      size: [H * 0.04, H * 0.03, H * 0.02], color: accent
    });
  }
}

/* ------------------------------ 对外入口 ------------------------------ */
export function buildGear({ skeleton, params }) {
  const fit = clamp(Number(params.E04) || 1, 0.94, 1.12);
  const style = params.E02 || 'plate';
  const material = params.E03 || 'steel';
  const coverage = params.E01 || 'all';
  const weaponType = params.E06 || 'sword';
  const mat = MATERIAL_LIB[material] || MATERIAL_LIB.steel;
  const base = mat.color;
  const accent = style === 'robe' ? mix(base, '#e8dcc0', 0.4)
    : style === 'tech' ? mix(base, '#e8b13a', 0.45)
      : style === 'leather' ? mix(base, '#c9a24a', 0.3)
        : mix(base, '#f2ead9', 0.34);
  const dark = shade(base, -0.34);

  const b = createBuilder();
  const enabled = {
    head: coverage === 'all' || coverage === 'head',
    torso: coverage === 'all' || coverage === 'torso',
    weapon: coverage === 'all' || coverage === 'weapon'
  };
  const cfg = { fit, style, material, weapon: weaponType, color: base, accent, dark };

  SOCKET_DEFS.forEach((def) => {
    if (!enabled[def.slot]) return;
    beginPart(b, skeleton, def, base, mat.rough, mat.metal);
    if (def.id === 'helmet') buildHelmet(b, skeleton, cfg);
    else if (def.id === 'chest') buildChest(b, skeleton, cfg);
    else if (def.id === 'belt') buildBelt(b, skeleton, cfg);
    else if (def.id === 'pauldron_l') buildPauldron(b, skeleton, cfg, 'l');
    else if (def.id === 'pauldron_r') buildPauldron(b, skeleton, cfg, 'r');
    else if (def.id === 'weapon') buildWeapon(b, skeleton, cfg);
    endPart(b);
  });

  const vertexCount = b.positions.length / 3;
  const mesh = {
    positions: new Float32Array(b.positions),
    normals: new Float32Array(b.normals),
    uvs: new Float32Array(b.uvs),
    colors: new Float32Array(b.colors),
    roughs: new Float32Array(b.roughs),
    metals: new Float32Array(b.metals),
    indices: new Uint16Array(b.indices),
    skinIdx: new Uint16Array(b.skinIdx),
    skinW: new Float32Array(b.skinW),
    vertexCount,
    tris: b.indices.length / 3,
    parts: b.parts,
    height: skeleton.height,
    materials: {
      name: mat.label, color: base, rough: mat.rough, metal: mat.metal
    }
  };

  const sockets = SOCKET_DEFS.filter((def) => enabled[def.slot]).map((def) => {
    const bone = skeleton.byName[def.bone];
    const part = b.parts.find((p) => p.id === def.id);
    return {
      ...def,
      position: bone ? bone.head.slice() : [0, 0, 0],
      rotation: bone ? eulerFromMatrix(bone.bindWorld) : [0, 0, 0],
      vertexStart: part?.vertexStart || 0,
      vertexCount: part?.vertexCount || 0,
      tris: part?.tris || 0
    };
  });

  return { mesh, parts: b.parts, sockets, fit, style, material, coverage, weapon: weaponType };
}

/* 与 poseSkeleton 的 Ry*Rx*Rz 顺序对应，保证挂点旋转能被直接消费 */
function eulerFromMatrix(m) {
  const sx = clamp(-m[9], -1, 1);
  const x = Math.asin(sx);
  if (Math.abs(sx) < 0.9995) {
    return [x, Math.atan2(m[8], m[10]), Math.atan2(m[1], m[5])];
  }
  return [x, 0, Math.atan2(-m[4], m[0])];
}

export function mergeMeshes(base, extra) {
  if (!extra || !extra.vertexCount) return base;
  const n = base.vertexCount + extra.vertexCount;
  const idx = new Uint16Array(base.indices.length + extra.indices.length);
  idx.set(base.indices, 0);
  for (let i = 0; i < extra.indices.length; i++) idx[base.indices.length + i] = extra.indices[i] + base.vertexCount;

  const copy = (key, stride) => {
    const out = new Float32Array(n * stride);
    out.set(base[key], 0);
    out.set(extra[key], base[key].length);
    return out;
  };
  const copyIdx = (key) => {
    const out = new Uint16Array(n * 4);
    out.set(base[key], 0);
    out.set(extra[key], base[key].length);
    return out;
  };

  return {
    positions: copy('positions', 3),
    normals: copy('normals', 3),
    uvs: copy('uvs', 2),
    colors: copy('colors', 3),
    roughs: copy('roughs', 1),
    metals: copy('metals', 1),
    indices: idx,
    skinIdx: copyIdx('skinIdx'),
    skinW: copy('skinW', 4),
    vertexCount: n,
    tris: base.tris + extra.tris,
    parts: [...(base.parts || []), ...(extra.parts || [])],
    height: base.height,
    materials: base.materials,
    quality: base.quality
  };
}

/* 逐个部件统计挂点偏移，用于 S3 / S4 报告 */
export function describeSockets(skeleton, gear, strategy) {
  return gear.parts.map((part) => {
    const bone = skeleton.byName[part.bone];
    const head = bone ? bone.head : [0, 0, 0];
    const center = partCenter(gear.mesh, part);
    const offset = len(sub(center, head)) * 100;
    return {
      partId: part.id,
      socket: part.socket,
      bone: part.bone,
      slot: part.slot,
      positionCm: [head[0] * 100, head[1] * 100, head[2] * 100].map((v) => Number(v.toFixed(2))),
      offsetCm: Number(offset.toFixed(2)),
      strategy,
      scale: Number(gear.fit.toFixed(2))
    };
  });
}

function partCenter(mesh, part) {
  let x = 0, y = 0, z = 0;
  for (let v = 0; v < part.vertexCount; v++) {
    const i = (part.vertexStart + v) * 3;
    x += mesh.positions[i];
    y += mesh.positions[i + 1];
    z += mesh.positions[i + 2];
  }
  return [x / part.vertexCount, y / part.vertexCount, z / part.vertexCount];
}

/* 绑定姿态下每个部件的实际间隙（cm），用于适配报告与 QA */
export function bindClearance(skeleton, gear) {
  const world = poseSkeleton(skeleton, {});
  return perPartClearance({ skeleton, gear, world, seen: null });
}

function perPartClearance({ skeleton, gear, world, seen }) {
  const mats = skinMatrices(skeleton, world);
  const bones = boneWorldPositions(skeleton, world);
  return gear.parts.map((part) => {
    const m = mats[part.boneIndex];
    const list = [];
    for (let v = 0; v < part.vertexCount; v += 2) {
      const i = (part.vertexStart + v) * 3;
      const p = transformPoint(m, [
        gear.mesh.positions[i], gear.mesh.positions[i + 1], gear.mesh.positions[i + 2]
      ]);
      list.push(p);
    }
    let best = Infinity;
    let bestBone = '';
    (CHECK_BONES[part.id] || []).forEach((name) => {
      const bone = bones[name];
      if (!bone) return;
      list.forEach((p) => {
        const d = name === 'head'
          ? headClearance(skeleton, p, bone)
          : distanceToSegment(p, bone.head, bone.tail) - radiusOf(skeleton, name);
        if (d < best) {
          best = d;
          bestBone = name;
        }
      });
    });
    if (seen) {
      if (best < seen.clearance) {
        seen.clearance = best;
        seen.partId = part.id;
        seen.bone = bestBone;
      }
    }
    return {
      partId: part.id,
      socket: part.socket,
      clearanceCm: Number.isFinite(best) ? Number((best * 100).toFixed(2)) : null
    };
  });
}

function distanceToSegment(p, a, b) {
  const ab = sub(b, a);
  const ap = sub(p, a);
  const d = dot(ab, ab) || 1e-9;
  const t = clamp(dot(ap, ab) / d, 0, 1);
  const closest = add(a, scale(ab, t));
  return len(sub(p, closest));
}

/* 跨片段逐帧校验：装备顶点到身体胶囊的最小距离 */
export function checkClips({ skeleton, gear, clips, thresholdCm }) {
  const threshold = Number(thresholdCm) || 1.2;
  const seen = { clearance: Infinity, partId: '', bone: '', clip: '', time: 0 };
  const perPart = new Map();
  const weaponPart = gear.parts.find((p) => p.id === 'weapon');
  const weaponStart = new Map();
  let weaponTravel = 0;
  let frames = 0;
  let samples = 0;
  let penetration = 0;

  clips.forEach((clip) => {
    const step = clip.frames.length > 40 ? 2 : 1;
    for (let f = 0; f < clip.frames.length; f += step) {
      const frame = clip.frames[f];
      const world = poseSkeleton(skeleton, { rot: frame.rot, rootOffset: frame.root });
      const localSeen = { ...seen };
      const rows = perPartClearance({ skeleton, gear, world, seen: localSeen });
      frames += 1;
      samples += rows.length;
      if (localSeen.clearance < seen.clearance) {
        seen.clearance = localSeen.clearance;
        seen.partId = localSeen.partId;
        seen.bone = localSeen.bone;
        seen.clip = clip.name;
        seen.time = Number(frame.t.toFixed(3));
      }
      if (weaponPart) {
        const mats = skinMatrices(skeleton, world);
        const center = partCenterWorld(gear.mesh, weaponPart, mats[weaponPart.boneIndex]);
        const start = weaponStart.get(clip.name);
        if (!start) {
          weaponStart.set(clip.name, center);
        } else {
          weaponTravel = Math.max(weaponTravel, len(sub(center, start)) * 100);
        }
      }
      rows.forEach((row) => {
        if (row.clearanceCm == null) return;
        const prev = perPart.get(row.partId);
        if (!prev || row.clearanceCm < prev.clearanceCm) {
          perPart.set(row.partId, { ...row, clip: clip.name, time: Number(frame.t.toFixed(3)) });
        }
        penetration = Math.max(penetration, Math.max(0, -row.clearanceCm));
      });
    }
  });

  const rows = [...perPart.values()].map((row) => {
    const pen = Math.max(0, -row.clearanceCm);
    const status = pen > threshold ? 'blocker' : pen > 0 || row.clearanceCm <= threshold ? 'warn' : 'pass';
    return { ...row, status };
  });

  return {
    clips: clips.map((c) => c.name),
    thresholdCm: threshold,
    frames,
    samples,
    worst: seen.partId ? {
      partId: seen.partId,
      socket: gear.parts.find((p) => p.id === seen.partId)?.socket || '',
      clip: seen.clip,
      time: seen.time,
      clearanceCm: Number((seen.clearance * 100).toFixed(2)),
      bone: seen.bone
    } : null,
    penetrationCm: Number(penetration.toFixed(2)),
    weaponTravelCm: Number(weaponTravel.toFixed(2)),
    perPart: rows
  };
}

function partCenterWorld(mesh, part, m) {
  let x = 0, y = 0, z = 0;
  const stride = Math.max(1, Math.floor(part.vertexCount / 48));
  let n = 0;
  for (let v = 0; v < part.vertexCount; v += stride) {
    const i = (part.vertexStart + v) * 3;
    const p = transformPoint(m, [mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]]);
    x += p[0]; y += p[1]; z += p[2];
    n += 1;
  }
  return [x / n, y / n, z / n];
}
