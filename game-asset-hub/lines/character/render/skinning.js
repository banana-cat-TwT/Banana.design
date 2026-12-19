/* ------------------------------------------------------------------
   线性混合蒙皮（LBS）· 距离权重 + 骨骼矩阵调色板
------------------------------------------------------------------ */
import {
  identity, multiply, invert, euler, translation, transformPoint, transformDir,
  sub, basisFromY, distancePointSegment, normalize
} from './mat4.js';

function bindMatrix(head, tail) {
  const basis = basisFromY(sub(tail, head));
  return [
    basis.x[0], basis.x[1], basis.x[2], 0,
    basis.y[0], basis.y[1], basis.y[2], 0,
    basis.z[0], basis.z[1], basis.z[2], 0,
    head[0], head[1], head[2], 1
  ];
}

export function computeBindData(skeleton) {
  skeleton.bones.forEach((bone) => {
    bone.bindWorld = bindMatrix(bone.head, bone.tail);
  });
  skeleton.bones.forEach((bone) => {
    bone.invBind = invert(bone.bindWorld);
    bone.bindLocal = bone.parent >= 0
      ? multiply(invert(skeleton.bones[bone.parent].bindWorld), bone.bindWorld)
      : bone.bindWorld;
  });
  skeleton.byName = skeleton.bones.reduce((acc, b) => { acc[b.name] = b; return acc; }, {});
}

export function computeWeights(mesh, skeleton) {
  const n = mesh.vertexCount;
  const idx = new Uint16Array(n * 4);
  const wts = new Float32Array(n * 4);
  let unweighted = 0;
  let maxInfluences = 0;

  mesh.parts.forEach((part) => {
    const boneList = part.bones
      .map((name) => skeleton.byName[name])
      .filter(Boolean);
    if (!boneList.length) {
      // 兜底到最近骨骼
      for (let v = part.vertexStart; v < part.vertexStart + part.vertexCount; v++) {
        const p = [mesh.positions[v * 3], mesh.positions[v * 3 + 1], mesh.positions[v * 3 + 2]];
        let best = 0, bestD = Infinity;
        skeleton.bones.forEach((b, i) => {
          const d = distancePointSegment(p, b.head, b.tail);
          if (d < bestD) { bestD = d; best = i; }
        });
        idx[v * 4] = best;
        wts[v * 4] = 1;
      }
      return;
    }
    for (let v = part.vertexStart; v < part.vertexStart + part.vertexCount; v++) {
      const p = [mesh.positions[v * 3], mesh.positions[v * 3 + 1], mesh.positions[v * 3 + 2]];
      const scored = boneList.map((bone) => {
        const d = distancePointSegment(p, bone.head, bone.tail);
        return { bone, w: 1 / (Math.pow(d + 0.004, 3.4) + 1e-6) };
      });
      scored.sort((a, b) => b.w - a.w);
      const top = scored.slice(0, 4);
      const sum = top.reduce((s, it) => s + it.w, 0) || 1;
      let count = 0;
      top.forEach((it, k) => {
        if (it.w / sum < 0.02) return;
        idx[v * 4 + k] = it.bone.index;
        wts[v * 4 + k] = it.w / sum;
        count += 1;
      });
      if (!count) {
        idx[v * 4] = top[0].bone.index;
        wts[v * 4] = 1;
        count = 1;
      }
      if (!sum || !Number.isFinite(sum)) unweighted += 1;
      maxInfluences = Math.max(maxInfluences, count);
    }
  });

  mesh.skinIdx = idx;
  mesh.skinW = wts;
  return { unweighted, maxInfluences, total: n };
}

export function poseSkeleton(skeleton, pose = {}) {
  const world = new Array(skeleton.bones.length);
  const rot = pose.rot || {};
  skeleton.bones.forEach((bone) => {
    const r = rot[bone.name];
    const local = r ? euler(r[0], r[1], r[2]) : identity();
    let m = multiply(bone.bindLocal, local);
    if (bone.parent >= 0) m = multiply(world[bone.parent], m);
    if (bone.name === 'root' && pose.rootOffset) {
      m = multiply(translation(pose.rootOffset[0], pose.rootOffset[1], pose.rootOffset[2]), m);
    }
    world[bone.index] = m;
  });
  return world;
}

export function skinMatrices(skeleton, world) {
  return skeleton.bones.map((bone, i) => multiply(world[i], bone.invBind));
}

export function skinMesh(mesh, skeleton, world, outPositions, outNormals) {
  const mats = skinMatrices(skeleton, world);
  const n = mesh.vertexCount;
  const pos = mesh.positions;
  const nor = mesh.normals;
  const idx = mesh.skinIdx;
  const wts = mesh.skinW;
  for (let v = 0; v < n; v++) {
    let x = 0, y = 0, z = 0;
    let nx = 0, ny = 0, nz = 0;
    for (let k = 0; k < 4; k++) {
      const w = wts[v * 4 + k];
      if (!w) continue;
      const m = mats[idx[v * 4 + k]];
      if (!m) continue;
      const px = pos[v * 3], py = pos[v * 3 + 1], pz = pos[v * 3 + 2];
      x += (m[0] * px + m[4] * py + m[8] * pz + m[12]) * w;
      y += (m[1] * px + m[5] * py + m[9] * pz + m[13]) * w;
      z += (m[2] * px + m[6] * py + m[10] * pz + m[14]) * w;
      const ax = nor[v * 3], ay = nor[v * 3 + 1], az = nor[v * 3 + 2];
      nx += (m[0] * ax + m[4] * ay + m[8] * az) * w;
      ny += (m[1] * ax + m[5] * ay + m[9] * az) * w;
      nz += (m[2] * ax + m[6] * ay + m[10] * az) * w;
    }
    outPositions[v * 3] = x;
    outPositions[v * 3 + 1] = y;
    outPositions[v * 3 + 2] = z;
    const nl = Math.hypot(nx, ny, nz) || 1;
    outNormals[v * 3] = nx / nl;
    outNormals[v * 3 + 1] = ny / nl;
    outNormals[v * 3 + 2] = nz / nl;
  }
}

export function boneWorldPositions(skeleton, world) {
  const out = {};
  skeleton.bones.forEach((bone) => {
    const m = world[bone.index];
    if (!m) return;
    // 骨骼矩阵的平移即关节点；本地 +Y 轴指向骨尾，长度取绑定长度
    const l = Math.hypot(bone.tail[0] - bone.head[0], bone.tail[1] - bone.head[1], bone.tail[2] - bone.head[2]);
    const head = [m[12], m[13], m[14]];
    const dir = normalize([m[4], m[5], m[6]]);
    const tail = [head[0] + dir[0] * l, head[1] + dir[1] * l, head[2] + dir[2] * l];
    out[bone.name] = { head, tail, dir };
  });
  return out;
}
