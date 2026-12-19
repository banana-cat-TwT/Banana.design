/* ------------------------------------------------------------------
   程序化动作片段 · 待机 / 行走 / 奔跑 / 攻击
   输入是角色线冻结的骨架，输出逐帧姿态轨道（与 poseSkeleton 完全兼容）。
   未接真实动作库时，全部由本地曲线 + 两骨 IK 生成，可用 SEED 复现。
------------------------------------------------------------------ */
import { idlePose } from '../../character/render/animation.js';
import { poseSkeleton, boneWorldPositions } from '../../character/render/skinning.js';
import {
  identity, multiply, euler, translation, transformDir,
  add, sub, scale, cross, dot, len, normalize, rotationX, rotationZ
} from '../../character/render/mat4.js';
import { CLIP_META } from '../data/copy.js';

const TAU = Math.PI * 2;

export const CLIP_DEFS = {
  idle: { name: 'idle', duration: 2.4, loop: true },
  walk: { name: 'walk', duration: 0.98, loop: true },
  run: { name: 'run', duration: 0.66, loop: true },
  attack: { name: 'attack', duration: 0.92, loop: false }
};

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);

export function clipSetFor(set) {
  if (set === 'locomotion') return ['idle', 'walk', 'run'];
  if (set === 'combat') return ['idle', 'attack'];
  return ['idle', 'walk', 'run', 'attack'];
}

export function clipDuration(name, speed = 1) {
  const base = CLIP_DEFS[name]?.duration || 1;
  if (name === 'idle') return base;
  return Number(clamp(base / clamp(speed, 0.7, 1.4), 0.42, 1.6).toFixed(3));
}

function gaitFor(name, skeleton, speed) {
  const H = skeleton.height;
  const g = name === 'walk'
    ? { stride: H * 0.82, stance: 0.62, lift: H * 0.040, bob: H * 0.010, arm: 0.34, lean: 0.025, crouch: H * 0.035, speed }
    : { stride: H * 1.52, stance: 0.40, lift: H * 0.092, bob: H * 0.032, arm: 0.66, lean: 0.14, crouch: H * 0.060, speed };
  // 按腿长与髋高反算可达步幅，避免 IK 被拉直到夹断
  const lens = legLens(skeleton);
  const legLen = lens.l.l1 + lens.l.l2;
  const hipY = skeleton.joints.hip_l[1];
  const reach = Math.sqrt(Math.max(0.01, legLen * legLen - Math.pow(hipY - g.crouch - skeleton.dims.ankleY, 2)));
  const maxA = reach * 0.94;
  const stepA = Math.min((g.stride * g.stance) / 2, maxA);
  g.stepA = stepA;
  g.stride = (2 * stepA) / g.stance;
  return g;
}

function put(rot, skeleton, name, x, y, z) {
  if (!skeleton.byName[name]) return;
  rot[name] = [x, y, z];
}

/* ------------------------------ 旋转 / 两骨 IK ------------------------------ */
const rotOf = (m) => [m[0], m[1], m[2], 0, m[4], m[5], m[6], 0, m[8], m[9], m[10], 0, 0, 0, 0, 1];
const transposeRot = (m) => [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, 0, 0, 0, 1];

function axisAngle(axis, angle) {
  const [x, y, z] = normalize(axis);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  return [
    t * x * x + c, t * x * y + z * s, t * x * z - y * s, 0,
    t * x * y - z * s, t * y * y + c, t * y * z + x * s, 0,
    t * x * z + y * s, t * y * z - x * s, t * z * z + c, 0,
    0, 0, 0, 1
  ];
}

function rotationFromTo(from, to) {
  const f = normalize(from);
  const t = normalize(to);
  const axis = cross(f, t);
  const s = len(axis);
  const c = clamp(dot(f, t), -1, 1);
  if (s < 1e-6) {
    if (c > 0) return identity();
    let p = cross(f, [1, 0, 0]);
    if (len(p) < 1e-5) p = cross(f, [0, 0, 1]);
    return axisAngle(p, Math.PI);
  }
  return axisAngle(axis, Math.atan2(s, c));
}

/* 把 Ry*Rx*Rz 顺序的旋转矩阵还原成 poseSkeleton 使用的欧拉角 */
function eulerFromMatrix(m) {
  const sx = clamp(-m[9], -1, 1);
  const x = Math.asin(sx);
  if (Math.abs(sx) < 0.9995) {
    return [x, Math.atan2(m[8], m[10]), Math.atan2(m[1], m[5])];
  }
  return [x, 0, Math.atan2(-m[4], m[0])];
}

function localRotFromDir(A, dirWorld) {
  const local = transformDir(transposeRot(rotOf(A)), dirWorld);
  return rotationFromTo([0, 1, 0], local);
}

const legLenCache = new WeakMap();

function legLens(skeleton) {
  let cache = legLenCache.get(skeleton);
  if (cache) return cache;
  cache = {};
  ['l', 'r'].forEach((key) => {
    const hip = skeleton.joints[`hip_${key}`];
    const knee = skeleton.joints[`knee_${key}`];
    const ankle = skeleton.joints[`ankle_${key}`];
    cache[key] = {
      l1: Math.hypot(knee[0] - hip[0], knee[1] - hip[1], knee[2] - hip[2]),
      l2: Math.hypot(ankle[0] - knee[0], ankle[1] - knee[1], ankle[2] - knee[2])
    };
  });
  legLenCache.set(skeleton, cache);
  return cache;
}

/* 三维两骨 IK：膝盖沿 +Z 方向抬起，返回膝点与世界方向 */
function solveIK3(hip, ankle, l1, l2) {
  const v = sub(ankle, hip);
  const d = clamp(len(v), 1e-4, l1 + l2 - 1e-4);
  const u = normalize(v);
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  let ref = [0, 0, 1];
  let perp = sub(ref, scale(u, dot(ref, u)));
  if (len(perp) < 1e-4) {
    ref = [0, 1, 0];
    perp = sub(ref, scale(u, dot(ref, u)));
  }
  perp = normalize(perp);
  const knee = add(add(hip, scale(u, a)), scale(perp, h));
  return {
    knee,
    thighDir: normalize(sub(knee, hip)),
    calfDir: normalize(sub(ankle, knee))
  };
}

/* 逐骨求解世界矩阵，四肢用方向约束，躯干沿用欧拉角 */
function resolveLimbs(skeleton, rot, root, legTargets, armAngles) {
  const worlds = new Array(skeleton.bones.length);
  const thighWorld = {};
  const kneePoint = {};
  const lens = legLens(skeleton);

  skeleton.bones.forEach((bone) => {
    const parentWorld = bone.parent >= 0 ? worlds[bone.parent] : identity();
    const A = multiply(parentWorld, bone.bindLocal);
    const key = bone.name.slice(-1);
    let local = null;

    if (bone.name.startsWith('thigh_') && legTargets[key]) {
      const target = legTargets[key];
      const hip = [A[12], A[13], A[14]];
      const ankle = [hip[0], target.y, target.z];
      const sol = solveIK3(hip, ankle, lens[key].l1, lens[key].l2);
      local = localRotFromDir(A, sol.thighDir);
      rot[bone.name] = eulerFromMatrix(local);
      kneePoint[key] = sol.knee;
      thighWorld[key] = multiply(A, local);
    } else if (bone.name.startsWith('calf_') && legTargets[key] && thighWorld[key]) {
      const target = legTargets[key];
      const ankle = [thighWorld[key][12], target.y, target.z];
      const calfDir = normalize(sub(ankle, kneePoint[key]));
      local = localRotFromDir(A, calfDir);
      rot[bone.name] = eulerFromMatrix(local);
    } else if (bone.name.startsWith('foot_') && legTargets[key]) {
      const target = legTargets[key];
      const desired = multiply(rotationX(target.pitch || 0), rotOf(bone.bindWorld));
      local = multiply(transposeRot(rotOf(A)), desired);
      rot[bone.name] = eulerFromMatrix(local);
    } else if (bone.name.startsWith('upperarm_')) {
      const ang = armAngles.upper[key] || 0;
      const adduct = armAngles.adduct?.[key] || 0;
      const baseDir = transformDir(rotOf(A), [0, 1, 0]);
      const adducted = transformDir(rotationZ(adduct), baseDir);
      const desired = transformDir(rotationX(ang), adducted);
      local = localRotFromDir(A, desired);
      rot[bone.name] = eulerFromMatrix(local);
    } else if (bone.name.startsWith('forearm_')) {
      const ang = armAngles.fore[key] || 0;
      const baseDir = transformDir(rotOf(A), [0, 1, 0]);
      const desired = transformDir(rotationX(ang), baseDir);
      local = localRotFromDir(A, desired);
      rot[bone.name] = eulerFromMatrix(local);
    }

    if (!local) {
      const r = rot[bone.name];
      local = r ? euler(r[0], r[1], r[2]) : identity();
    }
    let m = multiply(A, local);
    if (bone.name === 'root') m = multiply(translation(root[0], root[1], root[2]), m);
    worlds[bone.index] = m;
  });
  return worlds;
}

/* ------------------------------ 行走 / 奔跑 ------------------------------ */
function gaitPose(name, t, duration, skeleton, opts) {
  const g = gaitFor(name, skeleton, opts.speedScale || 1);
  const phase = (t / duration) % 1;
  const rot = {};
  const rootY = -g.crouch - g.bob * (0.5 + 0.5 * Math.cos(TAU * 2 * phase));
  const root = [0, rootY, 0];
  const A = g.stepA;
  const targets = {};

  ['l', 'r'].forEach((key, idx) => {
    const p = (phase + idx * 0.5) % 1;
    let z;
    let yWorld;
    let pitch;
    if (p < g.stance) {
      const u = p / g.stance;
      z = A * (1 - 2 * u);
      yWorld = skeleton.dims.ankleY + Math.sin(Math.PI * u) * 0.003;
      pitch = 0.09 * Math.sin(Math.PI * u) - 0.02;
    } else {
      const u = (p - g.stance) / (1 - g.stance);
      z = -A + 2 * A * smooth(u);
      yWorld = skeleton.dims.ankleY + g.lift * Math.sin(Math.PI * u);
      pitch = 0.24 * Math.sin(Math.PI * u);
    }
    targets[key] = { y: yWorld, z, pitch };
  });

  const sway = Math.cos(TAU * phase);
  const breathe = Math.sin(TAU * phase * 2) * (opts.upperBody === 'off' ? 0 : 0.012);
  put(rot, skeleton, 'pelvis', 0, 0.035 * sway, 0);
  put(rot, skeleton, 'spine01', g.lean * 0.42 + breathe * 0.4, -0.06 * sway, 0);
  put(rot, skeleton, 'spine02', g.lean * 0.36 + breathe, -0.075 * sway, 0);
  put(rot, skeleton, 'spine03', g.lean * 0.22 + breathe * 0.6, -0.055 * sway, 0);
  put(rot, skeleton, 'neck', -g.lean * 0.35, 0.05 * sway, 0);
  put(rot, skeleton, 'head', -g.lean * 0.3 - breathe * 0.5, 0.06 * sway, 0);
  put(rot, skeleton, 'clavicle_l', 0, 0, 0);
  put(rot, skeleton, 'clavicle_r', 0, 0, 0);

  const armBase = g.arm * sway;
  const bend = name === 'run' ? 0.95 : 0.28;
  const adduct = name === 'run' ? 0.44 : 0.34;
  const armAngles = {
    upper: { l: armBase, r: -armBase },
    adduct: { l: -adduct, r: adduct },
    fore: {
      l: -bend - Math.max(0, armBase) * 0.25,
      r: -bend - Math.max(0, -armBase) * 0.25
    }
  };
  resolveLimbs(skeleton, rot, root, targets, armAngles);
  return { root, rot };
}

/* ------------------------------ 攻击 ------------------------------ */
const ATTACK_TABLE = {
  slash: {
    armZ: [-0.12, -2.05, -0.62, -0.12],
    fore: [-0.15, -1.0, -0.2, -0.15],
    twist: [-0.05, -0.26, 0.24, 0],
    lean: [0, -0.05, 0.17, 0],
    left: [0.1, 0.48, -0.26, 0.1]
  },
  thrust: {
    armZ: [-0.1, -0.9, -1.52, -0.2],
    fore: [-0.2, -0.92, -0.05, -0.2],
    twist: [0, -0.18, 0.16, 0],
    lean: [0, -0.03, 0.13, 0],
    left: [0.1, 0.3, -0.16, 0.1]
  },
  uppercut: {
    armZ: [-0.1, -1.02, -2.55, -0.2],
    fore: [-0.2, -1.12, -0.35, -0.2],
    twist: [0, -0.12, 0.12, 0],
    lean: [0, 0.06, -0.09, 0],
    left: [0.1, 0.26, -0.3, 0.1]
  }
};

const ATTACK_KNOTS = [0, 0.3, 0.5, 1];

function curveAt(values, u) {
  for (let i = 0; i < ATTACK_KNOTS.length - 1; i++) {
    const a = ATTACK_KNOTS[i];
    const b = ATTACK_KNOTS[i + 1];
    if (u <= b) {
      const k = smooth(clamp((u - a) / (b - a), 0, 1));
      return lerp(values[i], values[i + 1], k);
    }
  }
  return values[values.length - 1];
}

function attackPose(t, duration, skeleton, opts) {
  const table = ATTACK_TABLE[opts.attackType] || ATTACK_TABLE.slash;
  const u = clamp(t / duration, 0, 1);
  const armZ = curveAt(table.armZ, u);
  const fore = curveAt(table.fore, u);
  const twist = curveAt(table.twist, u);
  const lean = curveAt(table.lean, u);
  const left = curveAt(table.left, u);
  const stance = curveAt([0, 1, 1, 0], u);
  const dip = curveAt([0, 0.45, 0.9, 0], u);
  const rot = {};
  const rootY = -skeleton.height * 0.03 * dip;
  const root = [0, rootY, 0];
  const H = skeleton.height;

  const targets = {
    l: { y: skeleton.dims.ankleY, z: -H * 0.05 * stance, pitch: 0 },
    r: { y: skeleton.dims.ankleY, z: H * 0.05 * stance, pitch: 0 }
  };

  put(rot, skeleton, 'pelvis', 0, twist * 0.18, 0);
  put(rot, skeleton, 'spine01', lean * 0.4, twist * 0.32, 0);
  put(rot, skeleton, 'spine02', lean * 0.7, twist * 0.5, 0);
  put(rot, skeleton, 'spine03', lean * 0.5, twist * 0.68, 0);
  put(rot, skeleton, 'neck', -lean * 0.3, -twist * 0.12, 0);
  put(rot, skeleton, 'head', -lean * 0.35, -twist * 0.2, 0);
  put(rot, skeleton, 'clavicle_r', 0, 0, 0);
  put(rot, skeleton, 'clavicle_l', 0, 0, 0);

  if (opts.upperBody !== 'off') {
    const b = Math.sin(u * Math.PI * 4) * 0.008;
    rot.spine02[0] += b;
    rot.spine03[0] += b * 0.6;
  }

  const armAngles = {
    upper: { r: armZ, l: left },
    adduct: { l: -0.28, r: 0.28 },
    fore: { r: fore, l: -0.3 }
  };
  resolveLimbs(skeleton, rot, root, targets, armAngles);
  return { root, rot };
}

function poseAt(name, t, duration, skeleton, opts) {
  if (name === 'idle') {
    const pose = idlePose(t, skeleton);
    const rot = pose.rot || {};
    const factor = (opts.seed % 97) / 97;
    const u = t / duration;
    // 抖动频率取整数倍，保证 t=duration 与 t=0 完全一致
    put(rot, skeleton, 'head',
      (rot.head?.[0] || 0) + Math.sin(TAU * u + factor * TAU) * 0.01,
      (rot.head?.[1] || 0) + Math.cos(TAU * 2 * u + factor * TAU) * 0.02,
      rot.head?.[2] || 0);
    return { root: pose.rootOffset || [0, 0, 0], rot };
  }
  if (name === 'attack') return attackPose(t, duration, skeleton, opts);
  return gaitPose(name, t, duration, skeleton, opts);
}

/* ------------------------------ 构建与采样 ------------------------------ */
export function buildClip(name, skeleton, opts = {}) {
  const def = CLIP_DEFS[name];
  if (!def) return null;
  const speed = clamp(Number(opts.speedScale) || 1, 0.7, 1.4);
  const duration = clipDuration(name, speed);
  const fps = Number(opts.fps) || 30;
  const count = Math.max(12, Math.round(duration * fps));
  const frames = [];
  for (let i = 0; i <= count; i++) {
    const t = (i / count) * duration;
    const pose = poseAt(name, t, duration, skeleton, { ...opts, speedScale: speed });
    frames.push({ t, root: pose.root, rot: pose.rot });
  }
  const bones = [...new Set(frames.flatMap((f) => Object.keys(f.rot)))];
  const stance = { l: [], r: [] };
  for (let i = 0; i <= count; i++) {
    if (name === 'walk' || name === 'run') {
      const g = gaitFor(name, skeleton, speed);
      const phase = (i / count) % 1;
      stance.l.push(phase < g.stance);
      stance.r.push((phase + 0.5) % 1 < g.stance);
    } else {
      stance.l.push(true);
      stance.r.push(true);
    }
  }
  return {
    name,
    label: CLIP_META[name]?.label || name,
    en: CLIP_META[name]?.en || name.toUpperCase(),
    duration,
    fps,
    loop: def.loop,
    bones,
    frames,
    stance,
    meta: name === 'walk' || name === 'run'
      ? gaitFor(name, skeleton, speed)
      : { speed }
  };
}

export function sampleClip(clip, time) {
  if (!clip || !clip.frames?.length) return null;
  const d = clip.duration;
  const t = clip.loop
    ? ((time % d) + d) % d
    : clamp(time, 0, d);
  const last = clip.frames.length - 1;
  const pos = (t / d) * last;
  const i0 = Math.min(last, Math.floor(pos));
  const i1 = Math.min(last, i0 + 1);
  const k = pos - i0;
  const rot = {};
  clip.bones.forEach((name) => {
    const a = clip.frames[i0].rot[name] || [0, 0, 0];
    const b = clip.frames[i1].rot[name] || [0, 0, 0];
    rot[name] = [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
  });
  const ra = clip.frames[i0].root;
  const rb = clip.frames[i1].root;
  return {
    rot,
    rootOffset: [lerp(ra[0], rb[0], k), lerp(ra[1], rb[1], k), lerp(ra[2], rb[2], k)]
  };
}

/* ------------------------------ 脚部检测 ------------------------------ */
export function measureClip(clip, skeleton) {
  const ref = {};
  ['l', 'r'].forEach((key) => {
    ref[key] = Math.min(
      skeleton.joints[`ankle_${key}`][1],
      skeleton.joints[`toeBase_${key}`][1],
      skeleton.joints[`toeTip_${key}`][1]
    );
  });

  let minFoot = Infinity;
  let penetration = 0;
  const stance = { l: [], r: [] };

  clip.frames.forEach((frame, idx) => {
    // 循环片段的最后一帧是首帧副本，不参与支撑相速度统计
    if (clip.loop && idx === clip.frames.length - 1) return;
    const world = poseSkeleton(skeleton, { rot: frame.rot, rootOffset: frame.root });
    const bp = boneWorldPositions(skeleton, world);
    ['l', 'r'].forEach((key) => {
      const foot = bp[`foot_${key}`];
      const toe = bp[`toe_${key}`];
      const ys = [foot?.head?.[1], toe?.head?.[1], toe?.tail?.[1]].filter(Number.isFinite);
      if (!ys.length) return;
      const low = Math.min(...ys);
      minFoot = Math.min(minFoot, low);
      penetration = Math.max(penetration, ref[key] - low);
      if (foot && (clip.stance?.[key]?.[idx] ?? Math.abs(foot.head[1] - skeleton.dims.ankleY) < 0.02)) {
        stance[key].push({ idx, t: frame.t, z: foot.head[2] });
      }
    });
  });

  let slide = 0;
  if (clip.meta?.stride != null) {
    const speed = clip.meta.stride / clip.duration;
    ['l', 'r'].forEach((key) => {
      const list = stance[key];
      for (let i = 1; i < list.length; i++) {
        const a = list[i - 1];
        const b = list[i];
        if (b.idx !== a.idx + 1) continue;
        const dt = b.t - a.t;
        if (dt <= 0) continue;
        const vz = (b.z - a.z) / dt;
        slide = Math.max(slide, Math.abs(vz + speed));
      }
    });
  }

  let seam = 0;
  if (clip.loop && clip.frames.length > 1) {
    const a = clip.frames[0];
    const b = clip.frames[clip.frames.length - 1];
    clip.bones.forEach((name) => {
      const ra = a.rot[name] || [0, 0, 0];
      const rb = b.rot[name] || [0, 0, 0];
      seam = Math.max(seam, Math.abs(ra[0] - rb[0]), Math.abs(ra[1] - rb[1]), Math.abs(ra[2] - rb[2]));
    });
    seam = Math.max(seam, Math.abs(a.root[0] - b.root[0]), Math.abs(a.root[1] - b.root[1]), Math.abs(a.root[2] - b.root[2]));
    seam = (seam * 180) / Math.PI;
  }

  return {
    penetrationCm: Number((penetration * 100).toFixed(2)),
    slideCm: Number((slide * 100).toFixed(2)),
    minFootCm: Number((minFoot * 100).toFixed(2)),
    seamDeg: Number(seam.toFixed(2)),
    frames: clip.frames.length,
    duration: clip.duration
  };
}

/* 修正：逐帧抬升根节点，抵消脚趾穿地；首尾帧仍保持一致，循环不被破坏 */
export function correctFootPenetration(clip, skeleton) {
  const ref = {};
  ['l', 'r'].forEach((key) => {
    ref[key] = Math.min(
      skeleton.joints[`ankle_${key}`][1],
      skeleton.joints[`toeBase_${key}`][1],
      skeleton.joints[`toeTip_${key}`][1]
    );
  });
  const minRef = Math.min(ref.l, ref.r);

  const lowOf = (frame) => {
    const world = poseSkeleton(skeleton, { rot: frame.rot, rootOffset: frame.root });
    const bp = boneWorldPositions(skeleton, world);
    let low = Infinity;
    ['l', 'r'].forEach((key) => {
      const foot = bp[`foot_${key}`];
      const toe = bp[`toe_${key}`];
      [foot?.head?.[1], toe?.head?.[1], toe?.tail?.[1]].forEach((y) => {
        if (Number.isFinite(y)) low = Math.min(low, y);
      });
    });
    return low;
  };

  let maxLift = 0;
  clip.frames.forEach((frame) => {
    const lift = Math.max(0, minRef - lowOf(frame));
    if (lift > 0) {
      frame.root[1] = Number((frame.root[1] + lift).toFixed(6));
      maxLift = Math.max(maxLift, lift);
    }
  });

  if (!maxLift) return { beforeCm: 0, afterCm: 0, liftCm: 0, maxLiftCm: 0 };
  let after = 0;
  clip.frames.forEach((frame) => {
    after = Math.max(after, Math.max(0, minRef - lowOf(frame)));
  });
  return {
    beforeCm: Number((maxLift * 100).toFixed(2)),
    afterCm: Number((after * 100).toFixed(2)),
    liftCm: Number((maxLift * 100).toFixed(2)),
    maxLiftCm: Number((maxLift * 100).toFixed(2))
  };
}
