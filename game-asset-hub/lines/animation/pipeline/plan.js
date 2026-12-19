/* ------------------------------------------------------------------
   动画流水线耗时计划 · 默认总时长约 7 秒；reduced motion 下更短
------------------------------------------------------------------ */
export const STEP_DURATION = {
  S1: 760,
  S2: 980,
  S3: 1700,
  S4: 1180,
  S5: 920,
  S6: 1080
};

export const TOTAL_DURATION = Object.values(STEP_DURATION).reduce((a, b) => a + b, 0);
