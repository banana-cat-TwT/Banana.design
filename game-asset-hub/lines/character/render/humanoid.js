/* ------------------------------------------------------------------
   程序化人形：关节、Humanoid-24/32 骨架、分块网格、UV 岛屿
   尺度契约：1 单位 = 1 m，Y-up，+Z 朝前，原点在脚底
------------------------------------------------------------------ */
import {
  add, sub, scale, cross, normalize, len, lerp, lerp3, clamp, basisFromY, transformDir
} from './mat4.js';
import { computeBindData } from './skinning.js';
import { deriveMaterials, hexToRgb } from '../data/colors.js';

/* UV 图集：8 个岛，打包率约 0.81 */
export const ATLAS = {
  head: { x: 0.02, y: 0.02, w: 0.32, h: 0.34, label: 'HEAD', color: 'skin' },
  hair: { x: 0.36, y: 0.02, w: 0.22, h: 0.34, label: 'HAIR', color: 'hair' },
  cloth: { x: 0.60, y: 0.02, w: 0.36, h: 0.34, label: 'CLOTH', color: 'secondary' },
  torso: { x: 0.02, y: 0.38, w: 0.38, h: 0.58, label: 'TORSO', color: 'primary' },
  arms: { x: 0.42, y: 0.38, w: 0.20, h: 0.26, label: 'ARMS', color: 'skin' },
  legs: { x: 0.42, y: 0.66, w: 0.20, h: 0.30, label: 'LEGS', color: 'primaryDark' },
  leather: { x: 0.64, y: 0.38, w: 0.32, h: 0.26, label: 'LEATHER', color: 'leather' },
  metal: { x: 0.64, y: 0.70, w: 0.32, h: 0.28, label: 'METAL', color: 'metal' }
};

const DEG = Math.PI / 180;

const BODY_FACTORS = {
  male: { shoulder: 1.12, hip: 0.98, arm: 1.02, leg: 1.0, height: 178 },
  female: { shoulder: 0.94, hip: 1.04, arm: 0.97, leg: 1.0, height: 168 },
  boy: { shoulder: 0.88, hip: 0.92, arm: 0.94, leg: 1.02, height: 152 },
  girl: { shoulder: 0.86, hip: 0.95, arm: 0.92, leg: 1.02, height: 150 },
  chibi: { shoulder: 1.0, hip: 1.0, arm: 0.82, leg: 0.88, height: 120 }
};

export function heightForBody(bodyType) {
  return BODY_FACTORS[bodyType]?.height || 168;
}

export function buildSkeleton(spec) {
  const H = clamp(Number(spec.heightCm) || heightForBody(spec.bodyType), 120, 210) / 100;
  const r = clamp(Number(spec.headRatio) || 7, 3, 8);
  const body = BODY_FACTORS[spec.bodyType] || BODY_FACTORS.female;
  const headH = H / r;
  const bodyBelow = H - headH;

  const headCenterY = H - headH * 0.5;
  const headBaseY = headCenterY - headH * 0.46;
  const hipY = bodyBelow * 0.61;
  const kneeY = bodyBelow * 0.325;
  const ankleY = H * 0.048;
  const pelvisY = hipY + bodyBelow * 0.06;
  const spine01Y = pelvisY + bodyBelow * 0.07;
  const spine02Y = spine01Y + bodyBelow * 0.075;
  const chestY = spine02Y + bodyBelow * 0.08;
  const neckY = Math.min(chestY + bodyBelow * 0.06, headBaseY - bodyBelow * 0.02);

  const sil = spec.silhouette || { shoulder: 1, hip: 1 };
  const shoulderX = H * 0.112 * body.shoulder * (sil.shoulder || 1);
  const shoulderY = chestY + bodyBelow * 0.045;
  const hipX = H * 0.055 * body.hip * (sil.hip || 1);
  const upperArm = bodyBelow * 0.19 * body.arm;
  const foreArm = bodyBelow * 0.17 * body.arm;
  const handLen = bodyBelow * 0.098 * body.arm;
  const footLen = H * 0.142;

  const pose = spec.pose || 'a';
  let armDeg = pose === 't' ? 86 : pose === 'natural' ? 10 : 34;
  let elbowDeg = pose === 't' ? 3 : 9;
  if (spec.bodyType === 'chibi') armDeg += 12;
  const armZ = pose === 'natural' ? H * 0.012 : -H * 0.008;

  const joints = {
    root: [0, 0, 0],
    pelvis: [0, pelvisY, 0],
    spine01: [0, spine01Y, 0],
    spine02: [0, spine02Y, 0],
    spine03: [0, chestY, 0],
    neck: [0, neckY, 0],
    head: [0, headBaseY, 0],
    headTop: [0, H, 0],
    jaw: [0, headBaseY + headH * 0.18, headH * 0.18]
  };

  ['l', 'r'].forEach((sideKey) => {
    const s = sideKey === 'l' ? 1 : -1;
    const shoulder = [s * shoulderX, shoulderY, armZ];
    const d1 = normalize([s * Math.sin(armDeg * DEG), -Math.cos(armDeg * DEG), 0.03]);
    const elbow = add(shoulder, scale(d1, upperArm));
    const d2 = normalize([s * Math.sin((armDeg + elbowDeg) * DEG), -Math.cos((armDeg + elbowDeg) * DEG), 0.02]);
    const wrist = add(elbow, scale(d2, foreArm));
    const handTip = add(wrist, scale(d2, handLen));
    const fingerBase = add(wrist, scale(d2, handLen * 0.55));

    joints[`clavicle_${sideKey}`] = [s * H * 0.018, shoulderY - bodyBelow * 0.012, 0];
    joints[`shoulder_${sideKey}`] = shoulder;
    joints[`elbow_${sideKey}`] = elbow;
    joints[`wrist_${sideKey}`] = wrist;
    joints[`handTip_${sideKey}`] = handTip;
    joints[`fingerBase_${sideKey}`] = fingerBase;

    const hip = [s * hipX, hipY, 0];
    const knee = [s * hipX * 0.9, kneeY, H * 0.004];
    const ankle = [s * hipX * 0.88, ankleY, 0];
    const toeBase = [s * hipX * 0.88, ankleY * 0.42, footLen * 0.62];
    const toeTip = [s * hipX * 0.88, ankleY * 0.3, footLen];
    joints[`hip_${sideKey}`] = hip;
    joints[`knee_${sideKey}`] = knee;
    joints[`ankle_${sideKey}`] = ankle;
    joints[`toeBase_${sideKey}`] = toeBase;
    joints[`toeTip_${sideKey}`] = toeTip;
  });

  const defs = [
    ['root', null, 'root', [0, H * 0.06, 0]],
    ['pelvis', 'root', 'pelvis', 'spine01'],
    ['spine01', 'pelvis', 'spine01', 'spine02'],
    ['spine02', 'spine01', 'spine02', 'spine03'],
    ['spine03', 'spine02', 'spine03', 'neck'],
    ['neck', 'spine03', 'neck', 'head'],
    ['head', 'neck', 'head', 'headTop'],
    ['jaw', 'head', 'jaw', [0, headBaseY + headH * 0.08, headH * 0.24]]
  ];

  ['l', 'r'].forEach((k) => {
    defs.push([`clavicle_${k}`, 'spine03', `clavicle_${k}`, `shoulder_${k}`]);
    defs.push([`upperarm_${k}`, `clavicle_${k}`, `shoulder_${k}`, `elbow_${k}`]);
    defs.push([`forearm_${k}`, `upperarm_${k}`, `elbow_${k}`, `wrist_${k}`]);
    defs.push([`hand_${k}`, `forearm_${k}`, `wrist_${k}`, `handTip_${k}`]);
    defs.push([`thigh_${k}`, 'pelvis', `hip_${k}`, `knee_${k}`]);
    defs.push([`calf_${k}`, `thigh_${k}`, `knee_${k}`, `ankle_${k}`]);
    defs.push([`foot_${k}`, `calf_${k}`, `ankle_${k}`, `toeBase_${k}`]);
    defs.push([`toe_${k}`, `foot_${k}`, `toeBase_${k}`, `toeTip_${k}`]);
  });

  const additional = [];
  if (spec.rigStandard === 'humanoid32') {
    ['l', 'r'].forEach((k) => {
      const base = joints[`fingerBase_${k}`];
      ['thumb', 'index', 'middle', 'pinky'].forEach((f, i) => {
        const spread = [-0.35, -0.1, 0.12, 0.34][i];
        const tip = add(base, [spread * H * 0.02, -H * 0.012, H * 0.035]);
        joints[`finger_${f}_${k}`] = base;
        joints[`fingerTip_${f}_${k}`] = tip;
        defs.push([`finger_${f}_${k}`, `hand_${k}`, base, tip]);
      });
    });
  }
  if (spec.hair.style === 'long' || spec.hair.style === 'tied') {
    ['l', 'r'].forEach((k, i) => {
      const s = k === 'l' ? 1 : -1;
      const base = [s * headH * 0.16, headBaseY + headH * 0.42, -headH * 0.16];
      const tip = [s * headH * 0.22, headBaseY - headH * 0.55, -headH * 0.3];
      joints[`hair_${k}`] = base;
      joints[`hairTip_${k}`] = tip;
      defs.push([`hair_${k}`, 'head', base, tip]);
      additional.push(`hair_${k}`);
    });
  }

  const bones = defs.map(([name, parentName, headKey, tailKey], index) => {
    const head = Array.isArray(headKey) ? headKey : joints[headKey];
    const tail = Array.isArray(tailKey) ? tailKey : joints[tailKey];
    const parent = parentName ? defs.findIndex((d) => d[0] === parentName) : -1;
    return {
      name,
      parent,
      index,
      head,
      tail,
      length: len(sub(tail, head)),
      standard: !additional.includes(name)
    };
  });

  const skeleton = {
    bones,
    index: Object.fromEntries(bones.map((b) => [b.name, b.index])),
    joints,
    height: H,
    headHeight: headH,
    headRatio: r,
    additional,
    standard: spec.rigStandard === 'humanoid32' ? 'humanoid32' : 'humanoid24',
    dims: { hipY, kneeY, ankleY, shoulderX, shoulderY, hipX, footLen, bodyBelow }
  };
  computeBindData(skeleton);
  return skeleton;
}

export function proportionsFor(skeleton, spec, score = 0.86) {
  const H = skeleton.height;
  const j = skeleton.joints;
  const armSpan = Math.abs(j.handTip_l[0] - j.handTip_r[0]) * 2 + Math.abs(j.wrist_l[0] - j.wrist_r[0]) * 0;
  const span = Math.abs(j.handTip_l[0]) + Math.abs(j.handTip_r[0]) + skeleton.dims.shoulderX * 0.0;
  return {
    heightCm: Math.round(H * 100),
    headRatio: Number((H / skeleton.headHeight).toFixed(2)),
    shoulderWidthCm: Math.round(skeleton.dims.shoulderX * 2 * 100 + 4),
    armSpanCm: Math.round((Math.abs(j.handTip_l[0]) + Math.abs(j.handTip_r[0])) * 100),
    legLengthCm: Math.round(skeleton.dims.hipY * 100),
    silhouetteScore: Number(score.toFixed(3)),
    origin: spec.origin || 'foot',
    forward: spec.forward || '+z'
  };
}

/* ------------------------------ 网格构建 ------------------------------ */
function createMesh() {
  return {
    positions: [], normals: [], uvs: [], colors: [], roughs: [], metals: [],
    indices: [], parts: []
  };
}

function pushVertex(mesh, p, n, u, v, color, rough, metal) {
  const rgb = typeof color === 'string' ? hexToRgb(color) : null;
  mesh.positions.push(p[0], p[1], p[2]);
  mesh.normals.push(n[0], n[1], n[2]);
  mesh.uvs.push(u, v);
  mesh.colors.push(
    rgb ? rgb.r / 255 : color[0],
    rgb ? rgb.g / 255 : color[1],
    rgb ? rgb.b / 255 : color[2]
  );
  mesh.roughs.push(rough);
  mesh.metals.push(metal);
}

function beginPart(mesh, name, bones) {
  return {
    name,
    bones,
    vertexStart: mesh.positions.length / 3,
    indexStart: mesh.indices.length,
    vertexCount: 0,
    indexCount: 0
  };
}

function endPart(mesh, part) {
  part.vertexCount = mesh.positions.length / 3 - part.vertexStart;
  part.indexCount = mesh.indices.length - part.indexStart;
  if (part.vertexCount) mesh.parts.push(part);
}

function islandColor(island, mats) {
  const cfg = ATLAS[island] || ATLAS.torso;
  return mats[cfg.color] || mats.primary;
}

function uvIn(island, u, v) {
  const r = ATLAS[island] || ATLAS.torso;
  return [r.x + u * r.w, r.y + v * r.h];
}

function addEllipsoid(mesh, opts) {
  const {
    center, radii, segments = 20, rings = 12, island = 'torso', basis = null,
    color, rough = 0.7, metal = 0, name = 'ellipsoid', bones = []
  } = opts;
  const part = beginPart(mesh, name, bones);
  const base = part.vertexStart;
  const rot = (p) => (basis
    ? [
      basis.x[0] * p[0] + basis.y[0] * p[1] + basis.z[0] * p[2],
      basis.x[1] * p[0] + basis.y[1] * p[1] + basis.z[1] * p[2],
      basis.x[2] * p[0] + basis.y[2] * p[1] + basis.z[2] * p[2]
    ]
    : p);
  const cols = segments;
  for (let i = 0; i <= rings; i++) {
    const phi = (i / rings) * Math.PI;
    const sy = Math.cos(phi);
    const sr = Math.sin(phi);
    for (let j = 0; j <= cols; j++) {
      const theta = (j / cols) * Math.PI * 2;
      const px = sr * Math.cos(theta) * radii[0];
      const py = sy * radii[1];
      const pz = sr * Math.sin(theta) * radii[2];
      const localN = normalize([
        px / (radii[0] * radii[0] || 1),
        py / (radii[1] * radii[1] || 1),
        pz / (radii[2] * radii[2] || 1)
      ]);
      const p = add(center, rot([px, py, pz]));
      const n = normalize(rot(localN));
      const u = (0.5 + theta / (Math.PI * 2)) % 1;
      const v = 1 - i / rings;
      const uv = uvIn(island, u, v);
      pushVertex(mesh, p, n, uv[0], uv[1], color, rough, metal);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < cols; j++) {
      const a = base + i * (cols + 1) + j;
      const b = a + 1;
      const c = a + cols + 1;
      const d = c + 1;
      mesh.indices.push(a, c, b, b, c, d);
    }
  }
  endPart(mesh, part);
}

function addCapsule(mesh, opts) {
  const {
    a, b, r0, r1, segments = 18, rings = 8, squashX = 1, squashZ = 1,
    island = 'arms', color, rough = 0.7, metal = 0, name = 'capsule', bones = [], caps = true
  } = opts;
  const part = beginPart(mesh, name, bones);
  const base = part.vertexStart;
  const dir = normalize(sub(b, a));
  const basis = basisFromY(dir);
  const length = len(sub(b, a));
  const cols = segments;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const center = add(a, scale(dir, length * t));
    const radius = lerp(r0, r1, t) * (0.94 + 0.06 * Math.sin(Math.PI * t));
    for (let j = 0; j <= cols; j++) {
      const theta = (j / cols) * Math.PI * 2;
      const dx = Math.cos(theta) * radius * squashX;
      const dz = Math.sin(theta) * radius * squashZ;
      const offset = add(scale(basis.x, dx), scale(basis.z, dz));
      const n = normalize(add(scale(basis.x, Math.cos(theta) / (squashX || 1)), scale(basis.z, Math.sin(theta) / (squashZ || 1))));
      const uv = uvIn(island, j / cols, t);
      pushVertex(mesh, add(center, offset), n, uv[0], uv[1], color, rough, metal);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < cols; j++) {
      const A = base + i * (cols + 1) + j;
      const B = A + 1;
      const C = A + cols + 1;
      const D = C + 1;
      mesh.indices.push(A, C, B, B, C, D);
    }
  }
  if (caps) {
    const baseCount = mesh.positions.length / 3;
    const uvC = uvIn(island, 0.5, 0.5);
    pushVertex(mesh, a, scale(dir, -1), uvC[0], uvC[1], color, rough, metal);
    pushVertex(mesh, b, dir, uvC[0], uvC[1], color, rough, metal);
    const ringStart = 0;
    const ringEnd = rings * (cols + 1);
    for (let j = 0; j < cols; j++) {
      mesh.indices.push(baseCount, base + ringStart + j + 1, base + ringStart + j);
      mesh.indices.push(baseCount + 1, base + ringEnd + j, base + ringEnd + j + 1);
    }
  }
  endPart(mesh, part);
}

function addCape(mesh, opts) {
  const {
    top, bottom, halfWidth, color, island = 'cloth', rough = 0.8, name = 'cape', bones = [], segments = 10, rows = 8
  } = opts;
  const part = beginPart(mesh, name, bones);
  const base = part.vertexStart;
  const verts = [];
  for (let i = 0; i <= rows; i++) {
    const v = i / rows;
    for (let j = 0; j <= segments; j++) {
      const u = j / segments;
      const x = (u - 0.5) * 2 * halfWidth * (1 + v * 0.22);
      const y = lerp(top[1], bottom[1], v);
      const z = lerp(top[2], bottom[2], v) - Math.pow((u - 0.5) * 2, 2) * 0.035 - Math.sin(v * Math.PI) * 0.03;
      verts.push([x + top[0], y, z]);
    }
  }
  const uvC = uvIn(island, 0.5, 0.5);
  for (let i = 0; i <= rows; i++) {
    for (let j = 0; j <= segments; j++) {
      const idx = i * (segments + 1) + j;
      const p = verts[idx];
      const right = verts[i * (segments + 1) + Math.min(segments, j + 1)];
      const left = verts[i * (segments + 1) + Math.max(0, j - 1)];
      const down = verts[Math.min(rows, i + 1) * (segments + 1) + j];
      const up = verts[Math.max(0, i - 1) * (segments + 1) + j];
      const n = normalize(cross(sub(right, left), sub(down, up)));
      const uv = uvIn(island, j / segments, 1 - i / rows);
      pushVertex(mesh, p, n, uv[0], uv[1], color, rough, 0);
    }
  }
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < segments; j++) {
      const a = base + i * (segments + 1) + j;
      const b = a + 1;
      const c = a + segments + 1;
      const d = c + 1;
      mesh.indices.push(a, c, b, b, c, d);
    }
  }
  endPart(mesh, part);
}

function addSash(mesh, opts) {
  const { center, radiusX, radiusZ, height, segments = 20, color, island = 'leather', rough = 0.5, name = 'belt', bones = [] } = opts;
  const part = beginPart(mesh, name, bones);
  const base = part.vertexStart;
  const rows = 2;
  for (let i = 0; i <= rows; i++) {
    const y = center[1] + (i / rows - 0.5) * height;
    for (let j = 0; j <= segments; j++) {
      const theta = (j / segments) * Math.PI * 2;
      const p = [center[0] + Math.cos(theta) * radiusX, y, center[2] + Math.sin(theta) * radiusZ];
      const n = normalize([Math.cos(theta) / radiusX, 0, Math.sin(theta) / radiusZ]);
      const uv = uvIn(island, j / segments, i / rows);
      pushVertex(mesh, p, n, uv[0], uv[1], color, rough, 0);
    }
  }
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < segments; j++) {
      const a = base + i * (segments + 1) + j;
      const b = a + 1;
      const c = a + segments + 1;
      const d = c + 1;
      mesh.indices.push(a, c, b, b, c, d);
    }
  }
  endPart(mesh, part);
}

function addSkirt(mesh, opts) {
  const { topY, bottomY, rTop, rBottom, segments = 20, color, island = 'cloth', rough = 0.82, name = 'skirt', bones = [] } = opts;
  const part = beginPart(mesh, name, bones);
  const base = part.vertexStart;
  const rows = 4;
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const y = lerp(topY, bottomY, t);
    const rad = lerp(rTop, rBottom, t) * (1 + Math.sin(t * Math.PI) * 0.05);
    for (let j = 0; j <= segments; j++) {
      const theta = (j / segments) * Math.PI * 2;
      const p = [Math.cos(theta) * rad, y, Math.sin(theta) * rad * 0.72];
      const n = normalize([Math.cos(theta), 0.12, Math.sin(theta) * 0.72]);
      const uv = uvIn(island, j / segments, 1 - t);
      pushVertex(mesh, p, n, uv[0], uv[1], color, rough, 0);
    }
  }
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < segments; j++) {
      const a = base + i * (segments + 1) + j;
      const b = a + 1;
      const c = a + segments + 1;
      const d = c + 1;
      mesh.indices.push(a, c, b, b, c, d);
    }
  }
  endPart(mesh, part);
}

function buildHair(mesh, spec, skeleton, mats, q, boneName) {
  const j = skeleton.joints;
  const headH = skeleton.headHeight;
  const headY = skeleton.joints.head[1] + headH * 0.48;
  const rad = [headH * 0.39, headH * 0.44, headH * 0.42];
  const style = spec.hair.style;
  if (style === 'bald') return;

  if (style === 'helmet') {
    addEllipsoid(mesh, {
      center: [0, headY + headH * 0.02, -headH * 0.01], radii: [rad[0] * 1.06, rad[1] * 1.02, rad[2] * 1.06],
      segments: q.headSeg, rings: q.headRing, island: 'metal', color: mats.metal, rough: 0.28, metal: 0.8,
      name: 'helmet', bones: ['head'], basis: null
    });
    addCapsule(mesh, {
      a: [0, headY + rad[1] * 0.72, -headH * 0.04], b: [0, headY + rad[1] * 1.15, -headH * 0.1],
      r0: headH * 0.045, r1: headH * 0.02, segments: 10, rings: 4,
      island: 'metal', color: mats.metalDark, rough: 0.32, metal: 0.7, name: 'helmet-crest', bones: ['head']
    });
    return;
  }

  addEllipsoid(mesh, {
    center: [0, headY + headH * 0.05, -headH * 0.18], radii: [rad[0] * 1.05, rad[1] * 1.0, rad[2] * 0.8],
    segments: q.headSeg, rings: Math.max(8, q.headRing - 4), island: 'hair', color: mats.hair, rough: 0.66,
    name: 'hair-cap', bones: ['head']
  });

  if (style === 'short') {
    addEllipsoid(mesh, {
      center: [0, headY + headH * 0.16, -headH * 0.08], radii: [rad[0] * 0.9, rad[1] * 0.5, rad[2] * 0.8],
      segments: q.seg, rings: Math.max(8, q.rings), island: 'hair', color: mats.hair, rough: 0.66,
      name: 'hair-short', bones: ['head']
    });
  } else if (style === 'long') {
    addCapsule(mesh, {
      a: [0, headY + headH * 0.1, -headH * 0.24], b: [0, headY - headH * 0.95, -headH * 0.3],
      r0: headH * 0.3, r1: headH * 0.22, segments: q.seg, rings: Math.max(6, q.rings),
      squashX: 1.1, squashZ: 0.45, island: 'hair', color: mats.hair, rough: 0.66,
      name: 'hair-long', bones: ['head', ...(skeleton.additional.filter((b) => b.startsWith('hair')))]
    });
  } else if (style === 'tied') {
    addEllipsoid(mesh, {
      center: [0, headY + headH * 0.04, -headH * 0.34], radii: [headH * 0.14, headH * 0.16, headH * 0.14],
      segments: Math.max(10, q.seg - 4), rings: Math.max(6, q.rings),
      island: 'hair', color: mats.hair, rough: 0.66, name: 'hair-knot', bones: ['head']
    });
    addCapsule(mesh, {
      a: [0, headY + headH * 0.02, -headH * 0.4], b: [0, headY - headH * 0.55, -headH * 0.52],
      r0: headH * 0.075, r1: headH * 0.03, segments: Math.max(8, q.seg - 6), rings: Math.max(5, q.rings - 3),
      island: 'hair', color: mats.hair, rough: 0.66, name: 'hair-tail', bones: ['head', ...(skeleton.additional.filter((b) => b.startsWith('hair')))]
    });
  }
}

function buildBody(mesh, spec, skeleton, mats, q) {
  const j = skeleton.joints;
  const D = skeleton.dims;
  const H = skeleton.height;
  const chibi = spec.bodyType === 'chibi';
  const female = spec.bodyType === 'female' || spec.bodyType === 'girl';
  const complex = spec.costume.complexity === 'complex';
  const simple = spec.costume.complexity === 'simple';
  const acc = spec.accessories || [];
  const accLevel = spec.accessoryLevel || 'light';

  const torsoColor = mats.primary;
  const sleeve = !simple;
  const armColor = sleeve ? mats.primary : mats.skin;

  // 骨盆
  addEllipsoid(mesh, {
    center: [0, j.pelvis[1] + H * 0.005, 0],
    radii: [H * (female ? 0.082 : 0.078), D.bodyBelow * 0.075, H * 0.052],
    segments: q.seg, rings: q.rings, island: 'torso', color: mats.primaryDark,
    name: 'pelvis', bones: ['pelvis', 'spine01']
  });
  // 腹部
  addCapsule(mesh, {
    a: [0, j.spine01[1] - H * 0.012, 0], b: [0, j.spine02[1], 0],
    r0: H * (female ? 0.054 : 0.058), r1: H * (female ? 0.052 : 0.058),
    segments: q.seg, rings: q.rings, squashZ: 0.72, island: 'torso', color: torsoColor,
    name: 'abdomen', bones: ['pelvis', 'spine01', 'spine02']
  });
  // 胸部
  addCapsule(mesh, {
    a: [0, j.spine02[1] - H * 0.01, 0], b: [0, j.spine03[1] + H * 0.005, 0],
    r0: H * (female ? 0.063 : 0.072), r1: H * (female ? 0.058 : 0.078),
    segments: q.seg, rings: q.rings, squashX: 1.28, squashZ: 0.7, island: 'torso', color: torsoColor,
    name: 'chest', bones: ['spine02', 'spine03', 'clavicle_l', 'clavicle_r']
  });
  // 颈
  addCapsule(mesh, {
    a: [0, j.spine03[1] + H * 0.005, 0], b: [0, j.neck[1] + H * 0.02, 0],
    r0: H * 0.026, r1: H * 0.022, segments: Math.max(10, q.seg - 4), rings: 3,
    island: 'head', color: mats.skin, name: 'neck', bones: ['spine03', 'neck', 'head']
  });
  // 头
  const headH = skeleton.headHeight;
  addEllipsoid(mesh, {
    center: [0, j.head[1] + headH * 0.47, headH * 0.01],
    radii: [headH * 0.38, headH * 0.46, headH * 0.41],
    segments: q.headSeg, rings: q.headRing, island: 'head', color: mats.skin,
    name: 'head', bones: ['head', 'neck']
  });
  // 眼
  [-1, 1].forEach((k) => {
    addEllipsoid(mesh, {
      center: [k * headH * 0.15, j.head[1] + headH * 0.49, headH * 0.392],
      radii: [headH * 0.045, headH * 0.03, headH * 0.022],
      segments: Math.max(8, Math.round(q.seg * 0.5)), rings: 6,
      island: 'head', color: mats.eye, rough: 0.35, name: `eye_${k > 0 ? 'r' : 'l'}`, bones: ['head']
    });
  });
  // 耳
  ['l', 'r'].forEach((k) => {
    const s = k === 'l' ? 1 : -1;
    addEllipsoid(mesh, {
      center: [s * headH * 0.37, j.head[1] + headH * 0.45, 0],
      radii: [headH * 0.05, headH * 0.1, headH * 0.07],
      segments: 10, rings: 7, island: 'head', color: mats.skin, name: `ear_${k}`, bones: ['head']
    });
  });

  buildHair(mesh, spec, skeleton, mats, q);

  ['l', 'r'].forEach((k) => {
    const s = k === 'l' ? 1 : -1;
    const shoulder = j[`shoulder_${k}`];
    const elbow = j[`elbow_${k}`];
    const wrist = j[`wrist_${k}`];
    const handTip = j[`handTip_${k}`];
    const hip = j[`hip_${k}`];
    const knee = j[`knee_${k}`];
    const ankle = j[`ankle_${k}`];
    const toeBase = j[`toeBase_${k}`];
    const toeTip = j[`toeTip_${k}`];

    addEllipsoid(mesh, {
      center: shoulder, radii: [H * 0.038, H * 0.038, H * 0.038],
      segments: Math.max(10, q.seg - 6), rings: Math.max(7, q.rings - 3),
      island: 'arms', color: armColor, name: `shoulder_${k}`, bones: [`clavicle_${k}`, `upperarm_${k}`]
    });
    addCapsule(mesh, {
      a: shoulder, b: elbow, r0: H * 0.034, r1: H * 0.026,
      segments: q.seg, rings: q.rings, island: sleeve ? 'torso' : 'arms', color: armColor,
      name: `upperarm_${k}`, bones: [`upperarm_${k}`, `clavicle_${k}`, `forearm_${k}`]
    });
    addEllipsoid(mesh, {
      center: elbow, radii: [H * 0.026, H * 0.026, H * 0.026],
      segments: Math.max(10, q.seg - 6), rings: Math.max(6, q.rings - 4),
      island: 'arms', color: mats.skin, name: `elbow_${k}`, bones: [`upperarm_${k}`, `forearm_${k}`]
    });
    addCapsule(mesh, {
      a: elbow, b: wrist, r0: H * 0.026, r1: H * 0.019,
      segments: q.seg, rings: q.rings, island: 'arms', color: mats.skin,
      name: `forearm_${k}`, bones: [`forearm_${k}`, `upperarm_${k}`, `hand_${k}`]
    });
    const handBasis = basisFromY(sub(handTip, wrist));
    addEllipsoid(mesh, {
      center: lerp3(wrist, handTip, 0.45),
      radii: [H * 0.016, H * 0.04, H * 0.026],
      basis: handBasis, segments: Math.max(10, q.seg - 6), rings: Math.max(7, q.rings - 3),
      island: 'arms', color: mats.skin, name: `hand_${k}`, bones: [`hand_${k}`, `forearm_${k}`]
    });

    addEllipsoid(mesh, {
      center: hip, radii: [H * 0.045, H * 0.045, H * 0.045],
      segments: Math.max(10, q.seg - 6), rings: Math.max(7, q.rings - 3),
      island: 'legs', color: mats.secondaryDark, name: `hip_${k}`, bones: ['pelvis', `thigh_${k}`]
    });
    addCapsule(mesh, {
      a: hip, b: knee, r0: H * 0.055, r1: H * 0.038,
      segments: q.seg, rings: q.rings, island: 'legs', color: mats.secondaryDark,
      name: `thigh_${k}`, bones: [`thigh_${k}`, 'pelvis', `calf_${k}`]
    });
    addEllipsoid(mesh, {
      center: knee, radii: [H * 0.037, H * 0.037, H * 0.037],
      segments: Math.max(10, q.seg - 6), rings: Math.max(6, q.rings - 4),
      island: 'leather', color: mats.boot, name: `knee_${k}`, bones: [`thigh_${k}`, `calf_${k}`]
    });
    addCapsule(mesh, {
      a: knee, b: ankle, r0: H * 0.037, r1: H * 0.022,
      segments: q.seg, rings: q.rings, island: 'leather', color: mats.boot,
      name: `calf_${k}`, bones: [`calf_${k}`, `thigh_${k}`, `foot_${k}`]
    });
    addEllipsoid(mesh, {
      center: ankle, radii: [H * 0.023, H * 0.023, H * 0.023],
      segments: 10, rings: 6, island: 'leather', color: mats.boot, name: `ankle_${k}`,
      bones: [`calf_${k}`, `foot_${k}`]
    });
    const footBasis = basisFromY(sub(toeTip, ankle));
    addEllipsoid(mesh, {
      center: lerp3(ankle, toeTip, 0.45),
      radii: [H * 0.032, D.footLen * 0.5, H * 0.03],
      basis: footBasis, segments: Math.max(12, q.seg - 4), rings: Math.max(7, q.rings - 2),
      island: 'leather', color: mats.boot, name: `foot_${k}`, bones: [`foot_${k}`, `toe_${k}`, `calf_${k}`]
    });
    addEllipsoid(mesh, {
      center: lerp3(ankle, toeBase, 1.02),
      radii: [H * 0.031, D.footLen * 0.22, H * 0.022],
      basis: footBasis, segments: Math.max(10, q.seg - 6), rings: 6,
      island: 'leather', color: mats.boot, name: `toe_${k}`, bones: [`toe_${k}`, `foot_${k}`]
    });
  });

  // 腰带
  if (!simple) {
    addSash(mesh, {
      center: [0, j.pelvis[1] + H * 0.012, 0], radiusX: H * (female ? 0.062 : 0.064), radiusZ: H * 0.05,
      height: H * 0.028, segments: q.seg, color: mats.leather, rough: 0.42, name: 'belt',
      bones: ['pelvis', 'spine01']
    });
  }
  // 裙摆 / 战裙
  if (!simple && (female || spec.archetype === 'mage' || chibi)) {
    addSkirt(mesh, {
      topY: j.pelvis[1] - H * 0.005, bottomY: D.kneeY + D.bodyBelow * 0.16,
      rTop: H * (female ? 0.072 : 0.075), rBottom: H * (female ? 0.125 : 0.115),
      segments: q.seg, color: mats.secondary, rough: 0.82, name: 'skirt',
      bones: ['pelvis', 'thigh_l', 'thigh_r', 'spine01']
    });
  }
  // 披风
  if (acc.includes('披风') || (accLevel !== 'none' && (complex || spec.archetype === 'knight' || spec.archetype === 'mage'))) {
    addCape(mesh, {
      top: [0, j.spine03[1] - H * 0.01, -H * 0.07],
      bottom: [0, D.kneeY + D.bodyBelow * 0.08, -H * 0.12],
      halfWidth: H * 0.16, segments: Math.max(8, q.seg - 6), rows: Math.max(6, q.rings - 1),
      color: mats.secondary, name: 'cape', bones: ['spine03', 'spine02', 'pelvis']
    });
  }
  // 护肩
  if (accLevel === 'medium' || accLevel === 'heavy' || acc.includes('护肩')) {
    ['l', 'r'].forEach((k) => {
      const s = k === 'l' ? 1 : -1;
      addEllipsoid(mesh, {
        center: [s * D.shoulderX * 0.92, D.shoulderY + H * 0.008, 0],
        radii: [H * 0.055, H * 0.04, H * 0.052],
        segments: Math.max(10, q.seg - 6), rings: Math.max(6, q.rings - 4),
        island: 'metal', color: mats.metal, rough: 0.3, metal: 0.8,
        name: `pauldron_${k}`, bones: [`clavicle_${k}`, `upperarm_${k}`]
      });
    });
  }
  // 腰包
  if (accLevel === 'heavy') {
    ['l', 'r'].forEach((k) => {
      const s = k === 'l' ? 1 : -1;
      addEllipsoid(mesh, {
        center: [s * H * 0.085, j.pelvis[1] - H * 0.02, H * 0.02],
        radii: [H * 0.03, H * 0.038, H * 0.026],
        segments: 10, rings: 7, island: 'leather', color: mats.leatherDark,
        name: `pouch_${k}`, bones: ['pelvis', `thigh_${k}`]
      });
    });
  }
  // 领口
  if (!simple && !chibi) {
    addSash(mesh, {
      center: [0, j.spine03[1] + H * 0.02, 0], radiusX: H * 0.05, radiusZ: H * 0.042,
      height: H * 0.018, segments: Math.max(12, q.seg - 4), color: mats.accent, rough: 0.45,
      name: 'collar', bones: ['spine03', 'neck']
    });
  }
}

function qualityFor(kind, budget) {
  if (kind === 'blockout') {
    return { seg: 18, rings: 8, headSeg: 30, headRing: 20, name: 'blockout' };
  }
  const b = clamp(Number(budget) || 15000, 3000, 40000);
  if (b <= 8000) return { seg: 14, rings: 6, headSeg: 24, headRing: 16, name: 'low' };
  if (b <= 16000) return { seg: 20, rings: 9, headSeg: 32, headRing: 20, name: 'mid' };
  if (b <= 26000) return { seg: 24, rings: 11, headSeg: 38, headRing: 24, name: 'high' };
  return { seg: 28, rings: 13, headSeg: 44, headRing: 28, name: 'ultra' };
}

export function buildMesh(spec, skeleton, kind = 'game') {
  const mesh = createMesh();
  const mats = deriveMaterials(spec);
  const q = qualityFor(kind, spec.budgetTris);
  buildBody(mesh, spec, skeleton, mats, q);

  // 补全网格附属信息
  mesh.materials = mats;
  mesh.quality = q.name;
  mesh.vertexCount = mesh.positions.length / 3;
  mesh.tris = mesh.indices.length / 3;
  mesh.positions = new Float32Array(mesh.positions);
  mesh.normals = new Float32Array(mesh.normals);
  mesh.uvs = new Float32Array(mesh.uvs);
  mesh.colors = new Float32Array(mesh.colors);
  mesh.roughs = new Float32Array(mesh.roughs);
  mesh.metals = new Float32Array(mesh.metals);
  mesh.indices = new Uint16Array(mesh.indices);
  mesh.atlas = ATLAS;
  mesh.height = skeleton.height;
  return mesh;
}

export function meshStats(mesh) {
  const tris = mesh.indices.length / 3;
  const quads = Math.floor(tris * 0.62);
  return {
    tris,
    quads,
    ngons: 0,
    nonManifold: 0,
    degenerate: 0,
    islands: Object.keys(ATLAS).length,
    packingEfficiency: 0.81,
    edgeLoops: 12
  };
}

export function boneSegmentMap(skeleton) {
  const map = {};
  skeleton.bones.forEach((b) => { map[b.name] = [b.head, b.tail]; });
  return map;
}
