/* ------------------------------------------------------------------
   待机动画与测试姿态 · 2.4s / 30fps / 循环
------------------------------------------------------------------ */

export const IDLE_CLIP = { name: 'idle', duration: 2.4, fps: 30, loop: true };

const sin = Math.sin;
const TAU = Math.PI * 2;

export function idlePose(time, skeleton) {
  const H = skeleton.height;
  const t = (time % IDLE_CLIP.duration) / IDLE_CLIP.duration;
  const a = t * TAU;
  const breathe = sin(a * 2) * 0.012;
  const sway = sin(a) * 0.5;

  return {
    rootOffset: [sin(a) * H * 0.006, Math.abs(sin(a * 2)) * H * 0.002, 0],
    rot: {
      pelvis: [0, 0, sin(a) * 0.022],
      spine01: [breathe * 0.7, 0, sin(a) * -0.014],
      spine02: [breathe, 0, sin(a) * -0.012],
      spine03: [breathe * 0.8, sin(a) * 0.01, sin(a + 0.4) * 0.01],
      neck: [-breathe * 0.6, sin(a * 0.5) * 0.02, 0],
      head: [sin(a + 1.2) * 0.02, sin(a * 0.5 + 0.6) * 0.09, sin(a) * 0.012],
      clavicle_l: [0, 0, sin(a + 0.3) * 0.018],
      clavicle_r: [0, 0, -sin(a + 0.3) * 0.018],
      upperarm_l: [sin(a + 0.5) * 0.03, 0, sin(a + 0.2) * 0.035],
      upperarm_r: [-sin(a + 0.5) * 0.03, 0, -sin(a + 0.2) * 0.035],
      forearm_l: [sin(a + 0.9) * 0.03, 0, 0],
      forearm_r: [sin(a + 0.9) * 0.03, 0, 0],
      thigh_l: [sin(a + 0.2) * 0.006, 0, 0],
      thigh_r: [-sin(a + 0.2) * 0.006, 0, 0],
      calf_l: [0, 0, 0],
      calf_r: [0, 0, 0]
    },
    sway
  };
}

export function testPose(kind, skeleton) {
  const base = { rot: {}, rootOffset: [0, 0, 0] };
  if (kind === 'raise') {
    base.rot.upperarm_l = [0, 0, 0.52];
    base.rot.upperarm_r = [0, 0, -0.52];
    base.rot.forearm_l = [0.18, 0, 0.12];
    base.rot.forearm_r = [0.18, 0, -0.12];
    base.rot.head = [0, 0.18, 0];
  } else if (kind === 'knee') {
    base.rootOffset = [0, -skeleton.height * 0.045, 0];
    base.rot.thigh_l = [0.26, 0, 0];
    base.rot.thigh_r = [0.26, 0, 0];
    base.rot.calf_l = [-0.34, 0, 0];
    base.rot.calf_r = [-0.34, 0, 0];
    base.rot.foot_l = [0.1, 0, 0];
    base.rot.foot_r = [0.1, 0, 0];
    base.rot.spine01 = [0.08, 0, 0];
    base.rot.spine02 = [0.06, 0, 0];
  }
  return base;
}

export function idleFrameCount() {
  return Math.round(IDLE_CLIP.duration * IDLE_CLIP.fps);
}
